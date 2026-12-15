// app/admin/analytics/page.tsx — owner-only deep analytics:
// daily score, website health, conversion funnel, best weekday per month, best hours,
// return-rate breakdowns, product/source/district performance and operations alerts.
import { getServerSupabase } from "@/lib/supabase/server";
import { taka } from "@/lib/format";
import { RangeTabs } from "@/components/admin/RangeTabs";
import { normalizeSource, SOURCE_LABEL } from "@/components/admin/SourceIcon";
import {
  DAY_MS, dhakaDay, dhakaHour, todayDhaka, dayStartMs, weekdayOf, isLive,
  fetchOrders, fetchAllRows, visitStats, eventCounts, cachedScores, grade, type DayScore,
} from "@/lib/analytics";

export const dynamic = "force-dynamic";
export const metadata = { title: "Analytics" };

const isoRe = /^\d{4}-\d{2}-\d{2}$/;
const WD_BN = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
const WD_MINI = ["র", "সো", "ম", "বু", "বৃ", "শু", "শ"];
const WD_ORDER = [6, 0, 1, 2, 3, 4, 5]; // Bangladesh week: Sat → Fri
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const delta = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
const h12 = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
const ago = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} মিনিট আগে` : m < 1440 ? `${Math.floor(m / 60)} ঘণ্টা ${m % 60} মিনিট আগে` : `${Math.floor(m / 1440)} দিন আগে`; };

type O = { id: string; t: number; day: string; status: string; total: number; phone: string; district: string; source: string; manual: boolean; statusAt: number | null; reason: string | null };

async function getData(rangeDays: number, cFrom?: string, cTo?: string) {
  const supabase = getServerSupabase();
  const now = Date.now();
  const today = todayDhaka();
  let startMs: number, endMs: number;
  const custom = !!(cFrom && cTo && isoRe.test(cFrom) && isoRe.test(cTo));
  if (custom) {
    const [a, b] = cFrom! <= cTo! ? [cFrom!, cTo!] : [cTo!, cFrom!];
    startMs = dayStartMs(a); endMs = Math.min(now, dayStartMs(b) + DAY_MS);
  } else {
    endMs = now; startMs = dayStartMs(today) - (rangeDays - 1) * DAY_MS;
  }
  const span = Math.max(DAY_MS, endMs - startMs);
  const prevStartMs = startMs - span;
  const iso = (ms: number) => new Date(ms).toISOString();
  const histStartMs = Math.min(prevStartMs, dayStartMs(today) - 365 * DAY_MS);
  const todayStartMs = dayStartMs(today);

  const crProbe = await supabase.from("orders").select("cancel_reason").limit(1);
  const hasReason = !crProbe.error;

  const [rawOrders, visits, funnelEv, prevFunnelEv, todayB, todayS, weekB, items, abAll, abWon, scores, lastVisit] = await Promise.all([
    fetchOrders("id, created_at, status, total, customer_phone, district, city, source, is_manual, courier_status_at" + (hasReason ? ", cancel_reason" : ""), iso(histStartMs), iso(now + 60000)),
    visitStats([
      { from: iso(startMs), to: iso(endMs) },
      { from: iso(prevStartMs), to: iso(startMs) },
      { from: iso(todayStartMs - 7 * DAY_MS), to: iso(now + 60000) },
    ]),
    eventCounts(["ViewContent", "AddToCart", "InitiateCheckout", "Purchase"], iso(startMs), iso(endMs)),
    eventCounts(["InitiateCheckout", "Purchase"], iso(prevStartMs), iso(startMs)),
    eventCounts(["PageView", "InitiateCheckout", "Purchase"], iso(todayStartMs), iso(now + 60000)),
    eventCounts(["PageView", "Purchase"], iso(todayStartMs), iso(now + 60000), "server"),
    eventCounts(["InitiateCheckout", "Purchase"], iso(todayStartMs - 7 * DAY_MS), iso(todayStartMs)),
    fetchAllRows((head) => {
      const q: any = supabase.from("order_items").select("order_id, product_name, quantity, unit_price, orders!inner(created_at, status, deleted_at)", head ? { count: "exact", head: true } : undefined)
        .gte("orders.created_at", iso(startMs)).lt("orders.created_at", iso(endMs)).is("orders.deleted_at", null);
      return head ? q : q.order("order_id", { ascending: true });
    }),
    supabase.from("abandoned_carts").select("id", { count: "exact", head: true }).gte("created_at", iso(startMs)).lt("created_at", iso(endMs)),
    supabase.from("abandoned_carts").select("id", { count: "exact", head: true }).gte("created_at", iso(startMs)).lt("created_at", iso(endMs)).not("order_id", "is", null),
    cachedScores().catch(() => [] as DayScore[]),
    supabase.from("page_visits").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const orders: O[] = (rawOrders as any[]).map((o) => {
    const t = Date.parse(o.created_at);
    return {
      id: o.id, t, day: dhakaDay(t), status: o.status, total: Number(o.total || 0),
      phone: String(o.customer_phone || "").replace(/\D/g, "").slice(-10),
      district: String(o.district || o.city || "Unknown").trim() || "Unknown",
      source: SOURCE_LABEL[normalizeSource(o.source)], manual: !!o.is_manual,
      statusAt: o.courier_status_at ? Date.parse(o.courier_status_at) : null, reason: o.cancel_reason ?? null,
    };
  });
  const cur = orders.filter((o) => o.t >= startMs && o.t < endMs);
  const prev = orders.filter((o) => o.t >= prevStartMs && o.t < startMs);
  const [vCur, vPrev, v8] = visits;

  // ── KPIs ──
  const kpi = (list: O[]) => {
    const live = list.filter((o) => isLive(o.status));
    const delivered = list.filter((o) => o.status === "delivered");
    const returned = list.filter((o) => o.status === "returned").length;
    const cancelled = list.filter((o) => o.status === "cancelled").length;
    return {
      orders: list.length, confirmed: live.length, delivered: delivered.length, returned, cancelled,
      shipped: list.filter((o) => o.status === "shipped" || o.status === "processing" || o.status === "confirmed").length,
      pending: list.filter((o) => o.status === "pending").length,
      liveRevenue: live.reduce((s, o) => s + o.total, 0), deliveredRevenue: delivered.reduce((s, o) => s + o.total, 0),
      confirmRate: pct(live.length, list.length), cancelRate: pct(cancelled, list.length),
      returnRate: pct(returned, delivered.length + returned), aov: live.length ? Math.round(live.reduce((s, o) => s + o.total, 0) / live.length) : 0,
    };
  };
  const k = kpi(cur), kp = kpi(prev);
  const conv = pct(k.orders, vCur.unique), convPrev = pct(kp.orders, vPrev.unique);

  // Repeat customers: phone seen on an earlier order (any time in the last year).
  const firstSeen = new Map<string, number>();
  for (const o of orders) if (o.phone.length === 10 && (!firstSeen.has(o.phone) || o.t < firstSeen.get(o.phone)!)) firstSeen.set(o.phone, o.t);
  const curPhones = new Set(cur.filter((o) => o.phone.length === 10).map((o) => o.phone));
  let repeat = 0; curPhones.forEach((p) => { if ((firstSeen.get(p) ?? Infinity) < startMs) repeat += 1; });

  // ── Funnel ──
  const funnel = [
    { label: "ভিজিটর", sub: "Unique visitors", n: vCur.unique },
    { label: "প্রোডাক্ট দেখেছে", sub: "ViewContent", n: funnelEv.ViewContent },
    { label: "প্রোডাক্ট বেছেছে", sub: "AddToCart", n: funnelEv.AddToCart },
    { label: "ফর্ম শুরু", sub: "InitiateCheckout", n: funnelEv.InitiateCheckout },
    { label: "অর্ডার", sub: "Orders placed", n: k.orders },
    { label: "কনফার্ম", sub: "Confirmed+", n: k.confirmed },
    { label: "ডেলিভারড", sub: "Delivered", n: k.delivered },
  ];
  const checkoutRate = pct(funnelEv.Purchase, funnelEv.InitiateCheckout);
  const checkoutRatePrev = pct(prevFunnelEv.Purchase, prevFunnelEv.InitiateCheckout);

  // ── Best weekday per month (last 6 months) ──
  const firstDay = orders.length ? orders[0].day : today;
  const monthKeys: string[] = [];
  { const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)); for (let i = 5; i >= 0; i--) { const mm = m - i, yy = y + Math.floor((mm - 1) / 12), m2 = ((mm - 1) % 12 + 12) % 12 + 1; monthKeys.push(`${yy}-${String(m2).padStart(2, "0")}`); } }
  const ordersByDay = new Map<string, { n: number; live: number; rev: number }>();
  for (const o of orders) { const c = ordersByDay.get(o.day) || { n: 0, live: 0, rev: 0 }; c.n += 1; if (isLive(o.status)) { c.live += 1; c.rev += o.total; } ordersByDay.set(o.day, c); }
  const heat = monthKeys.map((mk) => {
    const cells = Array.from({ length: 7 }, () => ({ days: 0, n: 0, live: 0 }));
    for (let t = dayStartMs(`${mk}-01`) + 3600000; ; t += DAY_MS) {
      const d = dhakaDay(t);
      if (d.slice(0, 7) !== mk || d > today) break;
      if (d < firstDay) continue;
      const c = ordersByDay.get(d); const w = weekdayOf(d);
      cells[w].days += 1; cells[w].n += c?.n ?? 0; cells[w].live += c?.live ?? 0;
    }
    const avg = cells.map((c) => (c.days ? c.n / c.days : null));
    const best = avg.reduce<number>((bi, v, i) => (v != null && (avg[bi] == null || v > (avg[bi] as number)) ? i : bi), 0);
    const worst = avg.reduce<number>((wi, v, i) => (v != null && (avg[wi] == null || v < (avg[wi] as number)) ? i : wi), 0);
    return { mk, label: `${MONTHS[Number(mk.slice(5, 7)) - 1]} ${mk.slice(2, 4)}`, cells, avg, best, worst, has: cells.some((c) => c.days > 0) };
  }).filter((r) => r.has);
  const wdAll = Array.from({ length: 7 }, (_, w) => {
    const days = heat.reduce((s, r) => s + r.cells[w].days, 0), n = heat.reduce((s, r) => s + r.cells[w].n, 0), live = heat.reduce((s, r) => s + r.cells[w].live, 0);
    return { days, avg: days ? n / days : 0, confirm: n ? Math.round((live / n) * 100) : 0 };
  });
  const heatMax = Math.max(1, ...heat.flatMap((r) => r.avg.map((v) => v ?? 0)));
  const bestWd = wdAll.reduce((bi, v, i) => (v.avg > wdAll[bi].avg ? i : bi), 0);
  const worstWd = wdAll.reduce((wi, v, i) => (v.days && v.avg < wdAll[wi].avg ? i : wi), 0);

  // ── Hours (orders in range, visitors in range) ──
  const hourOrders = new Array(24).fill(0);
  for (const o of cur) hourOrders[dhakaHour(o.t)] += 1;
  const hourVisits = vCur.byHour;
  const topHours = hourOrders.map((n, h) => ({ h, n })).sort((a, b) => b.n - a.n).slice(0, 3).filter((x) => x.n > 0);

  // ── Breakdown tables ──
  type Row = { name: string; orders: number; live: number; delivered: number; returned: number; cancelled: number; revenue: number; units?: number };
  const group = (list: O[], key: (o: O) => string) => {
    const m = new Map<string, Row>();
    for (const o of list) {
      const n = key(o); const r = m.get(n) || { name: n, orders: 0, live: 0, delivered: 0, returned: 0, cancelled: 0, revenue: 0 };
      r.orders += 1; if (isLive(o.status)) { r.live += 1; r.revenue += o.total; }
      if (o.status === "delivered") r.delivered += 1; if (o.status === "returned") r.returned += 1; if (o.status === "cancelled") r.cancelled += 1;
      m.set(n, r);
    }
    return Array.from(m.values()).sort((a, b) => b.orders - a.orders);
  };
  const bySource = group(cur, (o) => o.source);
  const byDistrict = group(cur, (o) => o.district.replace(/\s+(district|zila|জেলা)$/i, "")).slice(0, 12);
  const statusById = new Map(cur.map((o) => [o.id, o.status]));
  const prodMap = new Map<string, Row & { units: number }>();
  const seen = new Set<string>();
  for (const it of items as any[]) {
    const st = statusById.get(it.order_id) ?? it.orders?.status; if (!st) continue;
    const name = String(it.product_name || "—"); const key = name + "|" + it.order_id;
    const r = prodMap.get(name) || { name, orders: 0, live: 0, delivered: 0, returned: 0, cancelled: 0, revenue: 0, units: 0 };
    r.units += Number(it.quantity || 0);
    if (isLive(st)) r.revenue += Number(it.unit_price || 0) * Number(it.quantity || 0);
    if (!seen.has(key)) { seen.add(key); r.orders += 1; if (isLive(st)) r.live += 1; if (st === "delivered") r.delivered += 1; if (st === "returned") r.returned += 1; if (st === "cancelled") r.cancelled += 1; }
    prodMap.set(name, r);
  }
  const byProduct = Array.from(prodMap.values()).sort((a, b) => b.orders - a.orders).slice(0, 15);

  // Return rate by order month (settled parcels only), last 6 months.
  const byMonth = monthKeys.map((mk) => {
    const list = orders.filter((o) => o.day.startsWith(mk));
    const d = list.filter((o) => o.status === "delivered").length, r = list.filter((o) => o.status === "returned").length;
    const open = list.filter((o) => ["confirmed", "processing", "shipped"].includes(o.status)).length;
    return { mk, label: `${MONTHS[Number(mk.slice(5, 7)) - 1]} ${mk.slice(2, 4)}`, orders: list.length, delivered: d, returned: r, open, rate: pct(r, d + r), cancel: pct(list.filter((o) => o.status === "cancelled").length, list.length) };
  }).filter((m) => m.orders > 0);

  // Delivery speed: order → final courier status, delivered orders in range.
  const speeds = cur.filter((o) => o.status === "delivered" && o.statusAt && o.statusAt > o.t).map((o) => (o.statusAt! - o.t) / DAY_MS);
  const avgDeliveryDays = speeds.length ? Math.round((speeds.reduce((s, x) => s + x, 0) / speeds.length) * 10) / 10 : null;

  // Cancel reasons (if the cancel_reason column exists).
  const reasons = new Map<string, number>();
  for (const o of cur) if (o.status === "cancelled") { const r = (o.reason || "কারণ লেখা নেই").replace(/DC-\d+/g, "DC-…").slice(0, 60); reasons.set(r, (reasons.get(r) || 0) + 1); }
  const topReasons = Array.from(reasons.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);

  // ── Website health (always about TODAY / right now) ──
  type H = { level: "ok" | "warn" | "bad" | "info"; title: string; detail: string; href?: string };
  const health: H[] = [];
  const hourNow = dhakaHour(now);
  const daytime = hourNow >= 9 && hourNow < 24;
  const lastOrderT = orders.length ? orders[orders.length - 1].t : null;
  if (lastOrderT) {
    const gap = now - lastOrderT; const mins = gap / 60000;
    health.push({ level: !daytime ? (mins > 720 ? "warn" : "ok") : mins > 360 ? "bad" : mins > 180 ? "warn" : "ok", title: "শেষ অর্ডার", detail: ago(gap) + (mins > 180 && daytime ? " — অর্ডার ফর্ম/চেকআউট চেক করুন" : ""), href: "/admin/orders" });
  }
  const lastVisitT = (lastVisit as any)?.data?.created_at ? Date.parse((lastVisit as any).data.created_at) : null;
  if (lastVisitT) {
    const mins = (now - lastVisitT) / 60000;
    health.push({ level: daytime ? (mins > 90 ? "bad" : mins > 30 ? "warn" : "ok") : "ok", title: "শেষ ভিজিটর", detail: ago(now - lastVisitT) + (mins > 30 && daytime ? " — অ্যাড চলছে কিনা / সাইট খুলছে কিনা দেখুন" : "") });
  }
  // Expected visitors by now = 7-day average × share of a day's visits that come before this hour.
  const v7days = Object.entries(v8.byDay).filter(([d]) => d < today);
  const v7avg = v7days.length ? v7days.reduce((s, [, n]) => s + n, 0) / v7days.length : 0;
  const hourTot = v8.byHour.reduce((s, n) => s + n, 0);
  const shareNow = hourTot ? v8.byHour.slice(0, hourNow).reduce((s, n) => s + n, 0) / hourTot + (v8.byHour[hourNow] / hourTot) * (new Date(now + 6 * 3600000).getUTCMinutes() / 60) : 0.5;
  const vToday = v8.byDay[today] ?? 0;
  const vExpected = Math.round(v7avg * Math.max(0.05, shareNow));
  if (v7avg > 0) {
    const r = vToday / Math.max(1, vExpected);
    health.push({ level: r < 0.25 ? "bad" : r < 0.5 ? "warn" : "ok", title: "আজকের ভিজিটর", detail: `${vToday} জন — এই সময় পর্যন্ত সাধারণত ~${vExpected}` });
  }
  const oToday = orders.filter((o) => o.day === today);
  const ordersLast7 = orders.filter((o) => o.t >= todayStartMs - 7 * DAY_MS && o.t < todayStartMs).length;
  const v7sum = v7days.reduce((s, [, n]) => s + n, 0);
  const conv7 = v7sum ? ordersLast7 / v7sum : 0;
  if (vToday >= 30 && conv7 > 0) {
    const c = oToday.length / vToday; const r = c / conv7;
    health.push({ level: r < 0.35 ? "bad" : r < 0.6 ? "warn" : "ok", title: "আজকের কনভার্শন", detail: `${(c * 100).toFixed(1)}% — গত ৭ দিনে ${(conv7 * 100).toFixed(1)}%` + (r < 0.6 ? " · ল্যান্ডিং/দাম/অফার চেক করুন" : "") });
  }
  if (todayB.InitiateCheckout >= 5 && weekB.InitiateCheckout > 0) {
    const c = todayB.Purchase / todayB.InitiateCheckout, c7 = weekB.Purchase / weekB.InitiateCheckout;
    health.push({ level: c < c7 * 0.4 ? "bad" : c < c7 * 0.7 ? "warn" : "ok", title: "ফর্ম → অর্ডার", detail: `${Math.round(c * 100)}% ফর্ম শেষ করেছে (৭ দিনে ${Math.round(c7 * 100)}%)` });
  }
  const siteToday = oToday.filter((o) => !o.manual).length;
  if (siteToday > 0) {
    const r = todayB.Purchase / siteToday;
    health.push({ level: r < 0.5 ? "bad" : r < 0.8 ? "warn" : "ok", title: "Meta Pixel (Purchase)", detail: `${todayB.Purchase}/${siteToday} অর্ডারে Purchase গেছে`, href: "/admin/tracking" });
  }
  if (todayB.PageView > 20) {
    const r = todayS.PageView / todayB.PageView;
    health.push({ level: r < 0.5 ? "bad" : r < 0.8 ? "warn" : "ok", title: "Server CAPI", detail: `PageView ব্রাউজার ${todayB.PageView} · সার্ভার ${todayS.PageView}`, href: "/admin/tracking" });
  }
  const stalePending = orders.filter((o) => o.status === "pending" && now - o.t > DAY_MS).length;
  health.push({ level: stalePending > 10 ? "bad" : stalePending > 0 ? "warn" : "ok", title: "২৪ ঘণ্টার বেশি পেন্ডিং", detail: stalePending ? `${stalePending}টা অর্ডার কল/কনফার্ম বাকি` : "সব অর্ডার সময়মতো হ্যান্ডেল হয়েছে", href: "/admin/orders?status=pending" });
  const stuck = orders.filter((o) => o.status === "shipped" && now - o.t > 7 * DAY_MS).length;
  health.push({ level: stuck > 15 ? "bad" : stuck > 0 ? "warn" : "ok", title: "৭+ দিন ধরে শিপড", detail: stuck ? `${stuck}টা পার্সেল এখনও ডেলিভারি/রিটার্ন হয়নি — কুরিয়ারে খোঁজ নিন` : "কোনো আটকে থাকা পার্সেল নেই", href: "/admin/orders?status=shipped" });

  const days = Math.max(1, Math.round((endMs - startMs) / DAY_MS));
  return {
    custom, rangeDays, days, startDay: dhakaDay(startMs), endDay: dhakaDay(endMs - 1),
    k, kp, conv, convPrev, visitors: vCur.unique, visitorsPrev: vPrev.unique, repeat, customers: curPhones.size,
    funnel, checkoutRate, checkoutRatePrev, abandoned: abAll.count ?? 0, recovered: abWon.count ?? 0,
    heat, wdAll, heatMax, bestWd, worstWd, hourOrders, hourVisits, topHours,
    bySource, byDistrict, byProduct, byMonth, avgDeliveryDays, topReasons, hasReason,
    health, scores: (scores ?? []) as DayScore[],
  };
}

// ───────────────────────────── UI ─────────────────────────────

function Section({ title, hint, right, children, className = "" }: { title: string; hint?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={"dc-card p-4 sm:p-5 " + className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-3">
        <h2 className="font-display text-[15px] font-bold">{title}</h2>
        {right}
      </div>
      {hint && <p className="text-[12px] dc-muted -mt-2 mb-3">{hint}</p>}
      {children}
    </section>
  );
}

function Delta({ v, invert = false, unit = "%" }: { v: number | null; invert?: boolean; unit?: string }) {
  if (v == null) return <span className="text-[11px] dc-muted">—</span>;
  const good = invert ? v <= 0 : v >= 0;
  return <span className="text-[11px] font-bold tabular-nums" style={{ color: good ? "#15803d" : "#dc2626" }}>{v >= 0 ? "▲" : "▼"} {Math.abs(v)}{unit}</span>;
}

function Kpi({ label, value, d, invert, sub, unit = "%" }: { label: string; value: string; d?: number | null; invert?: boolean; sub?: string; unit?: string }) {
  return (
    <div className="rounded-2xl border p-3" style={{ borderColor: "var(--a-border)", background: "var(--a-surface)" }}>
      <p className="text-[11px] dc-muted font-semibold uppercase tracking-wide">{label}</p>
      <p className="text-[22px] font-extrabold tabular-nums leading-tight mt-1">{value}</p>
      <div className="mt-0.5 flex items-center gap-1.5">{d !== undefined && <Delta v={d} invert={invert} unit={unit} />}{sub && <span className="text-[11px] dc-muted truncate">{sub}</span>}</div>
    </div>
  );
}

const LEVEL = {
  ok: { dot: "#16a34a", bg: "var(--a-ok-soft)", label: "ঠিক আছে" },
  warn: { dot: "#d97706", bg: "var(--a-warn-soft)", label: "নজর দিন" },
  bad: { dot: "#dc2626", bg: "#fdeaea", label: "সমস্যা" },
  info: { dot: "#6b7280", bg: "var(--a-surface-2)", label: "" },
} as const;

function rateColor(r: number, good: number, bad: number) {
  // good < bad means "lower is better" (return / cancel rates)
  if (good < bad) return r <= good ? "#15803d" : r >= bad ? "#dc2626" : "#b45309";
  return r >= good ? "#15803d" : r <= bad ? "#dc2626" : "#b45309";
}

function Table({ rows, nameLabel, showUnits }: { rows: { name: string; orders: number; live: number; delivered: number; returned: number; cancelled: number; revenue: number; units?: number }[]; nameLabel: string; showUnits?: boolean }) {
  if (!rows.length) return <p className="text-sm dc-muted">এই সময়ে ডাটা নেই।</p>;
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] tabular-nums">
        <thead className="dc-muted text-[11px] uppercase tracking-wide">
          <tr className="text-left">
            <th className="px-1 py-1.5 font-semibold">{nameLabel}</th>
            <th className="px-1 py-1.5 font-semibold text-right">Orders</th>
            {showUnits && <th className="px-1 py-1.5 font-semibold text-right">Pcs</th>}
            <th className="px-1 py-1.5 font-semibold text-right">Confirm</th>
            <th className="px-1 py-1.5 font-semibold text-right">Return</th>
            <th className="px-1 py-1.5 font-semibold text-right">Sales</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const conf = pct(r.live, r.orders), ret = pct(r.returned, r.delivered + r.returned);
            return (
              <tr key={r.name} className="border-t" style={{ borderColor: "var(--a-border-2)" }}>
                <td className="px-1 py-1.5 max-w-[11rem] truncate" title={r.name}>{r.name}</td>
                <td className="px-1 py-1.5 text-right font-semibold">{r.orders}</td>
                {showUnits && <td className="px-1 py-1.5 text-right">{r.units ?? 0}</td>}
                <td className="px-1 py-1.5 text-right font-semibold" style={{ color: rateColor(conf, 75, 55) }}>{conf}%</td>
                <td className="px-1 py-1.5 text-right font-semibold" style={{ color: r.delivered + r.returned < 3 ? "var(--a-muted)" : rateColor(ret, 12, 22) }}>{r.delivered + r.returned ? `${ret}%` : "—"}</td>
                <td className="px-1 py-1.5 text-right">{taka(r.revenue)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function AnalyticsPage({ searchParams }: { searchParams?: { range?: string; from?: string; to?: string } }) {
  const custom = !!(searchParams?.from && searchParams?.to && isoRe.test(searchParams.from) && isoRe.test(searchParams.to));
  const rangeDays = custom ? 30 : [1, 7, 30, 90].includes(Number(searchParams?.range)) ? Number(searchParams?.range) : 30;
  const s = await getData(rangeDays, searchParams?.from, searchParams?.to);
  const active = custom ? "custom" : String(rangeDays);
  const today = s.scores[s.scores.length - 1];
  const g = today ? grade(today.score) : null;
  const badCount = s.health.filter((h) => h.level === "bad").length, warnCount = s.health.filter((h) => h.level === "warn").length;
  const funnelMax = Math.max(1, s.funnel[0].n);
  const hourMax = Math.max(1, ...s.hourOrders);
  const hourVisitMax = Math.max(1, ...s.hourVisits);
  const rangeLabel = s.startDay === s.endDay ? s.startDay : `${s.startDay} → ${s.endDay}`;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Analytics</h1>
        <p className="text-[13px] dc-muted mt-0.5">{rangeLabel} · {s.days} দিন · আগের সমান সময়ের সাথে তুলনা</p>
      </div>
      <RangeTabs active={active} from={searchParams?.from} to={searchParams?.to} basePath="/admin/analytics" tabs={["1", "7", "30", "90"]} />

      {/* Score + health */}
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Section title="আজকের স্কোর" hint="প্রতিদিন ০–১০০ — গত ১৪ দিনের গড়ের সাথে তুলনা করে। আজকের দিন এখন পর্যন্ত যা হওয়ার কথা তার সাথে মেলানো হয়।">
          {today && g ? (
            <>
              <div className="flex items-center gap-4">
                <div className="h-20 w-20 shrink-0 rounded-2xl flex flex-col items-center justify-center" style={{ background: g.soft, color: g.color }}>
                  <span className="text-[34px] font-extrabold leading-none tabular-nums">{today.score}</span>
                  <span className="text-[11px] font-bold">{g.label}</span>
                </div>
                <ul className="flex-1 min-w-0 space-y-1.5">
                  {today.parts.map((p) => (
                    <li key={p.key}>
                      <div className="flex justify-between text-[12px]"><span className="font-semibold">{p.label}</span><span className="dc-muted tabular-nums">{p.note} · <b style={{ color: "var(--a-text)" }}>{Math.round(p.got)}/{p.max}</b></span></div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--a-surface-2)" }}><div className="h-full rounded-full" style={{ width: `${(p.got / p.max) * 100}%`, background: grade((p.got / p.max) * 100).color }} /></div>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-4">
                <div className="flex items-end gap-1 h-20" role="img" aria-label="Daily score, last 14 days">
                  {s.scores.map((d) => (
                    <div key={d.day} className="flex-1 flex flex-col items-center justify-end h-full" title={`${d.day}: ${d.score} · ${d.orders} orders · ${d.visitors} visitors`}>
                      <span className="text-[9px] font-bold tabular-nums mb-0.5" style={{ color: grade(d.score).color }}>{d.score}</span>
                      <div className="w-full rounded-t" style={{ height: `${Math.max(4, d.score * 0.6)}%`, background: grade(d.score).color, opacity: d.partial ? 1 : 0.6 }} />
                    </div>
                  ))}
                </div>
                <div className="flex gap-1 mt-1">{s.scores.map((d) => <span key={d.day} className="flex-1 text-center text-[9px] dc-muted">{WD_MINI[weekdayOf(d.day)]}</span>)}</div>
              </div>
            </>
          ) : <p className="text-sm dc-muted">স্কোর হিসাব করা যায়নি।</p>}
        </Section>

        <Section title="ওয়েবসাইট হেলথ" right={<span className="text-[12px] font-bold" style={{ color: badCount ? "#dc2626" : warnCount ? "#b45309" : "#15803d" }}>{badCount ? `${badCount}টা সমস্যা` : warnCount ? `${warnCount}টা নজর দিন` : "সব ঠিক আছে ✓"}</span>} hint="এখনকার অবস্থা — অর্ডার, ভিজিটর, পিক্সেল আর পেন্ডিং কাজ ঠিকঠাক চলছে কিনা।">
          <ul className="grid sm:grid-cols-2 gap-2">
            {s.health.map((h) => {
              const L = LEVEL[h.level];
              const inner = (
                <>
                  <span className="mt-1 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: L.dot }} />
                  <span className="min-w-0"><span className="block text-[13px] font-bold">{h.title}</span><span className="block text-[12px] dc-muted leading-snug">{h.detail}</span></span>
                </>
              );
              return (
                <li key={h.title}>
                  {h.href ? <a href={h.href} className="flex gap-2.5 rounded-xl p-2.5 h-full" style={{ background: L.bg }}>{inner}</a> : <div className="flex gap-2.5 rounded-xl p-2.5 h-full" style={{ background: L.bg }}>{inner}</div>}
                </li>
              );
            })}
          </ul>
        </Section>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <Kpi label="Visitors" value={s.visitors.toLocaleString("en-US")} d={delta(s.visitors, s.visitorsPrev)} />
        <Kpi label="Orders" value={String(s.k.orders)} d={delta(s.k.orders, s.kp.orders)} sub={`${(s.k.orders / s.days).toFixed(1)}/দিন`} />
        <Kpi label="Conversion" value={`${s.conv}%`} d={s.convPrev ? Math.round((s.conv - s.convPrev) * 10) / 10 : null} sub="অর্ডার ÷ ভিজিটর" unit="pp" />
        <Kpi label="Confirmed sales" value={taka(s.k.liveRevenue)} d={delta(s.k.liveRevenue, s.kp.liveRevenue)} />
        <Kpi label="Delivered sales" value={taka(s.k.deliveredRevenue)} sub={`${s.k.delivered} parcel`} />
        <Kpi label="Confirm rate" value={`${s.k.confirmRate}%`} d={s.kp.orders ? Math.round((s.k.confirmRate - s.kp.confirmRate) * 10) / 10 : null} unit="pp" />
        <Kpi label="Return rate" value={`${s.k.returnRate}%`} d={s.kp.delivered ? Math.round((s.k.returnRate - s.kp.returnRate) * 10) / 10 : null} invert sub={`${s.k.returned} ফেরত · ${s.k.shipped} পথে`} unit="pp" />
        <Kpi label="Cancel rate" value={`${s.k.cancelRate}%`} d={s.kp.orders ? Math.round((s.k.cancelRate - s.kp.cancelRate) * 10) / 10 : null} invert unit="pp" />
        <Kpi label="Avg order" value={taka(s.k.aov)} d={delta(s.k.aov, s.kp.aov)} />
        <Kpi label="Repeat customers" value={`${pct(s.repeat, s.customers)}%`} sub={`${s.repeat}/${s.customers} জন আগেও কিনেছে`} />
      </div>
      <p className="text-[11px] dc-muted -mt-2">▲▼ = আগের সমান সময়ের তুলনায়। রেটগুলোর পরিবর্তন পয়েন্টে (pp)। Return rate = ফেরত ÷ (ডেলিভারড + ফেরত) — পথে থাকা পার্সেল বাদ।</p>

      {/* Funnel + hours */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="কনভার্শন ফানেল" hint="ভিজিটর থেকে ডেলিভারি পর্যন্ত কোথায় কত জন ঝরে যাচ্ছে (পিক্সেল ইভেন্ট + অর্ডার)।">
          <ul className="space-y-2">
            {s.funnel.map((f, i) => {
              const prevN = i ? s.funnel[i - 1].n : 0;
              const step = i && prevN ? Math.round((f.n / prevN) * 100) : null;
              return (
                <li key={f.sub}>
                  <div className="flex justify-between text-[12px] mb-0.5">
                    <span><b>{f.label}</b> <span className="dc-muted">{f.sub}</span></span>
                    <span className="tabular-nums"><b>{f.n.toLocaleString("en-US")}</b>{step != null && <span className="dc-muted"> · {step}%</span>}</span>
                  </div>
                  <div className="h-3 rounded-md overflow-hidden" style={{ background: "var(--a-surface-2)" }}>
                    <div className="h-full rounded-md" style={{ width: `${Math.max(1, (f.n / funnelMax) * 100)}%`, background: i < 4 ? "var(--a-violet)" : "#16a34a", opacity: 1 - i * 0.07 }} />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl p-2" style={{ background: "var(--a-surface-2)" }}><p className="text-[11px] dc-muted">ফর্ম → অর্ডার</p><p className="font-extrabold tabular-nums">{s.checkoutRate}%</p><Delta v={s.checkoutRatePrev ? Math.round((s.checkoutRate - s.checkoutRatePrev) * 10) / 10 : null} unit="pp" /></div>
            <div className="rounded-xl p-2" style={{ background: "var(--a-surface-2)" }}><p className="text-[11px] dc-muted">অ্যাবান্ডনড লিড</p><p className="font-extrabold tabular-nums">{s.abandoned}</p><p className="text-[11px] dc-muted">{s.recovered} রিকভার</p></div>
            <div className="rounded-xl p-2" style={{ background: "var(--a-surface-2)" }}><p className="text-[11px] dc-muted">গড় ডেলিভারি</p><p className="font-extrabold tabular-nums">{s.avgDeliveryDays != null ? `${s.avgDeliveryDays} দিন` : "—"}</p><p className="text-[11px] dc-muted">অর্ডার → ডেলিভারড</p></div>
          </div>
        </Section>

        <Section title="কোন সময়ে অর্ডার বেশি" hint="ঘণ্টা অনুযায়ী অর্ডার (বার) আর ভিজিট (দাগ) — অ্যাড বাজেট বাড়ানোর সেরা সময় বুঝতে।"
          right={s.topHours.length ? <span className="text-[12px]">সেরা: <b className="text-green-700">{s.topHours.map((x) => h12(x.h)).join(", ")}</b></span> : undefined}>
          <div className="flex items-end gap-[2px] h-40" role="img" aria-label="Orders by hour">
            {s.hourOrders.map((n, h) => (
              <div key={h} className="flex-1 h-full flex flex-col justify-end relative" title={`${h12(h)}: ${n} orders · ${s.hourVisits[h]} visits`}>
                <div className="absolute left-0 right-0 border-t-2" style={{ bottom: `${(s.hourVisits[h] / hourVisitMax) * 100}%`, borderColor: "#f59e0b" }} />
                <div className="rounded-t-sm" style={{ height: `${(n / hourMax) * 100}%`, background: s.topHours.some((x) => x.h === h) ? "#16a34a" : "var(--a-violet)", opacity: s.topHours.some((x) => x.h === h) ? 1 : 0.55 }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] dc-muted mt-1"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div>
          <p className="text-[11px] dc-muted mt-2"><span className="inline-block w-3 h-2 rounded-sm align-middle mr-1" style={{ background: "var(--a-violet)" }} />অর্ডার <span className="inline-block w-3 border-t-2 align-middle mx-1" style={{ borderColor: "#f59e0b" }} />ভিজিট</p>
        </Section>
      </div>

      {/* Best weekday by month */}
      <Section title="সপ্তাহের কোন দিন সেরা — মাস অনুযায়ী" hint="প্রতিটা ঘরে ওই মাসে ওই বারে দিনে গড়ে কয়টা অর্ডার। ★ = সেই মাসের সেরা দিন, ↓ = সবচেয়ে কম।"
        right={<span className="text-[12px]">সব মিলিয়ে সেরা: <b className="text-green-700">{WD_BN[s.bestWd]}</b> · কম: <b className="text-red-600">{WD_BN[s.worstWd]}</b></span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-[12px] tabular-nums border-separate" style={{ borderSpacing: 3 }}>
            <thead>
              <tr><th className="text-left dc-muted font-semibold px-1">মাস</th>{WD_ORDER.map((w) => <th key={w} className="dc-muted font-semibold">{WD_BN[w]}</th>)}</tr>
            </thead>
            <tbody>
              {s.heat.map((r) => (
                <tr key={r.mk}>
                  <td className="px-1 font-semibold whitespace-nowrap">{r.label}</td>
                  {WD_ORDER.map((w) => {
                    const v = r.avg[w];
                    const a = v == null ? 0 : v / s.heatMax;
                    return (
                      <td key={w} className="text-center rounded-lg py-2" title={v == null ? "" : `${r.cells[w].days} দিন · ${r.cells[w].n} অর্ডার · ${r.cells[w].n ? Math.round((r.cells[w].live / r.cells[w].n) * 100) : 0}% কনফার্ম`}
                        style={{ background: v == null ? "transparent" : `rgba(22,163,74,${0.08 + a * 0.62})`, color: a > 0.6 ? "#fff" : "var(--a-text)", fontWeight: w === r.best ? 800 : 500 }}>
                        {v == null ? "—" : v.toFixed(1)}{w === r.best && v != null ? " ★" : w === r.worst && v != null ? " ↓" : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td className="px-1 font-bold">গড়</td>
                {WD_ORDER.map((w) => (
                  <td key={w} className="text-center rounded-lg py-2 font-bold" style={{ background: "var(--a-surface-2)", color: w === s.bestWd ? "#15803d" : w === s.worstWd ? "#dc2626" : "var(--a-text)" }} title={`${s.wdAll[w].confirm}% কনফার্ম`}>
                    {s.wdAll[w].avg.toFixed(1)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      {/* Returns */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="রিটার্ন রেট — মাস অনুযায়ী" hint="অর্ডারের মাস ধরে। পথে থাকা পার্সেল শেষ হলে রেট বদলাতে পারে।">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead className="dc-muted text-[11px] uppercase tracking-wide"><tr className="text-left"><th className="py-1.5 font-semibold">মাস</th><th className="py-1.5 font-semibold text-right">Orders</th><th className="py-1.5 font-semibold text-right">Delivered</th><th className="py-1.5 font-semibold text-right">Returned</th><th className="py-1.5 font-semibold text-right">পথে</th><th className="py-1.5 font-semibold text-right">Return</th><th className="py-1.5 font-semibold text-right">Cancel</th></tr></thead>
              <tbody>
                {s.byMonth.map((m) => (
                  <tr key={m.mk} className="border-t" style={{ borderColor: "var(--a-border-2)" }}>
                    <td className="py-1.5 font-semibold">{m.label}</td><td className="py-1.5 text-right">{m.orders}</td><td className="py-1.5 text-right">{m.delivered}</td><td className="py-1.5 text-right">{m.returned}</td><td className="py-1.5 text-right dc-muted">{m.open}</td>
                    <td className="py-1.5 text-right font-bold" style={{ color: rateColor(m.rate, 12, 22) }}>{m.rate}%</td>
                    <td className="py-1.5 text-right" style={{ color: rateColor(m.cancel, 12, 25) }}>{m.cancel}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
        <Section title="অর্ডার সোর্স" hint="কোন সোর্সের অর্ডার বেশি কনফার্ম হয় আর কম ফেরত আসে।"><Table rows={s.bySource} nameLabel="Source" /></Section>
      </div>

      <Section title="প্রোডাক্ট পারফরম্যান্স" hint="এই সময়ে কোন প্রোডাক্ট কতটা বিক্রি, কনফার্ম আর ফেরত।"><Table rows={s.byProduct} nameLabel="Product" showUnits /></Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="এলাকা (জেলা)" hint="যেসব জেলায় রিটার্ন বেশি, সেখানে কনফার্মেশন কল আরও সাবধানে করুন।"><Table rows={s.byDistrict} nameLabel="District" /></Section>
        <Section title="ক্যানসেলের কারণ" hint={s.hasReason ? "অর্ডার ক্যানসেল করার সময় যে কারণ লেখা হয়েছে।" : "কারণ দেখতে supabase-migration-cancel-reason.sql একবার রান করুন।"}>
          {s.topReasons.length === 0 ? <p className="text-sm dc-muted">এই সময়ে কোনো ক্যানসেল নেই।</p> : (
            <ul className="space-y-2 text-[13px]">
              {s.topReasons.map(([r, n]) => (
                <li key={r}>
                  <div className="flex justify-between gap-2 mb-0.5"><span className="truncate">{r}</span><b className="tabular-nums shrink-0">{n}</b></div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--a-surface-2)" }}><div className="h-full rounded-full" style={{ width: `${(n / s.topReasons[0][1]) * 100}%`, background: "#dc2626", opacity: 0.7 }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
