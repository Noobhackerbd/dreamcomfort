"use server";

import { getServerSupabase } from "@/lib/supabase/server";
import { requireAdmin, requireStaff } from "@/lib/admin-auth";
import { logOrderActivity, changedFields } from "@/lib/order-activity";
import { sendAdminPush } from "@/lib/push";
import { getSmsTemplates, getCarryBeeSettings } from "@/lib/settings";
import { sendSmsAsync, queueSms } from "@/lib/sms";
import { fillTemplate, withTrackLink, STATUS_SMS_MAP } from "@/lib/sms/templates";
import { trackUrl } from "@/lib/track-link";
import { createParcel, getParcelStatus, carrybeeConfigured, listCities, listZones, listAreas } from "@/lib/carrybee";
import { extractOrderFromImage } from "@/lib/ai";
import { fetchCourierRatio, refreshAndCacheCourierRatio, type CourierRatio } from "@/lib/bdcourier";
import { toLocalBdPhone } from "@/lib/carrybee";
import { markLeadConverted } from "@/app/checkout/lead-actions";
import { revalidatePath } from "next/cache";
import { bdLocal, phoneForStorage, phoneVariantsOf } from "@/lib/phone";
import { setOrderStatus, pushOrderToCourier, resendOrderToCarryBee } from "@/lib/order-courier";
import { parcelStatusVia, courierInfo, type CourierName } from "@/lib/couriers";
import { COURIER_NAMES } from "@/lib/courier-names";
import { recentOrdersForPhone, confirmBlockedBy, blockedMessage, cancelPendingSiblings, LIVE_STATUSES } from "@/lib/order-duplicates";
import { checkOrderAddressById, queueAddressCheck, addressText, type AddressCheck } from "@/lib/address-check";

const STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
];

export async function updateOrderStatus(orderId: string, status: string, cancelReason?: string) {
  const me = await requireStaff();
  const reason = String(cancelReason ?? "").trim().slice(0, 300);
  // A team member must say why an order is cancelled (Admin → Team shows the reasons).
  if (status === "cancelled" && me.role === "manager" && reason.length < 3) {
    return { ok: false as const, error: "ক্যান্সেলের কারণ লিখুন।", needReason: true };
  }
  const { data: before } = await getServerSupabase().from("orders").select("status").eq("id", orderId).maybeSingle();
  // Confirming with CarryBee auto-send on: the order is confirmed only after CarryBee
  // returns a consignment id (see lib/order-courier.ts).
  const r = await setOrderStatus(orderId, status);
  if ((r as any)?.ok !== false) {
    await logOrderActivity(me, orderId, "status", { from: (before as any)?.status ?? null, to: status, ...(status === "cancelled" && reason ? { reason } : {}) });
    // Saved on the order too (supabase-migration-cancel-reason.sql; ignored until it is run).
    if (status === "cancelled" && reason) await getServerSupabase().from("orders").update({ cancel_reason: reason }).eq("id", orderId);
  }
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/print-station");
  return r;
}

/**
 * Log a call attempt on a pending order (+1). Once it reaches 3, the order drops out of
 * the "পেন্ডিং" list and appears under the "📞 কল অ্যাটেম্পট" filter (auto-move — that
 * filter is just status=pending AND call_attempts>=3). Resilient: if the column hasn't
 * been added yet, returns needsMigration so the UI can prompt the owner.
 */
export async function logCallAttempt(orderId: string) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { data, error } = await supabase.from("orders").select("call_attempts").eq("id", orderId).single();
  if (error) {
    if ((error as any).code === "42703" || /call_attempts/i.test(error.message || "")) {
      return { ok: false, needsMigration: true, error: "call_attempts কলাম নেই — migration চালান।" };
    }
    return { ok: false, error: error.message };
  }
  const next = Number((data as any)?.call_attempts ?? 0) + 1;
  const upd = await supabase.from("orders").update({ call_attempts: next }).eq("id", orderId);
  if (upd.error) return { ok: false, error: upd.error.message };
  await logOrderActivity(me, orderId, "call", { count: next });
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin");
  return { ok: true, count: next };
}

/** Reset an order's call-attempt counter back to 0 (e.g. after reaching the customer). */
export async function resetCallAttempts(orderId: string) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { error } = await supabase.from("orders").update({ call_attempts: 0 }).eq("id", orderId);
  if (error) {
    if ((error as any).code === "42703") return { ok: false, needsMigration: true, error: "call_attempts কলাম নেই।" };
    return { ok: false, error: error.message };
  }
  await logOrderActivity(me, orderId, "call_reset");
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true };
}

/** Print Station: confirmed CarryBee orders whose label hasn't been printed yet. */
export async function getPrintQueue() {
  await requireAdmin();
  const supabase = getServerSupabase();
  const q = (cols: string) =>
    supabase
      .from("orders")
      .select(cols)
      .in("courier", COURIER_NAMES)
      .eq("label_printed", false)
      .not("tracking_id", "is", null)
      .eq("status", "confirmed") // labels print only for confirmed orders
      .order("created_at", { ascending: true })
      .limit(20);
  const { data, error } = await q("id, order_number, tracking_id, customer_name");
  if (error) return { ok: false, error: error.message, orders: [] as any[] };
  return { ok: true, orders: (data ?? []) as any[] };
}

