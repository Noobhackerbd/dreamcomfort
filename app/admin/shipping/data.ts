// app/admin/shipping/data.ts — Admin → Shipping: what was shipped on a day, and what is
// confirmed but not shipped yet.
//
// "Shipped on a day" = the order turned "shipped" that day, by any route:
//   • scanned at Dispatch (orders.handed_at),
//   • changed by hand or picked up by the courier (order_activity: status → shipped; the
//     courier cron logs as "কুরিয়ার").
// An order counts on the first day it was shipped.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";

export type ShipRow = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  status: string;
  courier: string | null;
  tracking_id: string | null;
  courier_status: string | null;
  courier_last_raw: string | null;
  label_printed: boolean;
  total: number;
  created_at: string;
  items: { name: string; qty: number }[];
  pieces: number;
  at: string;          // shipped at (shipped list) / confirmed at (pending list)
  how?: "scan" | "courier" | "hand";
  by?: string | null;
};

const COLS =
  "id, order_number, customer_name, customer_phone, status, courier, tracking_id, courier_status, courier_last_raw, label_printed, total, created_at, handed_at, order_items(product_name, quantity)";

const DAY_MS = 86400000;
const BD_OFFSET = 6 * 3600000;

/** Today in Bangladesh, "YYYY-MM-DD". */
export const bdToday = () => new Date(Date.now() + BD_OFFSET).toISOString().slice(0, 10);
const bdDayOf = (iso: string) => new Date(Date.parse(iso) + BD_OFFSET).toISOString().slice(0, 10);
const dayStart = (d: string) => new Date(`${d}T00:00:00.000+06:00`).toISOString();
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999+06:00`).toISOString();

/** Page through a query (PostgREST returns at most 1000 rows per call). */
async function all<T>(make: (from: number, to: number) => any, max = 10000): Promise<{ rows: T[]; error: any }> {
  const rows: T[] = [];
  for (let off = 0; off < max; off += 1000) {
    const { data, error } = await make(off, off + 999);
    if (error) return { rows, error };
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return { rows, error: null };
}

function toRow(o: any): Omit<ShipRow, "at"> {
  const items = ((o.order_items ?? []) as any[]).map((it) => ({ name: String(it.product_name || "পণ্য"), qty: Number(it.quantity) || 0 }));
  return {
    id: o.id, order_number: o.order_number, customer_name: o.customer_name ?? "", customer_phone: o.customer_phone ?? "",
    status: o.status, courier: o.courier ?? null, tracking_id: o.tracking_id ?? null,
    courier_status: o.courier_status ?? null, courier_last_raw: o.courier_last_raw ?? null,
    label_printed: !!o.label_printed, total: Number(o.total || 0), created_at: o.created_at,
    items, pieces: items.reduce((n, it) => n + it.qty, 0),
  };
}

async function ordersByIds(ids: string[]): Promise<any[]> {
  const db = getServerSupabase();
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await db.from("orders").select(COLS).in("id", ids.slice(i, i + 150)).is("deleted_at", null);
    out.push(...(data ?? []));
  }
  return out;
}

type Ev = { id: string; at: string; how: "scan" | "courier" | "hand"; by: string | null };

/** Every "became shipped" event between two instants, earliest per order. */
async function shipEvents(fromIso: string, toIso: string): Promise<{ events: Map<string, Ev>; error: string | null }> {
  const db = getServerSupabase();
  const [handed, acts] = await Promise.all([
    all<any>((a, b) => db.from("orders").select("id, handed_at").gte("handed_at", fromIso).lte("handed_at", toIso).is("deleted_at", null).range(a, b)),
    all<any>((a, b) => db.from("order_activity").select("order_id, created_at, actor_name, actor_role")
      .eq("action", "status").eq("detail->>to", "shipped").gte("created_at", fromIso).lte("created_at", toIso)
      .order("created_at", { ascending: true }).range(a, b)),
  ]);
  const events = new Map<string, Ev>();
  const put = (e: Ev) => { const cur = events.get(e.id); if (!cur || e.at < cur.at) events.set(e.id, e); };
  for (const o of handed.rows) if (o.handed_at) put({ id: o.id, at: o.handed_at, how: "scan", by: null });
  for (const a of acts.rows) {
    const sys = a.actor_role === "system";
    put({ id: a.order_id, at: a.created_at, how: sys ? "courier" : "hand", by: sys ? null : a.actor_name ?? null });
  }
  // A scan and a hand change a few seconds apart are one event — keep it as a scan.
  for (const o of handed.rows) {
    const e = events.get(o.id);
    if (e && e.how !== "scan" && Math.abs(Date.parse(e.at) - Date.parse(o.handed_at)) < 120000) events.set(o.id, { ...e, how: "scan" });
  }
  const err = handed.error && acts.error ? (handed.error.message || "query failed") : null;
  return { events, error: err };
}

/** Orders shipped on Bangladesh day `d`, plus a count for each of the last `span` days. */
export async function shippedOn(d: string, span = 14) {
  const lastDay = d > bdToday() ? bdToday() : d;
  const firstDay = new Date(Date.parse(`${lastDay}T00:00:00Z`) - (span - 1) * DAY_MS).toISOString().slice(0, 10);
  // Look a week further back so an order shipped earlier isn't counted again on a later day.
  const lookBack = new Date(Date.parse(dayStart(firstDay)) - 7 * DAY_MS).toISOString();
  const { events, error } = await shipEvents(lookBack, dayEnd(lastDay));

  const counts = new Map<string, number>();
  for (const e of events.values()) { const k = bdDayOf(e.at); counts.set(k, (counts.get(k) || 0) + 1); }
  const days: { d: string; n: number }[] = [];
  for (let i = 0; i < span; i++) {
    const k = new Date(Date.parse(`${firstDay}T00:00:00Z`) + i * DAY_MS).toISOString().slice(0, 10);
    days.push({ d: k, n: counts.get(k) || 0 });
  }

  const todays = Array.from(events.values()).filter((e) => bdDayOf(e.at) === d);
  const orders = await ordersByIds(todays.map((e) => e.id));
  const ev = new Map(todays.map((e) => [e.id, e]));
  const rows: ShipRow[] = orders
    .map((o) => { const e = ev.get(o.id)!; return { ...toRow(o), at: e.at, how: e.how, by: e.by }; })
    .sort((a, b) => b.at.localeCompare(a.at));
  return { rows, days, error };
}

/** Confirmed (or processing) orders that haven't left yet, oldest first. */
export async function confirmedNotShipped() {
  const db = getServerSupabase();
  const { rows: raw, error } = await all<any>((a, b) => db.from("orders").select(COLS)
    .in("status", ["confirmed", "processing"]).is("deleted_at", null)
    .order("created_at", { ascending: true }).range(a, b), 3000);
  // When it was confirmed: the latest status → confirmed in the timeline, else the order time.
  const confirmedAt = new Map<string, string>();
  const ids = raw.map((o) => o.id);
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await db.from("order_activity").select("order_id, created_at")
      .eq("action", "status").eq("detail->>to", "confirmed").in("order_id", ids.slice(i, i + 150));
    for (const a of (data ?? []) as any[]) {
      const cur = confirmedAt.get(a.order_id);
      if (!cur || a.created_at > cur) confirmedAt.set(a.order_id, a.created_at);
    }
  }
  const rows: ShipRow[] = raw
    .map((o) => ({ ...toRow(o), at: confirmedAt.get(o.id) || o.created_at }))
    .sort((a, b) => a.at.localeCompare(b.at));
  return { rows, error: error?.message ?? null };
}
