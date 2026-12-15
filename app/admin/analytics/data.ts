// app/admin/analytics/data.ts — data loaders for the Analytics page.
// Each section of the page streams in on its own (Suspense); these loaders are wrapped in
// React `cache`, so sections that need the same rows share one fetch per request.
import { cache } from "react";
import { getServerSupabase } from "@/lib/supabase/server";
import { normalizeSource, SOURCE_LABEL } from "@/components/admin/SourceIcon";
import { DAY_MS, dhakaDay, todayDhaka, dayStartMs, fetchOrders, fetchAllRows, visitStats } from "@/lib/analytics";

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
  const histStartMs = Math.min(prevStartMs, dayStartMs(`${today.slice(0, 7)}-01`) - 365 * DAY_MS);
  return {
    custom, rangeDays, from: sp?.from, to: sp?.to, startMs, endMs, prevStartMs, histStartMs, todayStartMs,
    days: Math.max(1, Math.round((endMs - startMs) / DAY_MS)), startDay: dhakaDay(startMs), endDay: dhakaDay(endMs - 1),
  };
}

export type O = {
  id: string; t: number; day: string; status: string; total: number; phone: string; district: string;
  source: string; manual: boolean; statusAt: number | null; reason: string | null;
};

const iso = (ms: number) => new Date(ms).toISOString();

/** Every live order since histStartMs, oldest first. */
export const loadOrders = cache(async (histStartMs: number): Promise<{ orders: O[]; hasReason: boolean }> => {
  const supabase = getServerSupabase();
  const crProbe = await supabase.from("orders").select("cancel_reason").limit(1);
  const hasReason = !crProbe.error;
  const raw = await fetchOrders(
    "id, created_at, status, total, customer_phone, district, city, source, is_manual, courier_status_at" + (hasReason ? ", cancel_reason" : ""),
    iso(histStartMs), iso(Date.now() + 60000),
  );
  const orders: O[] = (raw as any[]).map((o) => {
    const t = Date.parse(o.created_at);
    return {
      id: o.id, t, day: dhakaDay(t), status: o.status, total: Number(o.total || 0),
      phone: String(o.customer_phone || "").replace(/\D/g, "").slice(-10),
      district: (String(o.district || o.city || "Unknown").trim() || "Unknown").replace(/\s+(district|zila|জেলা)$/i, ""),
      source: SOURCE_LABEL[normalizeSource(o.source)], manual: !!o.is_manual,
      statusAt: o.courier_status_at ? Date.parse(o.courier_status_at) : null, reason: o.cancel_reason ?? null,
    };
  });
  return { orders, hasReason };
});

/** Unique visitors: [0] selected range, [1] previous period, [2] last 8 days (health). */
export const loadVisits = cache(async (startMs: number, endMs: number, prevStartMs: number, todayStartMs: number) =>
  visitStats([
    { from: iso(startMs), to: iso(endMs) },
    { from: iso(prevStartMs), to: iso(startMs) },
    { from: iso(todayStartMs - 7 * DAY_MS), to: iso(Date.now() + 60000) },
  ]),
);

/** Order lines (product name, qty, price) for orders created in a window. */
export const loadItems = cache(async (fromMs: number, toMs: number) => {
  const supabase = getServerSupabase();
  return fetchAllRows<{ order_id: string; product_name: string; quantity: number; unit_price: number }>((head) => {
    const q: any = supabase.from("order_items").select("order_id, product_name, quantity, unit_price, orders!inner(created_at, deleted_at)", head ? { count: "exact", head: true } : undefined)
      .gte("orders.created_at", iso(fromMs)).lt("orders.created_at", iso(toMs)).is("orders.deleted_at", null);
    return head ? q : q.order("order_id", { ascending: true });
  });
});

/** Visit sessions per calendar month (one fast count per month). */
export const loadMonthVisits = cache(async (months: string[]): Promise<Record<string, number | null>> => {
  const supabase = getServerSupabase();
  const res = await Promise.all(months.map((mk) => {
    const y = Number(mk.slice(0, 4)), m = Number(mk.slice(5, 7));
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    return supabase.from("page_visits").select("id", { count: "exact", head: true })
      .gte("created_at", iso(dayStartMs(`${mk}-01`))).lt("created_at", iso(dayStartMs(`${next}-01`)))
      .abortSignal(AbortSignal.timeout(5000)).then((r) => r, () => ({ error: true, count: null }) as any);
  }));
  const out: Record<string, number | null> = {};
  months.forEach((mk, i) => { out[mk] = res[i].error ? null : res[i].count ?? 0; });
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