export type PrintKind = "auto" | "manual" | "reprint";

/** Mark an order's label as printed so the Print Station doesn't re-print it, and add a
 *  row to today's print history. */
export async function markLabelPrinted(orderId: string, kind: PrintKind = "auto", ok = true) {
  await requireAdmin();
  const supabase = getServerSupabase();
  if (ok) {
    // Try to set both the flag and the timestamp (migration 8). If the timestamp
    // column doesn't exist yet, fall back to just the flag so printing still works.
    const stamped = await supabase
      .from("orders")
      .update({ label_printed: true, label_printed_at: new Date().toISOString() })
      .eq("id", orderId);
    if (stamped.error) {
      const { error } = await supabase.from("orders").update({ label_printed: true }).eq("id", orderId);
      if (error) return { ok: false, error: error.message };
    }
  }
  try {
    const { data: o } = await supabase.from("orders").select("order_number, customer_name").eq("id", orderId).maybeSingle();
    await supabase.from("print_log").insert({
      order_id: orderId, order_number: o?.order_number ?? null, customer_name: o?.customer_name ?? null, kind, ok,
    });
  } catch { /* history is best-effort (table may not exist yet) */ }
  return { ok: true };
}

/** Today's (Bangladesh) print history for the Print Station — survives a reload. */
export async function getPrintHistory() {
  await requireAdmin();
  const supabase = getServerSupabase();
  const nowBd = new Date(Date.now() + 6 * 3600 * 1000);
  const cutoff = new Date(
    Date.UTC(nowBd.getUTCFullYear(), nowBd.getUTCMonth(), nowBd.getUTCDate()) - 6 * 3600 * 1000
  ).toISOString();

  const { data, error } = await supabase
    .from("print_log")
    .select("id, order_id, order_number, customer_name, kind, ok, created_at, orders(tracking_id)")
    .gte("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(300);
  if (!error) {
    return {
      ok: true, persisted: true,
      rows: ((data ?? []) as any[]).map((r) => ({
        id: r.id as string, orderId: r.order_id as string, orderNumber: r.order_number as string,
        customerName: (r.customer_name ?? "") as string, kind: r.kind as PrintKind, ok: !!r.ok, at: r.created_at as string,
        trackingId: (r.orders?.tracking_id ?? null) as string | null,
      })),
    };
  }
  // No print_log table yet: rebuild today's list from the orders themselves (no reprints).
  const res = await supabase
    .from("orders")
    .select("id, order_number, customer_name, tracking_id, label_printed_at")
    .eq("label_printed", true)
    .gte("label_printed_at", cutoff)
    .order("label_printed_at", { ascending: false })
    .limit(300);
  return {
    ok: !res.error, persisted: false,
    rows: ((res.data ?? []) as any[]).map((o) => ({
      id: o.id as string, orderId: o.id as string, orderNumber: o.order_number as string,
      customerName: (o.customer_name ?? "") as string, kind: "auto" as PrintKind, ok: true, at: o.label_printed_at as string,
      trackingId: (o.tracking_id ?? null) as string | null,
    })),
  };
}

/**
 * Print Station tally: for every label printed TODAY (Bangladesh time), sum the
 * product quantities so the operator sees "which products, how many" to pack.
 * Falls back to all-time printed if migration 8 (label_printed_at) isn't run yet.
 */
export async function getPrintedProductCounts() {
  await requireAdmin();
  const supabase = getServerSupabase();

  // Start of "today" in Bangladesh (UTC+6), expressed as a UTC instant.
  const nowBd = new Date(Date.now() + 6 * 3600 * 1000);
  const cutoff = new Date(
    Date.UTC(nowBd.getUTCFullYear(), nowBd.getUTCMonth(), nowBd.getUTCDate()) - 6 * 3600 * 1000
  ).toISOString();

  const cols = "id, order_items(product_name, quantity, products(images))";
  let res: { data: any[] | null; error: any } = await supabase
    .from("orders")
    .select(cols + ", label_printed_at")
    .in("courier", COURIER_NAMES)
    .eq("label_printed", true)
    .gte("label_printed_at", cutoff);

  let scopedToday = true;
  if (res.error) {
    // label_printed_at column missing (migration 8 not run) — count all printed.
    scopedToday = false;
    res = await supabase
      .from("orders")
      .select(cols)
      .in("courier", COURIER_NAMES)
      .eq("label_printed", true);
  }
  if (res.error) return { ok: false, error: res.error.message, products: [] as any[], totalLabels: 0, scopedToday, firstPrintAt: null as string | null };

  const map = new Map<string, { name: string; image: string | null; count: number }>();
  let totalLabels = 0;
  let firstPrintAt: string | null = null;
  for (const o of (res.data ?? []) as any[]) {
    totalLabels++;
    if (o.label_printed_at && (!firstPrintAt || o.label_printed_at < firstPrintAt)) firstPrintAt = o.label_printed_at;
    for (const it of o.order_items ?? []) {
      const name = (it.product_name || "পণ্য").trim();
      const qty = Number(it.quantity || 0) || 0;
      const image = it.products?.images?.[0] ?? null;
      const cur = map.get(name) || { name, image, count: 0 };
      cur.count += qty;
      if (!cur.image && image) cur.image = image;
      map.set(name, cur);
    }
  }
  const products = Array.from(map.values()).sort((a, b) => b.count - a.count);
  return { ok: true, products, totalLabels, scopedToday, firstPrintAt: scopedToday ? firstPrintAt : null };
}

export async function updateOrderCourier(
  orderId: string,
  courier: string,
  trackingId: string
) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { error } = await supabase
    .from("orders")
    .update({ courier: courier.trim() || null, tracking_id: trackingId.trim() || null })
    .eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  await logOrderActivity(me, orderId, "courier", { courier: courier.trim() || null, tracking: trackingId.trim() || null });
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true };
}

