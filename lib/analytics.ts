// lib/analytics.ts — shared analytics helpers for the admin Dashboard and Analytics page.
//
// • fetchAllRows — Supabase returns at most 1000 rows per request; this pages through
//   everything (count first, then pages in parallel). The old dashboard read orders in
//   one request, so 30-day / custom ranges silently lost orders past the first 1000.
// • visitStats — unique visitors per Dhaka day / per hour. Uses the SQL function
//   dc_visit_stats (supabase-migration-analytics.sql) when it exists — one tiny query —
//   and falls back to paging raw page_visits rows when it doesn't.
// • dailyScores — the 0–100 daily score (orders, conversion, order quality, tracking, traffic).

import { unstable_cache } from "next/cache";
import { getServerSupabase } from "@/lib/supabase/server";

export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
export const DAY_MS = 86400000;
export const dhakaDay = (iso: string | number) => new Date(new Date(iso).getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
export const dhakaHour = (iso: string | number) => new Date(new Date(iso).getTime() + DHAKA_OFFSET_MS).getUTCHours();
export const todayDhaka = () => dhakaDay(Date.now());
/** Start of a Dhaka calendar day (YYYY-MM-DD) in epoch ms. */
export const dayStartMs = (day: string) => new Date(`${day}T00:00:00+06:00`).getTime();
/** Weekday of a Dhaka calendar date: 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (day: string) => new Date(day + "T12:00:00Z").getUTCDay();

export const LIVE = new Set(["confirmed", "processing", "shipped", "delivered"]);
export const isLive = (s: string) => LIVE.has(s);

const PAGE = 1000;

/** Read every row of a query, 1000 at a time. `make(true)` must return the query with
 *  `{ count: "exact", head: true }`; `make(false)` the same query with a stable order. */
export async function fetchAllRows<T = any>(make: (head: boolean) => any, max = 150000): Promise<T[]> {
  const head = await make(true);
  if (head.error) {
    // No count available — fall back to sequential paging.
    const out: T[] = [];
    for (let p = 0; p * PAGE < max; p++) {
      const { data, error } = await make(false).range(p * PAGE, p * PAGE + PAGE - 1);
      if (error || !data?.length) break;
      out.push(...data);
      if (data.length < PAGE) break;
    }
    return out;
  }
  const n = Math.min(head.count ?? 0, max);
  const pages = Math.ceil(n / PAGE);
  const out: T[] = [];
  for (let i = 0; i < pages; i += 10) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(10, pages - i) }, (_, k) => make(false).range((i + k) * PAGE, (i + k) * PAGE + PAGE - 1)),
    );
    for (const r of batch) if (r.data) out.push(...(r.data as T[]));
  }
  return out;
}

/** Live (not trashed) orders created in [fromIso, toIso). */
export async function fetchOrders(sel: string, fromIso: string, toIso: string, client?: ReturnType<typeof getServerSupabase>): Promise<any[]> {
  const supabase = client ?? getServerSupabase();
  const probe = await supabase.from("orders").select("deleted_at").limit(1);
  const hasTrash = !(probe.error && (probe.error as any).code === "42703");
  return fetchAllRows((head) => {
    let q: any = supabase.from("orders").select(sel, head ? { count: "exact", head: true } : undefined).gte("created_at", fromIso).lt("created_at", toIso);
    if (hasTrash) q = q.is("deleted_at", null);
    return head ? q : q.order("created_at", { ascending: true }).order("id", { ascending: true });
  });
}

export type VisitWindow = { from: string; to: string };
export type VisitStats = { unique: number; sessions: number; byDay: Record<string, number>; byHour: number[] };

/** Visitor stats for each window. One RPC per window when dc_visit_stats exists;
 *  otherwise one paged read covering all windows, split in memory. */
