// app/admin/caller/data.ts — what the phone app's call popup shows for a phone number.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import { bdLocal, phoneVariantsOf } from "@/lib/phone";
import { getCachedRatios } from "@/lib/bdcourier";
import { orderRisk, type OrderRisk } from "@/lib/order-risk";
import { getRiskModel } from "@/lib/settings";

export type CallerOrder = {
  id: string;
  number: string;
  status: string;
  createdAt: string;
  total: number;
  shipping: number;
  discount: number;
  address: string;     // one line, for reading
  addressLine: string; // the editable address_line
  area: string;
  courierNote: string;
  addressLevel: "ok" | "weak" | "bad" | null;
  calls: number;
  booked: boolean;
  bookedDate: string | null;
  items: { productId: string | null; name: string; qty: number; price: number; image: string | null }[];
  risk?: OrderRisk; // return-risk estimate, orders still to ship
};

export type CallerData = {
  phone: string;
  name: string;
  counts: { orders: number; delivered: number; returned: number; cancelled: number };
  badge: "trusted" | "risky" | "new" | "repeat";
  orders: CallerOrder[]; // newest first, at most 5
  activeIndex: number;   // the order the card opens on
  colours: { productId: string; label: string; image: string | null }[]; // swap options for the active order's product
};

const DONE = new Set(["delivered", "cancelled", "returned"]);

/** The customer behind a phone number, or null when that number has no order. */
export async function callerData(rawPhone: string): Promise<CallerData | null> {
  const local = bdLocal(rawPhone);
  if (!local) return null;
  const db = getServerSupabase();

  const base = "id, order_number, status, created_at, customer_name, customer_phone, total, shipping_fee, discount, address_line, area, city, district, call_attempts, is_booked, booked_date, returned_at, address_check, source, is_manual, client_user_agent, order_items(product_id, product_name, quantity, unit_price)";
  let res: any = await db.from("orders").select(base + ", courier_note").in("customer_phone", phoneVariantsOf(local)).is("deleted_at", null).order("created_at", { ascending: false }).limit(30);
  if (res.error) res = await db.from("orders").select(base).in("customer_phone", phoneVariantsOf(local)).is("deleted_at", null).order("created_at", { ascending: false }).limit(30);
  const rows: any[] = res.data ?? [];
  if (!rows.length) return null;

  const counts = { orders: rows.length, delivered: 0, returned: 0, cancelled: 0 };
  for (const r of rows) {
    if (r.status === "delivered") counts.delivered++;
    else if (r.status === "returned" || r.returned_at) counts.returned++;
    else if (r.status === "cancelled") counts.cancelled++;
  }
  const badge: CallerData["badge"] =
    counts.returned > 0 && counts.returned >= counts.delivered ? "risky"
      : counts.delivered > 0 && counts.returned === 0 ? "trusted"
        : counts.orders === 1 ? "new" : "repeat";

  // Product photos for the items shown.
  const recent = rows.slice(0, 5);
  const ids = Array.from(new Set(recent.flatMap((r) => (r.order_items ?? []).map((i: any) => i.product_id)).filter(Boolean)));
  const pics: Record<string, { image: string | null; category: string | null }> = {};
  if (ids.length) {
    const { data } = await db.from("products").select("id, images, category_id").in("id", ids);
    for (const p of (data ?? []) as any[]) pics[p.id] = { image: p.images?.[0] ?? null, category: p.category_id ?? null };
  }

  const orders: CallerOrder[] = recent.map((r) => ({
    id: r.id,
    number: r.order_number,
    status: r.status,
    createdAt: r.created_at,
    total: Number(r.total) || 0,
    shipping: Number(r.shipping_fee) || 0,
    discount: Number(r.discount) || 0,
    address: [r.address_line, r.area, r.district || r.city].filter((x: any) => x && String(x).trim()).join(", "),
    addressLine: String(r.address_line || ""),
    area: String(r.area || r.district || r.city || ""),
    courierNote: String(r.courier_note || ""),
    addressLevel: r.address_check?.level ?? null,
    calls: Number(r.call_attempts) || 0,
    booked: !!r.is_booked,
    bookedDate: r.booked_date ?? null,
    items: ((r.order_items ?? []) as any[]).map((i) => ({
      productId: i.product_id ?? null,
      name: String(i.product_name || ""),
      qty: Number(i.quantity) || 1,
      price: Number(i.unit_price) || 0,
      image: (i.product_id && pics[i.product_id]?.image) || null,
    })),
  }));
  // Return risk for the orders still to ship (same estimate as the orders page).
  const [ratioMap, model] = await Promise.all([getCachedRatios([local]).catch(() => new Map()), getRiskModel()]);
  const ratio = ratioMap.get(local)?.data ?? null;
  for (const [i, o] of orders.entries()) {
    if (!["pending", "confirmed", "processing"].includes(o.status)) continue;
    const r = recent[i];
    const t = Date.parse(r.created_at);
    const dup = rows.filter((x) => x.id !== r.id && x.status !== "cancelled" && Math.abs(Date.parse(x.created_at) - t) <= 3 * 864e5).length;
    o.risk = orderRisk({
      courierRatio: ratio, addressLevel: r.address_check?.level ?? null,
      addressText: [r.address_line, r.area, r.city, r.district].filter(Boolean).join(", "),
      dupCount: dup, callAttempts: Number(r.call_attempts) || 0, source: r.source ?? null, isManual: !!r.is_manual, createdAt: r.created_at,
      productId: r.order_items?.[0]?.product_id ?? null, productName: r.order_items?.[0]?.product_name ?? null, userAgent: r.client_user_agent ?? null,
    }, model);
  }
  const open = orders.findIndex((o) => !DONE.has(o.status));
  const activeIndex = open >= 0 ? open : 0;

  // Colour swap: active products in the same category as the active order's first item.
  let colours: CallerData["colours"] = [];
  const first = orders[activeIndex]?.items[0];
  const cat = first?.productId ? pics[first.productId]?.category : null;
  if (cat) {
    const { data } = await db.from("products").select("id, name_en, name_bn, images").eq("category_id", cat).eq("is_active", true).limit(12);
    colours = ((data ?? []) as any[]).map((p) => ({ productId: p.id, label: colourLabel(p.name_en || p.name_bn || ""), image: p.images?.[0] ?? null }));
  }

  return {
    phone: local,
    name: String(rows[0].customer_name || "Customer"),
    counts, badge, orders, activeIndex, colours,
  };
}

/** "Premium Pregnancy Pillow (Coral Pink)" → "Coral Pink"; otherwise the name itself. */
export function colourLabel(name: string): string {
  const m = String(name).match(/\(([^()]+)\)\s*$/);
  return (m ? m[1] : name).trim();
}
