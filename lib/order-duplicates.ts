// lib/order-duplicates.ts — one customer, one order per 3 days.
//
// A customer (matched by the 10-digit subscriber number, so 01… / 8801… / +880… all match)
// often orders 2–4 times in a few days: double taps, a changed colour, a second ad click.
// Rules:
//   • Ads: a new website order from a phone that already has a live (not cancelled) order
//     in the last 3 days does NOT send Purchase to Meta / TikTok (track_suppressed).
//   • Confirming: if another order from the same phone within ±3 days is already
//     confirmed / processing / shipped / delivered, confirming is refused.
//   • After an order is confirmed, the customer's other PENDING orders within ±3 days are
//     cancelled automatically (reason saved, logged as "সিস্টেম"), with no SMS.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";

export const DUP_WINDOW_DAYS = 3;
const DAY_MS = 864e5;
/** Statuses that mean "this order is going to the customer". */
export const LIVE_STATUSES = ["confirmed", "processing", "shipped", "delivered"];

export interface SiblingOrder {
  id: string;
  order_number: string;
  status: string;
  created_at: string;
}

/** 10-digit subscriber number (e.g. 1712345678) — "" when it isn't a usable phone. */
export function phoneCore(p: string | null | undefined): string {
  let d = String(p ?? "").replace(/\D/g, "");
  if (d.startsWith("88")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 9 ? d : "";
}

/** Orders from the same phone created between `fromMs` and `toMs` (not trashed). */
async function ordersForPhone(phone: string, fromMs: number, toMs: number, excludeId?: string): Promise<SiblingOrder[]> {
  const core = phoneCore(phone);
  if (!core) return [];
  const supabase = getServerSupabase();
  const base = () =>
    supabase
      .from("orders")
      .select("id, order_number, status, created_at")
      .ilike("customer_phone", `%${core}`)
      .gte("created_at", new Date(fromMs).toISOString())
      .lte("created_at", new Date(toMs).toISOString())
      .order("created_at", { ascending: true })
      .limit(50);
  let { data, error } = await base().is("deleted_at", null);
  if (error && ((error as any).code === "42703" || /deleted_at/i.test(error.message || ""))) {
    ({ data, error } = await base()); // trash column not added yet
  }
  if (error || !data) return [];
  return (data as SiblingOrder[]).filter((o) => o.id !== excludeId);
}

/**
 * At checkout: does this phone already have a live order (anything but cancelled) in the
 * last 3 days? Returns that order's number, or null. One indexed query; never throws.
 */
export async function recentOrderFor(phone: string): Promise<string | null> {
  try {
    const now = Date.now();
    const list = await ordersForPhone(phone, now - DUP_WINDOW_DAYS * DAY_MS, now);
    const hit = list.find((o) => o.status !== "cancelled");
    return hit ? hit.order_number : null;
  } catch {
    return null;
  }
}

/** This phone's orders from the last 3 days (for a new order being created now). */
export async function recentOrdersForPhone(phone: string): Promise<SiblingOrder[]> {
  const now = Date.now();
  try { return await ordersForPhone(phone, now - DUP_WINDOW_DAYS * DAY_MS, now); } catch { return []; }
}

/** The same customer's other orders within ±3 days of this order. */
export async function siblingsOf(orderId: string): Promise<{ order: SiblingOrder & { customer_phone: string } | null; siblings: SiblingOrder[] }> {
  const supabase = getServerSupabase();
  const { data: order } = await supabase
    .from("orders")
    .select("id, order_number, status, created_at, customer_phone")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return { order: null, siblings: [] };
  const t = new Date((order as any).created_at).getTime();
  const siblings = await ordersForPhone((order as any).customer_phone, t - DUP_WINDOW_DAYS * DAY_MS, t + DUP_WINDOW_DAYS * DAY_MS, orderId);
  return { order: order as any, siblings };
}

/** Refuse a confirm when the customer already has a live order within ±3 days. */
export function confirmBlockedBy(siblings: SiblingOrder[]): SiblingOrder | null {
  return siblings.find((s) => LIVE_STATUSES.includes(s.status)) ?? null;
}

export function blockedMessage(other: SiblingOrder): string {
  return `এই কাস্টমারের ${other.order_number} অর্ডার আগেই কনফার্ম করা আছে (${DUP_WINDOW_DAYS} দিনের মধ্যে)। একই কাস্টমারের দুইটা অর্ডার কনফার্ম করা যাবে না।`;
}

/**
 * After `confirmedNumber` is confirmed: cancel the customer's other PENDING orders within
 * ±3 days. Direct update (no status SMS to the customer). Returns the cancelled numbers.
 */
export async function cancelPendingSiblings(siblings: SiblingOrder[], confirmedNumber: string): Promise<string[]> {
  const pending = siblings.filter((s) => s.status === "pending");
  if (!pending.length) return [];
  const supabase = getServerSupabase();
  const ids = pending.map((s) => s.id);
  const { error } = await supabase.from("orders").update({ status: "cancelled" }).in("id", ids).eq("status", "pending");
  if (error) return [];
  const reason = `ডুপ্লিকেট অর্ডার — ${confirmedNumber} কনফার্ম হয়েছে`;
  // cancel_reason exists only after supabase-migration-cancel-reason.sql; ignore if missing.
  try { await supabase.from("orders").update({ cancel_reason: reason }).in("id", ids); } catch {}
  try {
    await supabase.from("order_activity").insert(
      pending.map((s) => ({
        order_id: s.id, action: "status", actor_name: "সিস্টেম", actor_role: "system", actor_email: null,
        detail: { from: "pending", to: "cancelled", reason },
      })),
    );
  } catch {}
  return pending.map((s) => s.order_number);
}