export async function visitStats(windows: VisitWindow[], client?: ReturnType<typeof getServerSupabase>): Promise<VisitStats[]> {
  const supabase = client ?? getServerSupabase();
  const empty = (): VisitStats => ({ unique: 0, sessions: 0, byDay: {}, byHour: new Array(24).fill(0) });

  const viaRpc = await Promise.all(windows.map((w) => supabase.rpc("dc_visit_stats", { p_from: w.from, p_to: w.to })));
  if (viaRpc.every((r) => !r.error && Array.isArray(r.data))) {
    return viaRpc.map((r) => {
      const s = empty();
      for (const row of r.data as any[]) {
        const v = Number(row.visitors || 0);
        if (row.day == null && row.hour == null) { s.unique = v; s.sessions = Number(row.sessions || 0); }
        else if (row.day != null) s.byDay[String(row.day)] = v;
        else s.byHour[Number(row.hour)] = Number(row.sessions || 0);
      }
      return s;
    });
  }

  // Fallback: page through the raw rows once.
  const from = windows.reduce((m, w) => (w.from < m ? w.from : m), windows[0].from);
  const to = windows.reduce((m, w) => (w.to > m ? w.to : m), windows[0].to);
  const rows = await fetchAllRows<{ visitor_id: string | null; created_at: string }>((head) => {
    const q: any = supabase.from("page_visits").select("visitor_id, created_at", head ? { count: "exact", head: true } : undefined).gte("created_at", from).lt("created_at", to);
    // Newest first, so if the cap is hit it's the oldest rows that are left out.
    return head ? q : q.order("created_at", { ascending: false });
  }, 60000);
  return windows.map((w) => {
    const s = empty();
    const all = new Set<string>();
    const days = new Map<string, Set<string>>();
    for (const r of rows) {
      if (r.created_at < w.from || r.created_at >= w.to) continue;
      const id = r.visitor_id || r.created_at;
      all.add(id);
      s.sessions += 1;
      const d = dhakaDay(r.created_at);
      if (!days.has(d)) days.set(d, new Set());
      days.get(d)!.add(id);
      s.byHour[dhakaHour(r.created_at)] += 1;
    }
    s.unique = all.size;
    days.forEach((set, d) => { s.byDay[d] = set.size; });
    return s;
  });
}

// ───────────────────────────── Pixel events ─────────────────────────────
// events_log is big (~6k rows a day). Counting it with filters over weeks used to take 8–17 s
// and even hit Postgres' statement timeout. With supabase-migration-analytics.sql (a
// composite index + dc_event_counts) it is one fast grouped query. Without it we fall back
// to per-event counts that are cut off after a few seconds, so a page never hangs on them.

type EvRow = { day: string | null; event_name: string; source: string; n: number };

async function eventRpc(fromIso: string, toIso: string, byDay: boolean): Promise<EvRow[] | null> {
  const supabase = getServerSupabase();
  const { data, error } = await supabase.rpc("dc_event_counts", { p_from: fromIso, p_to: toIso, p_by_day: byDay }).abortSignal(AbortSignal.timeout(8000));
  if (error || !Array.isArray(data)) return null;
  return (data as any[]).map((r) => ({ day: r.day ?? null, event_name: r.event_name, source: r.source, n: Number(r.n || 0) }));
}

/** Event counts in a window. `null` for a count that could not be read in time. */
export async function eventCounts(names: string[], fromIso: string, toIso: string, source: "browser" | "server" = "browser"): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  const rows = await eventRpc(fromIso, toIso, false);
  if (rows) {
    for (const n of names) out[n] = rows.filter((r) => r.event_name === n && r.source === source).reduce((s, r) => s + r.n, 0);
    return out;
  }
  const supabase = getServerSupabase();
  const res = await Promise.all(
    names.map((n) =>
      supabase.from("events_log").select("id", { count: "exact", head: true }).eq("event_name", n).eq("source", source)
        .gte("created_at", fromIso).lt("created_at", toIso).abortSignal(AbortSignal.timeout(3500))
        .then((r) => r, () => ({ error: true, count: null }) as any),
    ),
  );
  names.forEach((n, i) => { out[n] = res[i].error ? null : res[i].count ?? 0; });
  return out;
}

