// app/admin/analytics/data.ts — data loaders for the Analytics page.
// Each section of the page streams in on its own (Suspense); these loaders are wrapped in
// React `cache`, so sections that need the same rows share one fetch per request.
import { cache } from "react";
import { normalizeSource, SOURCE_LABEL } from "@/components/admin/SourceIcon";
import { DAY_MS, dhakaDay, todayDhaka, dayStartMs } from "@/lib/analytics";
import { ordersSince, cachedItems, historyStartMs, getRollups, visitsIn, eventsIn } from "@/lib/analytics-store";

export const isoRe = /^\d{4}-\d{2}-\d{2}$/;

export type Range = {
  custom: boolean; rangeDays: number; from?: string; to?: string;
  startMs: number; endMs: number; prevStartMs: number; histStartMs: number; todayStartMs: number;
  days: number; startDay: string; endDay: string;
};

export function resolveRange(sp?: { range?: string; from?: string; to?: string }): Range {
  const now = Date.now();
  const today = todayDhaka();
  const custom = !!(sp?.from && sp?.to && isoRe.test(sp.from) && isoRe.test(sp.to));
  const rangeDays = custom ? 30 : [1, 7, 30, 90].includes(Number(sp?.range)) ? Number(sp?.range) : 30;
  let startMs: number, endMs: number;
  if (custom) {
    const [a, b] = sp!.from! <= sp!.to! ? [sp!.from!, sp!.to!] : [sp!.to!, sp!.from!];
    startMs = dayStartMs(a); endMs = Math.min(now, dayStartMs(b) + DAY_MS);
  } else {
    endMs = now; startMs = dayStartMs(today) - (rangeDays - 1) * DAY_MS;
  }
  const span = Math.max(DAY_MS, endMs - startMs);
  const prevStartMs = startMs - span;
  const todayStartMs = dayStartMs(today);
  // Orders are read once for ~13 months (weekday table, monthly table, repeat customers).
  const histStartMs = Math.min(prevStartMs, historyStartMs());
  return {
    custom, rangeDays, from: sp?.from, to: sp?.to, startMs, endMs, prevStartMs, histStartMs, todayStartMs,
    days: Math.max(1, Math.round((endMs - startMs) / DAY_MS)), startDay: dhakaDay(startMs), endDay: dhakaDay(endMs - 1),
  };
}

export type O = {
  id: string; t: number; day: string; status: string; total: number; phone: string; district: string;
  source: string; manual: boolean; statusAt: number | null; reason: string | null; courier: string | null;
};

/** Every live order since histStartMs, oldest first (from the shared cache). */
export const loadOrders = cache(async (histStartMs: number): Promise<{ orders: O[]; hasReason: boolean }> => {
  const { rows, hasReason } = await ordersSince(histStartMs);
  const orders: O[] = rows.map((o) => ({
    id: o.id, t: o.t, day: dhakaDay(o.t), status: o.st, total: o.tot, phone: o.ph, district: o.dist,
    source: SOURCE_LABEL[normalizeSource(o.src)], manual: o.man, statusAt: o.sa, reason: o.rs, courier: o.cr ?? null,
  }));
  return { orders, hasReason };
});

/** Rollups (visitors + pixel events per day) and today — read once per request. */
export const loadRollups = cache(() => getRollups());

/** Unique visitors: [0] selected range, [1] previous period, [2] last 8 days (health). */
export const loadVisits = cache(async (startMs: number, endMs: number, prevStartMs: number, todayStartMs: number) => {
  const r = await loadRollups();
  return [visitsIn(r, startMs, endMs), visitsIn(r, prevStartMs, startMs), visitsIn(r, todayStartMs - 7 * DAY_MS, Date.now() + 60000)];
});

/** Pixel event counts for a window (null = not available for every day in it). */
export async function loadEvents(names: string[], fromMs: number, toMs: number, source: "browser" | "server" = "browser") {
  return eventsIn(await loadRollups(), names, fromMs, toMs, source);
}

/** Order lines (product name, qty, price) for orders created in a window. */
export const loadItems = cache(async (fromMs: number, toMs: number) => {
  const [blob, { orders }] = await Promise.all([cachedItems(historyStartMs()), loadOrders(historyStartMs())]);
  const ids = new Set(orders.filter((o) => o.t >= fromMs && o.t < toMs).map((o) => o.id));
  return blob.rows.filter((r) => ids.has(r[0])).map((r) => ({ order_id: r[0], product_name: blob.names[r[1]], quantity: r[2], unit_price: r[3] }));
});

/** Visit sessions per calendar month (from the daily rollups). */
export const loadMonthVisits = cache(async (months: string[]): Promise<Record<string, number | null>> => {
  const r = await loadRollups();
  const out: Record<string, number | null> = {};
  for (const mk of months) out[mk] = 0;
  for (const [d, roll] of Object.entries(r.days)) if (out[d.slice(0, 7)] != null) out[d.slice(0, 7)]! += roll.s;
  if (r.today && out[r.todayKey.slice(0, 7)] != null) out[r.todayKey.slice(0, 7)]! += r.today.s;
  for (const mk of months) if (!out[mk]) out[mk] = null;
  return out;
});

/** The last N calendar months (YYYY-MM), oldest first, ending with this month. */
export function lastMonths(n: number): string[] {
  const today = todayDhaka();
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const mm = m - i, yy = y + Math.floor((mm - 1) / 12), m2 = (((mm - 1) % 12) + 12) % 12 + 1;
    out.push(`${yy}-${String(m2).padStart(2, "0")}`);
  }
  return out;
}