/** Send an order to a courier (the one switched on in Settings, or the one picked) — creates
 *  a consignment and stores it on the order. */
export async function sendToCarryBee(orderId: string, courier?: CourierName) {
  const me = await requireStaff();
  const res = await pushOrderToCourier(orderId, courier ? { courier: courier === "Pathao" ? "Pathao" : "CarryBee" } : {});
  await logOrderActivity(me, orderId, "carrybee", { ok: (res as any)?.ok !== false, courier: (res as any)?.courier ?? courier ?? null, consignment: (res as any)?.consignmentId ?? null, error: (res as any)?.error ?? null });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return res;
}

interface CarryBeeForm {
  recipientName: string;
  recipientPhone: string;
  recipientSecondaryPhone?: string;
  recipientAddress: string;
  amountToCollect: number;
  quantity: number;
  weightKg: number;
  productDescription: string;
  productType?: number;
  courierNote?: string;
  cityId?: number;
  zoneId?: number;
  areaId?: number;
}

export async function sendToCarryBeeCustom(orderId: string, form: CarryBeeForm) {
  const me = await requireStaff();
  if (!(await carrybeeConfigured())) return { ok: false, error: "CarryBee কনফিগার করা হয়নি।" };
  const supabase = getServerSupabase();
  const { data: order } = await supabase
    .from("orders")
    .select("order_number, courier, tracking_id")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "অর্ডার পাওয়া যায়নি।" };
  if (order.tracking_id && COURIER_NAMES.includes(order.courier)) {
    return { ok: false, error: `ইতিমধ্যে ${order.courier}-এ পাঠানো হয়েছে (${order.tracking_id})।` };
  }

  const res = await createParcel({
    recipientName: form.recipientName,
    recipientPhone: form.recipientPhone,
    recipientSecondaryPhone: form.recipientSecondaryPhone,
    recipientAddress: form.recipientAddress,
    collectableAmount: Number(form.amountToCollect),
    itemQuantity: Math.max(1, Math.floor(Number(form.quantity) || 1)),
    itemWeightGrams: Math.max(1, Math.round((Number(form.weightKg) || 0.5) * 1000)),
    productDescription: form.productDescription,
    productType: form.productType,
    specialInstruction: form.courierNote?.trim() || undefined,
    merchantOrderId: order.order_number,
    cityId: form.cityId,
    zoneId: form.zoneId,
    areaId: form.areaId,
  });
  if (!res.ok) return { ok: false, error: res.error ?? "ব্যর্থ।" };

  await supabase.from("orders").update({ courier: "CarryBee", tracking_id: res.consignmentId }).eq("id", orderId);
  await logOrderActivity(me, orderId, "carrybee", { ok: true, consignment: res.consignmentId, amount: Number(form.amountToCollect) });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: true, consignmentId: res.consignmentId, deliveryFee: res.deliveryFee, status: res.status };
}

/**
 * Customer courier success-ratio (BD Courier fraud check) for the order list.
 *
 * Looks the phone up on bdcourier.com and returns { total, success, cancelled, ratio,
 * couriers[] }. Results are cached in the optional `courier_ratio_cache` table (keyed by
 * the local phone) so a repeat view — or the same customer on another device — is free
 * and doesn't burn API quota. The cache is entirely optional: if the table hasn't been
 * created the action still works, it just always fetches live.
 *
 * @param force  skip the cache and re-check live (the chip's refresh button).
 */
const RATIO_CACHE_FRESH_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