/** One event per Dhaka day (e.g. browser Purchase). null when it could not be read in time. */
export async function eventsByDay(name: string, source: "browser" | "server", fromIso: string, toIso: string): Promise<Record<string, number> | null> {
  const rows = await eventRpc(fromIso, toIso, true);
  const out: Record<string, number> = {};
  if (rows) {
    for (const r of rows) if (r.event_name === name && r.source === source && r.day) out[r.day] = (out[r.day] || 0) + r.n;
    return out;
  }
  const supabase = getServerSupabase();
  try {
    const { data, error } = await supabase.from("events_log").select("created_at").eq("event_name", name).eq("source", source)
      .gte("created_at", fromIso).lt("created_at", toIso).order("created_at", { ascending: true }).limit(5000)
      .abortSignal(AbortSignal.timeout(4000));
    if (error || !data) return null;
    for (const e of data as any[]) { const d = dhakaDay(e.created_at); out[d] = (out[d] || 0) + 1; }
    return out;
  } catch {
    return null;
  }
}

// ───────────────────────────── Daily score ─────────────────────────────

export type ScorePart = { key: string; label: string; got: number; max: number; note: string };
export type DayScore = { day: string; score: number; parts: ScorePart[]; orders: number; visitors: number; partial: boolean;
  /** today, but too early to judge (fewer than ~3 orders expected by now) */ early?: boolean };

