// lib/order-courier.ts — changing an order's status, with the CarryBee rule in one place
// (used by the admin panel and the mobile app).
//
// Rule: when "auto-send to CarryBee on confirm" is on, an order only becomes "confirmed"
// AFTER CarryBee has accepted it and returned a consignment id. If CarryBee refuses
// (bad address, phone, store, network…), the order keeps its old status and you get
// CarryBee's error — so nothing is "confirmed" that the courier doesn't know about.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import { getSmsTemplates, getCarryBeeSettings } from "@/lib/settings";
import { queueSms } from "@/lib/sms";
import { fillTemplate, withTrackLink, STATUS_SMS_MAP } from "@/lib/sms/templates";
import { trackUrl } from "@/lib/track-link";
import { createParcel, carrybeeConfigured } from "@/lib/carrybee";
import { addressText } from "@/lib/address-text";
import { siblingsOf, confirmBlockedBy, blockedMessage, cancelPendingSiblings, type SiblingOrder } from "@/lib/order-duplicates";

export const ORDER_STATUSES = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "returned"];

export type PushResult = { ok: true; consignmentId: string; deliveryFee?: number; status?: string } | { ok: false; error: string };

/** Create the CarryBee consignment for an order and store it on the order. */
export async function pushOrderToCarryBee(orderId: string, opts: { merchantOrderId?: string } = {}): Promise<PushResult> {
  if (!(await carrybeeConfigured())) {
    return { ok: false, error: "CarryBee কনফিগার করা হয়নি (Settings পেজে CarryBee তথ্য দিন)।" };
  }
  const supabase = getServerSupabase();
  const { data: order } = await supabase
    .from("orders")
    .select("*, order_items(product_name, quantity)")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "অর্ডার পাওয়া যায়নি।" };

  if (order.tracking_id && order.courier === "CarryBee") {
    return { ok: false, error: `এই অর্ডার ইতিমধ্যে CarryBee-তে পাঠানো হয়েছে (${order.tracking_id})।` };
  }

  const items = order.order_items ?? [];
  const qty = items.reduce((n: number, it: any) => n + Number(it.quantity || 0), 0) || 1;
  // One line for the courier; area / city / district only when the line doesn't already say them.
  const address = addressText(order);
  const productDesc = items.map((it: any) => `${it.product_name} x${it.quantity}`).join(", ").slice(0, 250);

  // Default parcel weight from Settings (kg → grams); falls back to 1.5kg.
  const cb = await getCarryBeeSettings();
  const weightGrams = Math.max(1, Math.round((Number(cb.defaultWeight) || 1.5) * 1000));

  const res = await createParcel({
    recipientName: order.customer_name,
    recipientPhone: order.customer_phone,
    recipientAddress: address,
    collectableAmount: Number(order.total), // COD
    itemQuantity: qty,
    itemWeightGrams: weightGrams,
    merchantOrderId: opts.merchantOrderId || order.order_number,
    specialInstruction: order.notes || "",
    productDescription: productDesc,
  });

  if (!res.ok || !res.consignmentId) return { ok: false, error: res.error ?? "CarryBee অর্ডার ব্যর্থ — consignment id পাওয়া যায়নি।" };

  await supabase.from("orders").update({ courier: "CarryBee", tracking_id: res.consignmentId }).eq("id", orderId);
  return { ok: true, consignmentId: res.consignmentId, deliveryFee: res.deliveryFee, status: res.status };
}

/**
 * The courier rejected or cancelled the parcel: book it again with the same details.
 * The old consignment id is let go (returned as `previous`), a new one is created, and the
 * order's courier tracking (status, pickup time, label printed, handed over) starts afresh so
 * the new label prints and Dispatch counts it again. If CarryBee refuses, the old id stays.
 */