export async function getCourierRatio(
  rawPhone: string,
  force?: boolean
): Promise<{ ok: true; data: CourierRatio; checkedAt: number; cached: boolean } | { ok: false; error: string }> {
  const me = await requireStaff();
  const phone = toLocalBdPhone(rawPhone || "");
  if (!/^01\d{9}$/.test(phone)) return { ok: false, error: "সঠিক মোবাইল নম্বর নয়।" };

  const supabase = getServerSupabase();

  // 1) Try the cache (best-effort — table may not exist).
  if (!force) {
    try {
      const { data, error } = await supabase
        .from("courier_ratio_cache")
        .select("data, checked_at")
        .eq("phone", phone)
        .maybeSingle();
      if (!error && data?.data) {
        const checkedAt = new Date(data.checked_at as string).getTime() || 0;
        if (Date.now() - checkedAt < RATIO_CACHE_FRESH_MS) {
          return { ok: true, data: data.data as CourierRatio, checkedAt, cached: true };
        }
      }
    } catch {
      /* no cache table — fetch live */
    }
  }

  // 2) Fetch live from BD Courier.
  const res = await fetchCourierRatio(phone);
  if (!res.ok) return { ok: false, error: res.error };
  const checkedAt = Date.now();

  // 3) Store in the cache (best-effort).
  try {
    await supabase
      .from("courier_ratio_cache")
      .upsert({ phone, data: res.data, checked_at: new Date(checkedAt).toISOString() });
  } catch {
    /* ignore — cache is optional */
  }

  return { ok: true, data: res.data, checkedAt, cached: false };
}

/** Which courier is switched on and which are set up (for the order screens). */
export async function getCourierInfo() {
  await requireStaff();
  return courierInfo();
}

/** Fetch the latest status for a consignment from the courier it was booked with. */
export async function refreshCarryBeeStatus(consignmentId: string) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { data } = await supabase.from("orders").select("courier").eq("tracking_id", consignmentId).limit(1).maybeSingle();
  return parcelStatusVia(data?.courier, consignmentId);
}

export async function cbCities() {
  const me = await requireStaff();
  return listCities();
}
export async function cbZones(cityId: number) {
  const me = await requireStaff();
  return listZones(cityId);
}
export async function cbAreas(cityId: number, zoneId: number) {
  const me = await requireStaff();
  return listAreas(cityId, zoneId);
}

/** Save editable customer / address / notes / order date-time. */
export async function saveOrderInfo(
  orderId: string,
  info: {
    customer_name: string;
    customer_phone: string;
    customer_email?: string;
    address_line: string;
    area?: string;
    city?: string;
    district?: string;
    postcode?: string;
    notes?: string;
    courier_note?: string; // the only note the courier gets
    created_at?: string | null; // ISO (UTC) — the order date/time
  }
) {
  const me = await requireStaff();
  if (!info.customer_name?.trim() || !info.customer_phone?.trim()) {
    return { ok: false, error: "গ্রাহকের নাম ও ফোন আবশ্যক।" };
  }
  if (!info.address_line?.trim()) return { ok: false, error: "ঠিকানা আবশ্যক।" };

  const patch: Record<string, unknown> = {
    customer_name: info.customer_name.trim(),
    customer_phone: phoneForStorage(info.customer_phone),
    customer_email: info.customer_email?.trim() || null,
    address_line: info.address_line.trim(),
    area: info.area?.trim() || null,
    city: info.city?.trim() || null,
    district: info.district?.trim() || null,
    postcode: info.postcode?.trim() || null,
    notes: info.notes?.trim() || null,
  };
  const supabase = getServerSupabase();
  const { data: before } = await supabase.from("orders").select("customer_name, customer_phone, customer_email, address_line, area, city, district, postcode, notes, created_at").eq("id", orderId).maybeSingle();
  // The order time: the edit form shows minutes only, so it changes only when someone moved it
  // by a minute or more (otherwise every save would cut the seconds and count as an edit).
  if (info.created_at) {
    const d = new Date(info.created_at);
    const old = new Date((before as any)?.created_at ?? 0);
    if (!isNaN(d.getTime()) && Math.abs(d.getTime() - old.getTime()) >= 60_000) patch.created_at = d.toISOString();
  }
  const { error } = await supabase.from("orders").update(patch).eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  const changed: Record<string, unknown> = changedFields(before ?? {}, patch, ["customer_name", "customer_phone", "customer_email", "address_line", "area", "city", "district", "postcode", "notes", "created_at"]);
  // The courier note is its own column (supabase-migration-courier-note.sql); saved separately
  // so the rest still saves on a database without it.
  if (info.courier_note !== undefined) {
    const cn = info.courier_note.trim().slice(0, 300) || null;
    const { data: old } = await supabase.from("orders").select("courier_note").eq("id", orderId).maybeSingle();
    const up = await supabase.from("orders").update({ courier_note: cn }).eq("id", orderId);
    if (up.error && cn) return { ok: false, error: "কুরিয়ার নোট সেভ হয়নি — supabase-migration-courier-note.sql চালান।" };
    if (!up.error && ((old as any)?.courier_note ?? null) !== cn) changed.courier_note = [(old as any)?.courier_note ?? null, cn];
  }
  if (Object.keys(changed).length) await logOrderActivity(me, orderId, "edit_info", { changed });
  // Address edited → the AI checks it again.
  if (["address_line", "area", "city", "district"].some((k) => k in changed)) queueAddressCheck(orderId);
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: true };
}