export function grade(score: number): { label: string; color: string; soft: string } {
  if (score >= 85) return { label: "দারুণ", color: "#15803d", soft: "#e7f6ec" };
  if (score >= 70) return { label: "ভালো", color: "#2f80b4", soft: "#e6f4fb" };
  if (score >= 50) return { label: "মোটামুটি", color: "#b45309", soft: "#fef3e6" };
  return { label: "দুর্বল", color: "#dc2626", soft: "#fdeaea" };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Score each of the last `days` Dhaka days (today included, scored against the same
 * time-of-day share so a half-finished day isn't punished).
 * orders: rows with created_at, status, is_manual — covering at least days+14 days.
 * visitsByDay: unique visitors per Dhaka day. purchasesByDay: browser Purchase events per day.
 */
export function dailyScores(orders: any[], visitsByDay: Record<string, number>, purchasesByDay: Record<string, number> | null, days = 14): DayScore[] {
  const today = todayDhaka();
  const nowMs = Date.now();
  type Agg = { orders: number; cancelled: number; site: number; hourly: number[] };
  const by = new Map<string, Agg>();
  for (const o of orders) {
    const d = dhakaDay(o.created_at);
    const a = by.get(d) || { orders: 0, cancelled: 0, site: 0, hourly: new Array(24).fill(0) };
    a.orders += 1;
    if (o.status === "cancelled") a.cancelled += 1;
    if (!o.is_manual) a.site += 1;
    a.hourly[dhakaHour(o.created_at)] += 1;
    by.set(d, a);
  }
  const dayList: string[] = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(dhakaDay(dayStartMs(today) - i * DAY_MS + 3600000));

  // Share of a day's orders that normally arrive before the current hour/minute (for today).
  const nowHour = dhakaHour(nowMs);
  const minuteFrac = new Date(nowMs + DHAKA_OFFSET_MS).getUTCMinutes() / 60;
  let before = 0, all = 0;
  for (let i = 1; i <= 14; i++) {
    const a = by.get(dhakaDay(dayStartMs(today) - i * DAY_MS + 3600000));
    if (!a) continue;
    for (let h = 0; h < 24; h++) { all += a.hourly[h]; if (h < nowHour) before += a.hourly[h]; else if (h === nowHour) before += a.hourly[h] * minuteFrac; }
  }
  const todayShare = all > 0 ? Math.max(0.05, before / all) : Math.max(0.05, (nowMs - dayStartMs(today)) / DAY_MS);

  return dayList.map((day) => {
    // Baseline = the 14 days before this day.
    let bo = 0, bv = 0, bn = 0;
    for (let i = 1; i <= 14; i++) {
      const k = dhakaDay(dayStartMs(day) - i * DAY_MS + 3600000);
      const a = by.get(k);
      if (!a && !visitsByDay[k]) continue;
      bo += a?.orders ?? 0; bv += visitsByDay[k] ?? 0; bn += 1;
    }
    const avgOrders = bn ? bo / bn : 0;
    const avgVisits = bn ? bv / bn : 0;
    const avgConv = bv ? bo / bv : 0;

    const partial = day === today;
    const share = partial ? todayShare : 1;
    const a = by.get(day) || { orders: 0, cancelled: 0, site: 0, hourly: [] };
    const visits = visitsByDay[day] ?? 0;
    const conv = visits ? a.orders / visits : 0;
    const cancelRate = a.orders ? a.cancelled / a.orders : 0;
    const purchases = purchasesByDay ? purchasesByDay[day] ?? 0 : 0;
    const trackRatio = !purchasesByDay ? null : a.site ? purchases / a.site : 1;

    const parts: ScorePart[] = [
      { key: "orders", label: "অর্ডার", max: 30, got: avgOrders ? 30 * clamp01(a.orders / (avgOrders * share)) : a.orders ? 30 : 0, note: `${a.orders} টা (গড় ${Math.round(avgOrders * share)})` },
      { key: "conv", label: "কনভার্শন", max: 25, got: avgConv ? 25 * clamp01(conv / avgConv) : conv ? 25 : 0, note: `${(conv * 100).toFixed(1)}% (গড় ${(avgConv * 100).toFixed(1)}%)` },
      { key: "quality", label: "ক্যানসেল কম", max: 20, got: 20 * clamp01((0.4 - cancelRate) / 0.3), note: `${Math.round(cancelRate * 100)}% ক্যানসেল` },
      { key: "track", label: "পিক্সেল ট্র্যাকিং", max: 15, got: trackRatio == null ? -1 : 15 * clamp01(trackRatio / 0.9), note: trackRatio == null ? "ডাটা পাওয়া যায়নি" : a.site ? `${purchases}/${a.site} Purchase` : "সাইট অর্ডার নেই" },
      { key: "traffic", label: "ভিজিটর", max: 10, got: avgVisits ? 10 * clamp01(visits / (avgVisits * share)) : visits ? 10 : 0, note: `${visits} (গড় ${Math.round(avgVisits * share)})` },
    ];
    // Tracking unknown (events table too slow to read): score it like the other parts on average.
    const tr = parts.find((p) => p.key === "track")!;
    if (tr.got < 0) { const rest = parts.filter((p) => p !== tr); tr.got = 15 * (rest.reduce((x, p) => x + p.got, 0) / rest.reduce((x, p) => x + p.max, 0)); }
    for (const p of parts) p.got = Math.round(p.got * 10) / 10;
    const score = Math.round(parts.reduce((s, p) => s + p.got, 0));
    return { day, score, parts, orders: a.orders, visitors: visits, partial, early: partial && avgOrders * share < 3 };
  });
}

/** Everything the score needs, for the last `days` days (+14 baseline days). */
export async function scoreSnapshot(days = 14): Promise<DayScore[]> {
  const today = todayDhaka();
  const fromMs = dayStartMs(today) - (days + 14) * DAY_MS;
  const fromIso = new Date(fromMs).toISOString();
  const toIso = new Date(Date.now() + 60000).toISOString();
  const [orders, [visits], pByDay] = await Promise.all([
    fetchOrders("id, created_at, status, is_manual", fromIso, toIso),
    visitStats([{ from: fromIso, to: toIso }]),
    eventsByDay("Purchase", "browser", fromIso, toIso),
  ]);
  return dailyScores(orders, visits.byDay, pByDay, days);
}

/** scoreSnapshot cached for 5 minutes (shared by the Dashboard and the Analytics page). */
export const cachedScores = unstable_cache(() => scoreSnapshot(14), ["dc-daily-score-v2"], { revalidate: 300 });
