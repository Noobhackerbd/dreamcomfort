// lib/admin-notifications.ts — the admin's live counts and booked reminders (bell, nav badges,
// and the Android app's Alerts / Home). Resilient to missing tables and columns.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import type { BookedItem } from "@/app/admin/BookedReminders";

export interface Notif { booked: BookedItem[]; pending: number; abandoned: number; lowStock: number; support: number; returnsWaiting: number; noEntry: number; unshippedLate: number; courierHold: number }

/** Shared admin notifications: booked reminders (due/overdue), pending orders,
 *  abandoned carts, low-stock products. Resilient to missing tables/columns. */
export async function getNotifications(): Promise<Notif> {
  const supabase = getServerSupabase();
  const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + 6 * 3600 * 1000 + 3 * 86400000).toISOString().slice(0, 10);
  const empty: Notif = { booked: [], pending: 0, abandoned: 0, lowStock: 0, support: 0, returnsWaiting: 0, noEntry: 0, unshippedLate: 0, courierHold: 0 };
  try {
    const [bookedRes, pendingRes, abandonedRes, lowStockRes, supportRes, returnsRes, noEntryRes, lateRes, holdRes] = await Promise.all([
      supabase.from("orders").select("id, order_number, customer_name, customer_phone, booked_date, total")
        .eq("is_booked", true).not("booked_date", "is", null).lte("booked_date", cutoff)
        .not("status", "in", "(delivered,cancelled,returned)").order("booked_date", { ascending: true }).limit(60),
      supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("abandoned_carts").select("id", { count: "exact", head: true }).eq("status", "abandoned"),
      supabase.from("products").select("id", { count: "exact", head: true }).lte("stock", 5),
      supabase.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open"),
      // Returned parcels not scanned in yet (0 until supabase-migration-returns.sql runs).
      supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "returned")
        .not("returned_at", "is", null).is("return_received_at", null).is("deleted_at", null)
        .or("courier.is.null,courier.not.ilike.*carry*"), // CarryBee parcels aren't tracked in Returns
      // Handed to the courier 2h+ ago (last 3 days) but the courier still shows "pickup requested".
      supabase.from("orders").select("id", { count: "exact", head: true })
        .gte("handed_at", new Date(Date.now() - 3 * 86400000).toISOString())
        .lte("handed_at", new Date(Date.now() - 2 * 3600000).toISOString())
        .or("courier_status.is.null,courier_status.in.(pickup_requested,pending,unknown)")
        .not("status", "in", "(delivered,returned,cancelled)").is("deleted_at", null),
      // Confirmed a day ago or more and still not shipped (counted from the order time).
      supabase.from("orders").select("id", { count: "exact", head: true })
        .in("status", ["confirmed", "processing"]).lte("created_at", new Date(Date.now() - 24 * 3600000).toISOString()).is("deleted_at", null),
      // The courier put the parcel on hold (courier status "hold"), not finished yet.
      supabase.from("orders").select("id", { count: "exact", head: true })
        .eq("courier_status", "hold").not("status", "in", "(delivered,returned,cancelled)").is("deleted_at", null),
    ]);
    const booked: BookedItem[] = ((bookedRes.data ?? []) as any[]).map((b) => ({
      id: b.id, order_number: b.order_number, name: b.customer_name ?? "", phone: b.customer_phone ?? "",
      date: b.booked_date, total: Number(b.total || 0), overdue: b.booked_date < today,
    }));
    return { booked, pending: pendingRes.count ?? 0, abandoned: abandonedRes.count ?? 0, lowStock: lowStockRes.count ?? 0, support: supportRes.count ?? 0, returnsWaiting: returnsRes.error ? 0 : returnsRes.count ?? 0, noEntry: noEntryRes.error ? 0 : noEntryRes.count ?? 0, unshippedLate: lateRes.error ? 0 : lateRes.count ?? 0, courierHold: holdRes.error ? 0 : holdRes.count ?? 0 };
  } catch {
    return empty;
  }
}