/**
 * Replace an order's line items and recompute money.
 * subtotal = Σ(unit_price × quantity); total = max(0, subtotal + shipping − discount).
 */
export async function saveOrderItemsAndTotals(
  orderId: string,
  items: { product_id?: string | null; product_name: string; unit_price: number; quantity: number }[],
  shippingFee: number,
  discount: number
) {
  const me = await requireStaff();
  const clean = (items || [])
    .map((it) => ({
      product_id: it.product_id || null,
      product_name: (it.product_name || "").trim(),
      unit_price: Math.max(0, Number(it.unit_price) || 0),
      quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
    }))
    .filter((it) => it.product_name);
  if (clean.length === 0) return { ok: false, error: "কমপক্ষে একটি পণ্য থাকতে হবে।" };

  const shipping = Math.max(0, Number(shippingFee) || 0);
  const disc = Math.max(0, Number(discount) || 0);
  const rows = clean.map((it) => ({
    order_id: orderId,
    product_id: it.product_id,
    product_name: it.product_name,
    unit_price: it.unit_price,
    quantity: it.quantity,
    line_total: Math.round(it.unit_price * it.quantity * 100) / 100,
  }));
  const subtotal = rows.reduce((n, r) => n + r.line_total, 0);
  const total = Math.max(0, subtotal + shipping - disc);

  const supabase = getServerSupabase();
  const { data: before } = await supabase.from("orders").select("order_number, total, shipping_fee, discount, order_items(product_name, unit_price, quantity)").eq("id", orderId).maybeSingle();
  const sig = (list: any[]) => list.map((it) => `${String(it.product_name).trim()}|${Number(it.unit_price)}|${Number(it.quantity)}`).sort().join("\n");
  const itemsChanged = sig(((before as any)?.order_items ?? []) as any[]) !== sig(clean);
  // Replace items: delete existing, insert the new set.
  const del = await supabase.from("order_items").delete().eq("order_id", orderId);
  if (del.error) return { ok: false, error: del.error.message };
  const ins = await supabase.from("order_items").insert(rows);
  if (ins.error) return { ok: false, error: ins.error.message };

  const upd = await supabase
    .from("orders")
    .update({ subtotal, shipping_fee: shipping, discount: disc, total })
    .eq("id", orderId);
  if (upd.error) return { ok: false, error: upd.error.message };

  const fromTotal = Number((before as any)?.total ?? 0);
  const moneyChanged = fromTotal !== total || Number((before as any)?.shipping_fee ?? 0) !== shipping || Number((before as any)?.discount ?? 0) !== disc;
  if (itemsChanged || moneyChanged) {
    await logOrderActivity(me, orderId, "edit_items", {
      from_total: fromTotal, to_total: total, discount: disc, shipping,
      items: clean.map((it) => `${it.product_name} × ${it.quantity} @ ${it.unit_price}`),
    });
  }
  // A manager lowering the bill → tell the owner.
  if (me.role === "manager" && total < fromTotal) {
    await sendAdminPush({
      title: `⚠️ ${me.name} দাম কমিয়েছে · ${(before as any)?.order_number ?? ""}`,
      body: `৳${Math.round(fromTotal)} → ৳${Math.round(total)}`,
      url: `/admin/orders/${orderId}`,
      tag: `price-${orderId}`,
    });
  }

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: true, subtotal, total };
}

/** Move a single order to trash (soft delete — reversible). */
export async function deleteOrder(orderId: string) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { error } = await supabase.from("orders").update({ deleted_at: new Date().toISOString() }).eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  await logOrderActivity(me, orderId, "trash");
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  return { ok: true };
}

/** Move many orders to trash (soft delete — reversible, no code needed). */
export async function bulkTrashOrders(orderIds: string[]) {
  const me = await requireStaff();
  const ids = (orderIds || []).filter(Boolean);
  if (ids.length === 0) return { ok: false, error: "কোনো অর্ডার নির্বাচন করা হয়নি।" };
  const supabase = getServerSupabase();
  const { error } = await supabase.from("orders").update({ deleted_at: new Date().toISOString() }).in("id", ids);
  if (error) return { ok: false, error: error.message };
  await logOrderActivity(me, ids, "trash");
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  return { ok: true, count: ids.length };
}

/** Restore trashed orders back to the list. */
export async function bulkRestoreOrders(orderIds: string[]) {
  const me = await requireStaff();
  const ids = (orderIds || []).filter(Boolean);
  if (ids.length === 0) return { ok: false, error: "কোনো অর্ডার নির্বাচন করা হয়নি।" };
  const supabase = getServerSupabase();
  const { error } = await supabase.from("orders").update({ deleted_at: null }).in("id", ids);
  if (error) return { ok: false, error: error.message };
  await logOrderActivity(me, ids, "restore");
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  return { ok: true, count: ids.length };
}

