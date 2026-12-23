// lib/analytics-store.ts — pre-computed analytics data, so admin pages open fast.
//
// The slow part of analytics was counting big tables (page_visits, events_log) on every
// page load. Now:
//   • Daily rollups — for each finished day: unique visitors, sessions, sessions per hour,
//     and pixel-event counts. Computed ONCE per day and saved in the settings table
//     (key "analytics_daily_v1"). /api/cron/analytics fills new days every 5 minutes.
//   • Today — the same numbers for today, recomputed at most once a minute (data cache).
//   • Orders and order lines for the last ~13 months — read once and kept in the Next data
//     cache for a minute or two, shared by the Dashboard and Analytics.
// So a page load reads a few cached blobs instead of tens of thousands of rows.

import { unstable_cache, revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { DAY_MS, dhakaDay, dhakaHour, todayDhaka, dayStartMs, fetchOrders, fetchAllRows, visitStats, dailyScores, type DayScore } from "@/lib/analytics";

const iso = (ms: number) => new Date(ms).toISOString();

/** Service-role client whose requests are never stored in Next's fetch cache. The functions
 *  below run inside unstable_cache, where Next would otherwise keep each raw response —
 *  the blobs would never refresh. Caching is done once, at the unstable_cache level. */
function sb() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    global: { fetch: (input: any, init?: any) => fetch(input, { ...init, cache: "no-store" }) },
  });
}
export const EVENTS = ["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"] as const;

/** First day of the month 12 months ago (Dhaka) — the start of the cached history. */
export function historyStartMs(): number {
  const t = todayDhaka();
  let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) - 12;
  while (m < 1) { m += 12; y -= 1; }
  return dayStartMs(`${y}-${String(m).padStart(2, "0")}-01`);
}

// ───────────────────────────── Orders ─────────────────────────────

/** A compact order row (short keys keep the cached blob small). */
export type CO = {
  id: string; t: number; st: string; tot: number; ph: string; loc: string; dist: string;
  src: string | null; man: boolean; sa: number | null; rs: string | null; cr: string | null;
};

async function readOrders(fromMs: number, toMs?: number): Promise<{ rows: CO[]; hasReason: boolean }> {
  const supabase = sb();
  const crProbe = await supabase.from("orders").select("cancel_reason").limit(1);
  const hasReason = !crProbe.error;
  const raw = await fetchOrders(
    "id, created_at, status, total, customer_phone, area, city, district, source, is_manual, courier, courier_status_at" + (hasReason ? ", cancel_reason" : ""),
    iso(fromMs), iso(toMs ?? Date.now() + 60000), supabase,
  );
  const rows: CO[] = (raw as any[]).map((o) => ({
    id: o.id, t: Date.parse(o.created_at), st: o.status, tot: Number(o.total || 0),
    ph: String(o.customer_phone || "").replace(/\D/g, "").slice(-10),
    loc: (String(o.area || o.city || o.district || "Unknown").trim() || "Unknown"),
    dist: (String(o.district || o.city || "Unknown").trim() || "Unknown").replace(/\s+(district|zila|জেলা)$/i, ""),
    src: o.source ?? null, man: !!o.is_manual,
    sa: o.courier_status_at ? Date.parse(o.courier_status_at) : null,
    rs: o.status === "cancelled" ? (o.cancel_reason ?? null) : null,
    cr: o.courier ?? null,
  }));
  return { rows, hasReason };
}

/** Orders since `fromMs` (use historyStartMs()), cached for a minute. */
export const cachedOrders = unstable_cache((fromMs: number) => readOrders(fromMs), ["an-orders-v3"], { revalidate: 60, tags: ["an-orders"] });

/** Orders since `fromMs`: older days from the cache, TODAY read live (a few dozen rows), so
 *  new orders and status changes made today always show at once. */
export async function ordersSince(fromMs: number): Promise<{ rows: CO[]; hasReason: boolean }> {
  const hist = historyStartMs();
  const todayStart = dayStartMs(todayDhaka());
  if (fromMs >= hist) {
    const [all, live] = await Promise.all([cachedOrders(hist), readOrders(Math.max(fromMs, todayStart))]);
    const older = all.rows.filter((o) => o.t >= fromMs && o.t < todayStart);
    return { rows: [...older, ...live.rows.filter((o) => o.t >= todayStart)], hasReason: all.hasReason };
  }
  return readOrders(fromMs);
}

// ───────────────────────────── Order lines ─────────────────────────────

/** Order lines with product names stored once: rows = [orderId, nameIndex, qty, unitPrice]. */
export type ItemsBlob = { names: string[]; rows: [string, number, number, number][] };

async function readItems(fromMs: number): Promise<ItemsBlob> {
  const supabase = sb();
  const raw = await fetchAllRows<{ order_id: string; product_name: string; quantity: number; unit_price: number }>((head) => {
    const q: any = supabase.from("order_items").select("order_id, product_name, quantity, unit_price, orders!inner(created_at, deleted_at)", head ? { count: "exact", head: true } : undefined)
      .gte("orders.created_at", iso(fromMs)).is("orders.deleted_at", null);
    return head ? q : q.order("order_id", { ascending: true });
  });
  const idx = new Map<string, number>(); const names: string[] = [];
  const rows: ItemsBlob["rows"] = raw.map((r) => {
    const n = String(r.product_name || "—");
    if (!idx.has(n)) { idx.set(n, names.length); names.push(n); }
    return [r.order_id, idx.get(n)!, Number(r.quantity || 0), Number(r.unit_price || 0)];
  });
  return { names, rows };
}