export async function resendOrderToCarryBee(orderId: string): Promise<(PushResult & { previous?: string })> {
  if (!(await carrybeeConfigured())) {
    return { ok: false, error: "CarryBee কনফিগার করা হয়নি (Settings পেজে CarryBee তথ্য দিন)।" };
  }
  const supabase = getServerSupabase();
  const { data: order } = await supabase.from("orders").select("order_number, courier, tracking_id").eq("id", orderId).single();
  if (!order) return { ok: false, error: "অর্ডার পাওয়া যায়নি।" };
  if (!order.tracking_id || order.courier !== "CarryBee") {
    return { ok: false, error: "এই অর্ডার এখনো CarryBee-তে যায়নি — সাধারণভাবে পাঠান।" };
  }
  const previous = order.tracking_id as string;

  await supabase.from("orders").update({ tracking_id: null }).eq("id", orderId);
  let res = await pushOrderToCarryBee(orderId);
  // Some couriers refuse a second parcel with the same merchant order id → mark it as a resend.
  if (!res.ok && /duplicate|already|exist|unique|same/i.test(res.error)) {
    res = await pushOrderToCarryBee(orderId, { merchantOrderId: `${order.order_number}-R${Date.now().toString(36).slice(-3).toUpperCase()}` });
  }
  if (!res.ok) {
    await supabase.from("orders").update({ courier: "CarryBee", tracking_id: previous }).eq("id", orderId);
    return res;
  }
  // Start the new parcel's tracking afresh. (Separate updates: older databases may lack a column.)
  const now = new Date().toISOString();
  await supabase.from("orders").update({ courier_status: "pending", courier_status_at: now, courier_last_raw: null, courier_pickup_at: null }).eq("id", orderId);
  await supabase.from("orders").update({ label_printed_at: null }).eq("id", orderId);
  await supabase.from("orders").update({ handed_at: null, no_entry_alerted_at: null }).eq("id", orderId);
  return { ...res, previous };
}

/**
 * Set an order's status. Confirming with CarryBee auto-send on: CarryBee first; the
 * status changes only when it returns a consignment id. Then the status SMS (which can
 * now include the tracking id).
 */
export async function setOrderStatus(orderId: string, status: string): Promise<{ ok: true; trackingId?: string; cancelledDuplicates?: string[] } | { ok: false; error: string; courierFailed?: boolean; duplicateOf?: string }> {
  if (!ORDER_STATUSES.includes(status)) return { ok: false, error: "invalid status" };
  const supabase = getServerSupabase();
  let trackingId: string | undefined;

  // One customer, one confirmed order per 3 days (lib/order-duplicates.ts). Checked
  // before CarryBee, so a blocked confirm never creates a parcel.
  let dupInfo: { number: string; siblings: SiblingOrder[] } | null = null;
  if (status === "confirmed") {
    const { order, siblings } = await siblingsOf(orderId);
    const other = confirmBlockedBy(siblings);
    if (other) return { ok: false, error: blockedMessage(other), duplicateOf: other.order_number };
    if (order) dupInfo = { number: order.order_number, siblings };
  }

  if (status === "confirmed") {
    const cb = await getCarryBeeSettings().catch(() => null);
    if (cb?.autoOnConfirm && cb.clientId && cb.clientSecret && cb.clientContext) {
      const { data: cur } = await supabase.from("orders").select("courier, tracking_id").eq("id", orderId).single();
      if (cur?.courier === "CarryBee" && cur?.tracking_id) {
        trackingId = cur.tracking_id; // already with CarryBee
      } else {
        let pushed: PushResult;
        try {
          pushed = await pushOrderToCarryBee(orderId);
        } catch (e: any) {
          pushed = { ok: false, error: e?.message || "CarryBee-তে পাঠানো যায়নি।" };
        }
        if (!pushed.ok) {
          return { ok: false, courierFailed: true, error: `CarryBee: ${pushed.error} — অর্ডার কনফার্ম হয়নি। ঠিকানা/ফোন ঠিক করে আবার চেষ্টা করুন।` };
        }
        trackingId = pushed.consignmentId;
      }
    }
  }

  const { error } = await supabase.from("orders").update({ status }).eq("id", orderId);
  if (error) return { ok: false, error: error.message };

  await sendStatusSms(orderId, status);
  // The customer's other pending orders within 3 days are duplicates now — cancel them.
  const cancelledDuplicates = dupInfo ? await cancelPendingSiblings(dupInfo.siblings, dupInfo.number) : [];
  return { ok: true, trackingId, ...(cancelledDuplicates.length ? { cancelledDuplicates } : {}) };
}

/** The status SMS for statuses that have a template (confirmed / shipped / delivered).
 *  Best-effort: never throws. */
export async function sendStatusSms(orderId: string, status: string): Promise<void> {
  const templateKey = STATUS_SMS_MAP[status];
  if (!templateKey) return;
  try {
    const supabase = getServerSupabase();
    const { data: order } = await supabase
      .from("orders")
      .select("customer_name, customer_phone, order_number, tracking_id")
      .eq("id", orderId)
      .single();
    if (order) {
      const templates = await getSmsTemplates();
      const msg = fillTemplate(withTrackLink((templates as any)[templateKey], templateKey), {
        name: order.customer_name,
        order: order.order_number,
        tracking: order.tracking_id ?? "",
        link: trackUrl(order.order_number),
      });
      queueSms({ phone: order.customer_phone, message: msg, orderId, event: templateKey });
    }
  } catch { /* never block a status change on SMS */ }
}