/** Permanently delete trashed orders (items cascade). Requires the delete code. */
export async function bulkPurgeOrders(orderIds: string[], code: string) {
  await requireAdmin();
  const expected = process.env.ADMIN_DELETE_CODE || "103020";
  if (String(code || "").trim() !== expected) {
    return { ok: false, error: "ভুল কোড। স্থায়ীভাবে ডিলিট করতে সঠিক কোড দিন।" };
  }
  const ids = (orderIds || []).filter(Boolean);
  if (ids.length === 0) return { ok: false, error: "কোনো অর্ডার নির্বাচন করা হয়নি।" };
  const supabase = getServerSupabase();
  const { error } = await supabase.from("orders").delete().in("id", ids);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin/orders");
  return { ok: true, count: ids.length };
}

/** A BD phone as stored on orders: 01XXXXXXXXX (lib/phone.ts). */
function normalizeBdPhone(raw: string): string {
  return phoneForStorage(raw);
}

export interface ManualOrderInput {
  name: string;
  phone: string;
  address: string;
  area?: string;
  city?: string;
  notes?: string;
  courierNote?: string; // sent to the courier as the special instruction
  items: { productId: string; qty: number }[];
  customAmount?: number; // overrides computed total when > 0
  shippingFee?: number;
  status?: string; // default "confirmed"
  source?: string; // whatsapp / messenger / phone / other — shown as an icon in the list
  sendSms?: boolean; // default true
  isBooked?: boolean;
  bookedDate?: string | null; // YYYY-MM-DD
  leadId?: string; // abandoned-cart lead being converted to an order
}

/** Create an order manually from the admin (e.g. a Messenger/WhatsApp order). */
export async function createManualOrder(input: ManualOrderInput) {
  const me = await requireStaff();
  const name = (input.name || "").trim();
  const address = (input.address || "").trim();
  const phoneDigits = (bdLocal(input.phone) ?? (input.phone || "")).replace(/\D/g, "");

  if (!name) return { ok: false, error: "গ্রাহকের নাম দিন।" };
  if (!/^01\d{9}$/.test(phoneDigits.startsWith("880") ? "0" + phoneDigits.slice(3) : phoneDigits)) {
    return { ok: false, error: "সঠিক মোবাইল নম্বর দিন (০১XXXXXXXXX)।" };
  }
  if (!address || address.length < 4) return { ok: false, error: "সম্পূর্ণ ঠিকানা দিন।" };
  const items = (input.items || []).filter((i) => i.productId && Number(i.qty) > 0);
  if (items.length === 0) return { ok: false, error: "কমপক্ষে একটি পণ্য নির্বাচন করুন।" };

  const supabase = getServerSupabase();
  const ids = items.map((i) => i.productId);
  const { data: products, error: pErr } = await supabase
    .from("products")
    .select("id, name_bn, name_en, price")
    .in("id", ids);
  if (pErr) return { ok: false, error: pErr.message };
  const priceMap = new Map((products ?? []).map((p: any) => [p.id, p]));

  let subtotal = 0;
  const lineItems = items
    .map((i) => {
      const p: any = priceMap.get(i.productId);
      if (!p) return null;
      const qty = Math.max(1, Math.floor(i.qty));
      const unitPrice = Number(p.price);
      const line = unitPrice * qty;
      subtotal += line;
      return { product_id: p.id, product_name: p.name_bn || p.name_en, unit_price: unitPrice, quantity: qty, line_total: line };
    })
    .filter(Boolean) as any[];
  if (lineItems.length === 0) return { ok: false, error: "পণ্য খুঁজে পাওয়া যায়নি।" };

  const shippingFee = Math.max(0, Number(input.shippingFee) || 0);
  const custom = Number(input.customAmount) || 0;
  const total = custom > 0 ? custom : subtotal + shippingFee;
  const phone = normalizeBdPhone(input.phone);
  const status = input.status || "confirmed";
  // One customer, one confirmed order per 3 days (lib/order-duplicates.ts).
  const recentSiblings = LIVE_STATUSES.includes(status) ? await recentOrdersForPhone(phone) : [];
  const blockedBy = confirmBlockedBy(recentSiblings);
  if (blockedBy) return { ok: false, error: blockedMessage(blockedBy) };

  const orderRow: Record<string, unknown> = {
    status,
    customer_name: name,
    customer_phone: phone,
    address_line: address,
    area: input.area?.trim() || null,
    city: input.city?.trim() || null,
    district: input.city?.trim() || null,
    payment_method: "cod",
    subtotal,
    shipping_fee: shippingFee,
    discount: custom > 0 ? Math.max(0, subtotal + shippingFee - custom) : 0,
    total,
    notes: input.notes?.trim() || null,
    is_booked: !!input.isBooked,
    booked_date: input.isBooked && input.bookedDate ? input.bookedDate : null,
    source: (input.source || "manual").slice(0, 24),
  };
  let { data: order, error: oErr } = await supabase
    .from("orders").insert(orderRow).select("id, order_number, total").single();
  // If the optional `source` column isn't migrated yet, save the order without it.
  if (oErr && ((oErr as any).code === "42703" || /source/i.test(oErr.message || ""))) {
    delete orderRow.source;
    ({ data: order, error: oErr } = await supabase.from("orders").insert(orderRow).select("id, order_number, total").single());
  }
  if (oErr || !order) return { ok: false, error: oErr?.message ?? "অর্ডার তৈরি ব্যর্থ।" };
  if (input.courierNote?.trim()) {
    // Separate update: works before supabase-migration-courier-note.sql (then it is skipped).
    await supabase.from("orders").update({ courier_note: input.courierNote.trim().slice(0, 300) }).eq("id", order.id);
  }

  const { error: iErr } = await supabase
    .from("order_items")
    .insert(lineItems.map((li) => ({ ...li, order_id: order.id })));
  if (iErr) return { ok: false, error: iErr.message };

  // If this order was created from an abandoned-cart lead, mark it converted.
  if (input.leadId) {
    void markLeadConverted(input.leadId, order.id, order.order_number);
  }

  // New order → fetch & save this customer's courier success rate immediately.
  void refreshAndCacheCourierRatio(phone);

  // Customer upsert (best-effort).
  try {
    const { data: found } = await supabase
      .from("customers")
      .select("id, total_orders, total_spent")
      .in("phone", phoneVariantsOf(phone))
      .limit(1);
    const existing = found?.[0];
    if (existing) {
      await supabase.from("customers").update({
        name,
        phone,
        total_orders: (existing.total_orders ?? 0) + 1,
        total_spent: Number(existing.total_spent ?? 0) + Number(order.total),
      }).eq("id", existing.id);
    } else {
      await supabase.from("customers").insert({ phone, name, total_orders: 1, total_spent: Number(order.total) });
    }
  } catch {
    /* ignore */
  }

  // Send confirmation SMS (default on).
  if (input.sendSms !== false) {
    try {
      const templates = await getSmsTemplates();
      const key = status === "confirmed" ? "confirmed" : "order_placed";
      const tpl = withTrackLink((templates as any)[key] || templates.order_placed, key);
      const msg = fillTemplate(tpl, { name, order: order.order_number, total: Number(order.total), link: trackUrl(order.order_number) });
      queueSms({ phone, message: msg, orderId: order.id, event: key as any });
    } catch {
      /* never block */
    }
  }

  await logOrderActivity(me, order.id, "created", { total: Number(order.total), source: input.source ?? null, status });
  if (recentSiblings.length) await cancelPendingSiblings(recentSiblings, order.order_number);
  queueAddressCheck(order.id);
  revalidatePath("/admin/orders");
  return { ok: true, orderNumber: order.order_number, id: order.id };
}

