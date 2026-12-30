"use server";
// app/admin/caller/actions.ts — what the phone app's call popup can do. Each one goes through
// the same order actions (and the same role checks) as the orders page.
import { getServerSupabase } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/admin-auth";
import { logOrderActivity } from "@/lib/order-activity";
import { updateOrderStatus, saveBooking, saveOrderInfo, saveOrderItemsAndTotals, logCallAttempt } from "@/app/admin/orders/actions";

type Res = { ok: boolean; error?: string; needReason?: boolean };

export async function callerConfirm(orderId: string): Promise<Res> {
  const r: any = await updateOrderStatus(orderId, "confirmed");
  return r?.ok === false ? { ok: false, error: r.error || "Could not confirm." } : { ok: true };
}

export async function callerCancel(orderId: string, reason: string): Promise<Res> {
  const r: any = await updateOrderStatus(orderId, "cancelled", reason);
  return r?.ok === false ? { ok: false, error: r.error || "Could not cancel.", needReason: !!r.needReason } : { ok: true };
}

/** "Wants it later": the order is marked Booked for a date (YYYY-MM-DD). */
export async function callerHold(orderId: string, date: string): Promise<Res> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Pick a date." };
  const r: any = await saveBooking(orderId, true, date);
  return r?.ok ? { ok: true } : { ok: false, error: r?.error || "Could not save." };
}

/** Edit from the call: quantity, colour (another product, same agreed price), address, courier note. */
export async function callerSave(orderId: string, p: { qty?: number; productId?: string | null; address?: string; courierNote?: string }): Promise<Res> {
  await requireStaff();
  const db = getServerSupabase();
  const { data: o } = await db.from("orders")
    .select("customer_name, customer_phone, customer_email, address_line, area, city, district, postcode, notes, shipping_fee, discount, order_items(product_id, product_name, unit_price, quantity)")
    .eq("id", orderId).maybeSingle();
  if (!o) return { ok: false, error: "Order not found." };
  const items = ((o as any).order_items ?? []) as any[];

  // Items: only the first line changes (quantity / colour); the price per piece stays as agreed.
  const qty = p.qty != null ? Math.max(1, Math.min(20, Math.floor(p.qty))) : null;
  let newProduct: { id: string; name: string } | null = null;
  if (p.productId && items[0] && p.productId !== items[0].product_id) {
    const { data: pr } = await db.from("products").select("id, name_en, name_bn").eq("id", p.productId).maybeSingle();
    if (pr) newProduct = { id: (pr as any).id, name: String((pr as any).name_bn || (pr as any).name_en) };
  }
  if (items.length && (newProduct || (qty != null && qty !== Number(items[0].quantity)))) {
    const next = items.map((it, i) => i === 0
      ? { product_id: newProduct?.id ?? it.product_id, product_name: newProduct?.name ?? it.product_name, unit_price: Number(it.unit_price), quantity: qty ?? Number(it.quantity) }
      : { product_id: it.product_id, product_name: it.product_name, unit_price: Number(it.unit_price), quantity: Number(it.quantity) });
    const r: any = await saveOrderItemsAndTotals(orderId, next, Number((o as any).shipping_fee) || 0, Number((o as any).discount) || 0);
    if (!r?.ok) return { ok: false, error: r?.error || "Could not save the items." };
  }

  const addr = p.address?.trim();
  if ((addr && addr !== (o as any).address_line) || p.courierNote !== undefined) {
    const r: any = await saveOrderInfo(orderId, {
      customer_name: (o as any).customer_name, customer_phone: (o as any).customer_phone, customer_email: (o as any).customer_email ?? "",
      address_line: addr || (o as any).address_line, area: (o as any).area ?? "", city: (o as any).city ?? "", district: (o as any).district ?? "",
      postcode: (o as any).postcode ?? "", notes: (o as any).notes ?? "",
      ...(p.courierNote !== undefined ? { courier_note: p.courierNote } : {}),
    });
    if (!r?.ok) return { ok: false, error: r?.error || "Could not save the address." };
  }
  return { ok: true };
}

/** After a call: what happened, written to the order's activity (Admin → Team counts it). */
export async function callerLogCall(orderId: string, d: { outcome: string; seconds: number; dir: "in" | "out"; note?: string; remindAt?: string | null }): Promise<Res> {
  const me = await requireStaff();
  await logOrderActivity(me, orderId, "call", {
    via: "app", outcome: String(d.outcome).slice(0, 20), seconds: Math.max(0, Math.round(d.seconds) || 0),
    dir: d.dir === "out" ? "out" : "in", ...(d.note?.trim() ? { note: d.note.trim().slice(0, 300) } : {}),
    ...(d.remindAt ? { remind: d.remindAt } : {}),
  });
  return { ok: true };
}

/** An outgoing call nobody answered: +1 on the call counter, as the Call button does. */
export async function callerNoAnswer(orderId: string): Promise<Res & { count?: number }> {
  const r: any = await logCallAttempt(orderId);
  return r?.ok ? { ok: true, count: r.count } : { ok: false, error: r?.error || "Could not count the call." };
}