export const cachedItems = unstable_cache(readItems, ["an-items-v1"], { revalidate: 120, tags: ["an-items"] });

// ───────────────────────────── Daily rollups ─────────────────────────────

/** One day: u = unique visitors, s = sessions, h = sessions per hour,
 *  e = event counts [browser, server] (null when they could not be read). */
export type DayRoll = { u: number; s: number; h: number[]; e: Record<string, [number, number]> | null };
type RollStore = { v: 1; days: Record<string, DayRoll> };
const ROLL_KEY = "analytics_daily_v1";

async function readRollStore(): Promise<RollStore> {
  const { data } = await sb().from("settings").select("value").eq("key", ROLL_KEY).maybeSingle();
  const v = (data as any)?.value;
  return v && v.days ? (v as RollStore) : { v: 1, days: {} };
}

export const cachedRollups = unstable_cache(readRollStore, ["an-rollups-v1"], { revalidate: 300, tags: ["an-rollups"] });

/** Visitors + events for [fromMs, toMs) — a single day or the part of today so far. */
async function computeRoll(fromMs: number, toMs: number): Promise<DayRoll> {
  const supabase = sb();
  const [vr, er] = await Promise.all([
    supabase.rpc("dc_visit_stats", { p_from: iso(fromMs), p_to: iso(toMs) }).abortSignal(AbortSignal.timeout(9000)).then((r) => r, () => ({ error: true, data: null }) as any),
    supabase.rpc("dc_event_counts", { p_from: iso(fromMs), p_to: iso(toMs), p_by_day: false }).abortSignal(AbortSignal.timeout(9000)).then((r) => r, () => ({ error: true, data: null }) as any),
  ]);
  const roll: DayRoll = { u: 0, s: 0, h: new Array(24).fill(0), e: null };
  if (!vr.error && Array.isArray(vr.data)) {
    for (const row of vr.data as any[]) {
      if (row.day == null && row.hour == null) { roll.u = Number(row.visitors || 0); roll.s = Number(row.sessions || 0); }
      else if (row.day == null && row.hour != null) roll.h[Number(row.hour)] = Number(row.sessions || 0);
    }
  } else {
    const [v] = await visitStats([{ from: iso(fromMs), to: iso(toMs) }], supabase); // no RPC: page the rows (one day is small)
    roll.u = v.unique; roll.s = v.sessions; roll.h = v.byHour;
  }
  if (!er.error && Array.isArray(er.data)) {
    const e: Record<string, [number, number]> = {};
    for (const n of EVENTS) e[n] = [0, 0];
    for (const r of er.data as any[]) if (e[r.event_name]) e[r.event_name][r.source === "server" ? 1 : 0] += Number(r.n || 0);
    roll.e = e;
  }
  return roll;
}

/** Today so far, recomputed at most once a minute. */
export const cachedToday = unstable_cache(async (day: string) => computeRoll(dayStartMs(day), Date.now() + 60000), ["an-today-v1"], { revalidate: 60, tags: ["an-today"] });

/** Fill missing finished days (and retry days whose events failed), within a time budget.
 *  Called by /api/cron/analytics; the pages call it with a small budget only while the
 *  store is still mostly empty (right after the first deploy). */
export async function fillRollups(budgetMs = 40000, fromMs = historyStartMs()): Promise<{ filled: number; missing: number }> {
  const t0 = Date.now();
  const store = await readRollStore();
  const yesterday = dhakaDay(dayStartMs(todayDhaka()) - DAY_MS);
  const todo: string[] = [];
  for (let t = fromMs; dhakaDay(t) <= yesterday; t += DAY_MS) {
    const d = dhakaDay(t); const r = store.days[d];
    if (!r || r.e == null) todo.push(d);
  }
  todo.reverse(); // newest first — those are the days people look at
  let filled = 0;
  for (let i = 0; i < todo.length && Date.now() - t0 < budgetMs; i += 4) {
    const batch = todo.slice(i, i + 4);
    const res = await Promise.all(batch.map((d) => computeRoll(dayStartMs(d), dayStartMs(d) + DAY_MS).catch(() => null)));
    batch.forEach((d, k) => { const r = res[k]; if (r && (r.e || !store.days[d])) { store.days[d] = r; filled += 1; } });
  }
  if (filled) {
    await sb().from("settings").upsert({ key: ROLL_KEY, value: store, updated_at: new Date().toISOString() });
    try { revalidateTag("an-rollups"); } catch { /* outside a request */ }
  }
  return { filled, missing: Math.max(0, todo.length - filled) };
}