/** Load one order shaped for the OrderPanel editor (used by the in-list edit modal so
 *  editing opens a popup instead of navigating to /admin/orders/[id]). */
export async function getOrderForPanel(orderId: string) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { data: order, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", orderId)
    .single();
  if (error || !order) return { ok: false as const, error: error?.message ?? "অর্ডার পাওয়া যায়নি।" };

  const items = (order.order_items ?? [])
    .slice()
    .sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((it: any) => ({
      id: it.id,
      product_id: it.product_id ?? null,
      product_name: it.product_name,
      unit_price: Number(it.unit_price),
      quantity: Number(it.quantity),
    }));

  return {
    ok: true as const,
    order: {
      id: order.id,
      order_number: order.order_number,
      status: order.status,
      created_at: order.created_at,
      customer_name: order.customer_name ?? "",
      customer_phone: order.customer_phone ?? "",
      customer_email: order.customer_email ?? "",
      address_line: order.address_line ?? "",
      area: order.area ?? "",
      city: order.city ?? "",
      district: order.district ?? "",
      postcode: order.postcode ?? "",
      notes: order.notes ?? "",
      courier_note: order.courier_note ?? "",
      courier: order.courier ?? "",
      tracking_id: order.tracking_id ?? "",
      payment_method: order.payment_method ?? "cod",
      shipping_fee: Number(order.shipping_fee ?? 0),
      discount: Number(order.discount ?? 0),
      is_booked: !!order.is_booked,
      booked_date: order.booked_date ?? null,
      items,
    },
  };
}

/** Mark/unmark an order as booked (scheduled) and set its delivery date. */
export async function saveBooking(orderId: string, isBooked: boolean, bookedDate: string | null) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { error } = await supabase
    .from("orders")
    .update({ is_booked: !!isBooked, booked_date: isBooked && bookedDate ? bookedDate : null })
    .eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  await logOrderActivity(me, orderId, "booked", { booked: !!isBooked, date: isBooked ? bookedDate : null });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  return { ok: true };
}

/** AI: read a Messenger/WhatsApp order screenshot and extract name/phone/address. */
export async function parseOrderScreenshot(base64: string, mediaType: string) {
  const me = await requireStaff();
  if (!base64) return { ok: false, error: "ছবি পাওয়া যায়নি।" };
  return extractOrderFromImage(base64, mediaType);
}

/** Manually (re)send an SMS for an order from the order detail view. */
export async function sendManualOrderSms(orderId: string, message: string) {
  const me = await requireStaff();
  if (!message.trim()) return { ok: false, error: "মেসেজ খালি।" };
  const supabase = getServerSupabase();
  const { data: order } = await supabase
    .from("orders")
    .select("customer_phone")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "অর্ডার পাওয়া যায়নি।" };
  await sendSmsAsync({ phone: order.customer_phone, message, orderId });
  await logOrderActivity(me, orderId, "sms", { message: message.slice(0, 300) });
  revalidatePath("/admin/sms");
  return { ok: true };
}

/** The courier rejected/cancelled the parcel → book it again with the same details. */
export async function resendToCarryBee(orderId: string) {
  const me = await requireStaff();
  const res = await resendOrderToCarryBee(orderId);
  await logOrderActivity(me, orderId, "carrybee", {
    ok: res.ok, resend: true, courier: (res as any).courier ?? null, previous: (res as any).previous ?? null,
    consignment: res.ok ? res.consignmentId : null, error: res.ok ? null : res.error,
  });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/print-station");
  return res;
}

/** AI address check for one order (force = check again even if unchanged). */
export async function checkOrderAddress(orderId: string, force = false) {
  await requireStaff();
  return checkOrderAddressById(orderId, force);
}

/** AI-check the orders on screen that have no (or an outdated) check. At most 8 per call. */
export async function checkAddressesBatch(orderIds: string[]) {
  await requireStaff();
  const ids = (orderIds || []).filter(Boolean).slice(0, 8);
  const out: Record<string, AddressCheck> = {};
  await Promise.all(ids.map(async (id) => {
    const r = await checkOrderAddressById(id);
    if (r.ok && r.check) out[id] = r.check;
  }));
  return out;
}

/** Put the AI's aligned address (the whole address on one line) into the address line. */
export async function applyAlignedAddress(orderId: string) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { data: o } = await supabase.from("orders").select("address_line, area, city, district, address_check").eq("id", orderId).maybeSingle();
  const c = (o as any)?.address_check as AddressCheck | null;
  if (!o || !c) return { ok: false, error: "আগে AI চেক করুন।" };
  if (c.input !== addressText(o as any)) return { ok: false, error: "ঠিকানা বদলেছে — আবার চেক করুন।" };
  const aligned = (c.aligned || [c.local, c.thana, c.district].filter(Boolean).join(", ")).trim();
  if (!aligned) return { ok: false, error: "AI কিছু সাজাতে পারেনি — হাতে ঠিক করুন।" };
  const before = String((o as any).address_line ?? "");
  const { error } = await supabase.from("orders").update({ address_line: aligned }).eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  await logOrderActivity(me, orderId, "edit_info", { via: "ai_align", changed: { address_line: [before, aligned] } });
  await supabase.from("orders").update({
    address_check: { ...c, autoApplied: true, beforeLine: before, revertedAt: null, input: addressText({ ...(o as any), address_line: aligned }) },
  }).eq("id", orderId);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true };
}

/** Undo the AI's change: put the customer's original address line back (no new AI rewrite). */
export async function revertAiAddress(orderId: string) {
  const me = await requireStaff();
  const supabase = getServerSupabase();
  const { data: o } = await supabase.from("orders").select("address_line, area, city, district, address_check").eq("id", orderId).maybeSingle();
  const c = (o as any)?.address_check as AddressCheck | null;
  if (!o || !c?.autoApplied || c.beforeLine == null) return { ok: false, error: "AI কোনো পরিবর্তন করেনি।" };
  const now = String((o as any).address_line ?? "");
  const { error } = await supabase.from("orders").update({ address_line: c.beforeLine }).eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  await logOrderActivity(me, orderId, "edit_info", { via: "ai_revert", changed: { address_line: [now, c.beforeLine] } });
  // The verdict was made on the original text, so it still fits it.
  await supabase.from("orders").update({
    address_check: { ...c, revertedAt: new Date().toISOString(), input: addressText({ ...(o as any), address_line: c.beforeLine }) },
  }).eq("id", orderId);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true };
}

/** Print Station: may this order's label print right now? Only confirmed orders print. */
export async function labelPrintable(orderId: string) {
  await requireAdmin();
  const { data } = await getServerSupabase().from("orders").select("status").eq("id", orderId).maybeSingle();
  const status = (data as any)?.status ?? null;
  return { ok: status === "confirmed", status };
}

/** A call made by tapping the customer's number (order card, আজকের কাজ). Counts in Admin → Team;
 *  does not touch the "call attempts" counter. Taps within a minute on the same order count once. */
export async function logCallClick(orderId: string) {
  const me = await requireStaff();
  try {
    const since = new Date(Date.now() - 60_000).toISOString();
    const { data } = await getServerSupabase().from("order_activity").select("id")
      .eq("order_id", orderId).eq("action", "call").eq("actor_email", me.email).gte("created_at", since).limit(1);
    if (data && data.length) return { ok: true };
  } catch { /* table missing → just log */ }
  await logOrderActivity(me, orderId, "call", { via: "number" });
  return { ok: true };
}