/** Rollups + today, filling a few days first if the store is still nearly empty. */
export async function getRollups(): Promise<{ days: Record<string, DayRoll>; today: DayRoll | null; todayKey: string }> {
  const todayKey = todayDhaka();
  let [store, today] = await Promise.all([cachedRollups(), cachedToday(todayKey).catch(() => null)]);
  if (Object.keys(store.days).length < 7) {
    // First run after deploy: build the last weeks now (≈ a few seconds, once).
    await fillRollups(7000, dayStartMs(todayKey) - 45 * DAY_MS).catch(() => null);
    store = await readRollStore();
  }
  return { days: store.days, today, todayKey };
}

// ───────────────────────────── Range helpers ─────────────────────────────

export type VisitAgg = { unique: number; sessions: number; byDay: Record<string, number>; byHour: number[] };

/** Visitors in [fromMs, toMs) from the rollups. Unique = sum of daily uniques; a part of a day
 *  is scaled by its share of that day's sessions. */
export function visitsIn(r: { days: Record<string, DayRoll>; today: DayRoll | null; todayKey: string }, fromMs: number, toMs: number): VisitAgg {
  const out: VisitAgg = { unique: 0, sessions: 0, byDay: {}, byHour: new Array(24).fill(0) };
  if (toMs <= fromMs) return out;
  const first = dhakaDay(fromMs), last = dhakaDay(toMs - 1);
  for (let t = dayStartMs(first); dhakaDay(t) <= last; t += DAY_MS) {
    const d = dhakaDay(t);
    const roll = d === r.todayKey ? r.today : r.days[d];
    if (!roll) continue;
    const h0 = d === first ? dhakaHour(fromMs) : 0;
    const h1 = d === last ? dhakaHour(toMs - 1) + 1 : 24;
    let sess = 0;
    for (let h = h0; h < h1; h++) { sess += roll.h[h] || 0; out.byHour[h] += roll.h[h] || 0; }
    const whole = h0 === 0 && h1 === 24;
    const uniq = whole ? roll.u : roll.s ? Math.round((roll.u * sess) / roll.s) : 0;
    out.unique += uniq; out.sessions += whole ? roll.s : sess; out.byDay[d] = (out.byDay[d] || 0) + uniq;
  }
  return out;
}

/** Event counts in [fromMs, toMs) from the rollups (part days scaled by sessions share).
 *  A name maps to null when any day in the window has no event data. */
export function eventsIn(r: { days: Record<string, DayRoll>; today: DayRoll | null; todayKey: string }, names: string[], fromMs: number, toMs: number, source: "browser" | "server" = "browser"): Record<string, number | null> {
  const k = source === "server" ? 1 : 0;
  const sums: Record<string, number> = {}; names.forEach((n) => (sums[n] = 0));
  let complete = true;
  if (toMs > fromMs) {
    const first = dhakaDay(fromMs), last = dhakaDay(toMs - 1);
    for (let t = dayStartMs(first); dhakaDay(t) <= last; t += DAY_MS) {
      const d = dhakaDay(t);
      const roll = d === r.todayKey ? r.today : r.days[d];
      if (!roll || !roll.e) { complete = false; continue; }
      const h0 = d === first ? dhakaHour(fromMs) : 0;
      const h1 = d === last ? dhakaHour(toMs - 1) + 1 : 24;
      let frac = 1;
      if (!(h0 === 0 && h1 === 24) && d !== r.todayKey) { let s = 0; for (let h = h0; h < h1; h++) s += roll.h[h] || 0; frac = roll.s ? s / roll.s : 0; }
      for (const n of names) sums[n] += Math.round((roll.e[n]?.[k] ?? 0) * frac);
    }
  }
  const out: Record<string, number | null> = {};
  names.forEach((n) => (out[n] = complete ? sums[n] : null));
  return out;
}

/** Purchase (browser) events per day — for the daily score. */
export function purchasesByDay(r: { days: Record<string, DayRoll>; today: DayRoll | null; todayKey: string }): Record<string, number> | null {
  const out: Record<string, number> = {};
  let any = false;
  for (const [d, roll] of Object.entries(r.days)) if (roll.e) { out[d] = roll.e.Purchase?.[0] ?? 0; any = true; }
  if (r.today?.e) { out[r.todayKey] = r.today.e.Purchase?.[0] ?? 0; any = true; }
  return any ? out : null;
}

/** Unique visitors per day (rollups + today). */
export function visitorsByDay(r: { days: Record<string, DayRoll>; today: DayRoll | null; todayKey: string }): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [d, roll] of Object.entries(r.days)) out[d] = roll.u;
  if (r.today) out[r.todayKey] = r.today.u;
  return out;
}

/** The daily score for the last 14 days, from cached orders + rollups (no extra queries). */
export async function scoresNow(): Promise<DayScore[]> {
  const fromMs = dayStartMs(todayDhaka()) - 28 * DAY_MS;
  const [{ rows }, r] = await Promise.all([ordersSince(fromMs), getRollups()]);
  const orders = rows.map((o) => ({ created_at: iso(o.t), status: o.st, is_manual: o.man }));
  return dailyScores(orders, visitorsByDay(r), purchasesByDay(r), 14);
}
