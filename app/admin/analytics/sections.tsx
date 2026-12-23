// app/admin/analytics/sections.tsx — the Analytics page, one async component per section.
// Each one is wrapped in <Suspense> by page.tsx, so the page shows at once and every
// section appears as soon as its own data is ready (slow pixel-event counts never block
// the order numbers).
import { getServerSupabase } from "@/lib/supabase/server";
import { taka } from "@/lib/format";
import { DAY_MS, dhakaDay, dhakaHour, todayDhaka, dayStartMs, weekdayOf, isLive, grade, type DayScore } from "@/lib/analytics";
import { scoresNow } from "@/lib/analytics-store";
import { loadOrders, loadVisits, loadItems, loadMonthVisits, loadEvents, lastMonths, type Range, type O } from "./data";
import { Section, Delta, Kpi, LEVEL, rateColor, Table, WD_BN, WD_MINI, WD_ORDER, monthLabel, pct, delta, h12, ago, num } from "./ui";
import { ScrollToEnd } from "./ScrollToEnd";

const iso = (ms: number) => new Date(ms).toISOString();

function kpi(list: O[]) {
  const live = list.filter((o) => isLive(o.status));
  const delivered = list.filter((o) => o.status === "delivered");
  const returned = list.filter((o) => o.status === "returned").length;
  const cancelled = list.filter((o) => o.status === "cancelled").length;
  return {
    orders: list.length, confirmed: live.length, delivered: delivered.length, returned, cancelled,
    shipped: list.filter((o) => ["confirmed", "processing", "shipped"].includes(o.status)).length,
    pending: list.filter((o) => o.status === "pending").length,
    liveRevenue: live.reduce((s, o) => s + o.total, 0), deliveredRevenue: delivered.reduce((s, o) => s + o.total, 0),
    confirmRate: pct(live.length, list.length), cancelRate: pct(cancelled, list.length),
    returnRate: pct(returned, delivered.length + returned), aov: live.length ? Math.round(live.reduce((s, o) => s + o.total, 0) / live.length) : 0,
  };
}
const inRange = (orders: O[], a: number, b: number) => orders.filter((o) => o.t >= a && o.t < b);

// ───────────────────────────── Score ─────────────────────────────

export async function ScoreSection() {
  const scores = (await scoresNow().catch(() => [])) as DayScore[];
  // Right after midnight there is too little of today to judge — show yesterday's final score.
  const last = scores[scores.length - 1];
  const today = last?.early && scores.length > 1 ? scores[scores.length - 2] : last;
  const g = today ? grade(today.score) : null;
  return (
    <Section title={today && today !== last ? "গতকালের স্কোর" : "আজকের স্কোর"} hint={today && today !== last ? "আজকের দিন সবে শুরু — কয়েক ঘণ্টা পর আজকের স্কোর দেখাবে। স্কোর ০–১০০, গত ১৪ দিনের গড়ের সাথে তুলনা।" : "প্রতিদিন ০–১০০ — গত ১৪ দিনের গড়ের সাথে তুলনা। আজকের দিন এখন পর্যন্ত যা হওয়ার কথা তার সাথে মেলানো হয়।"}>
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
                  <div className="flex justify-between gap-2 text-[12px]"><span className="font-semibold">{p.label}</span><span className="dc-muted tabular-nums truncate">{p.note} · <b style={{ color: "var(--a-text)" }}>{Math.round(p.got)}/{p.max}</b></span></div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--a-surface-2)" }}><div className="h-full rounded-full" style={{ width: `${(p.got / p.max) * 100}%`, background: grade((p.got / p.max) * 100).color }} /></div>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-4">
            <div className="flex items-end gap-1 h-20" role="img" aria-label="Daily score, last 14 days">
              {scores.map((d) => (
                <div key={d.day} className="flex-1 flex flex-col items-center justify-end h-full" title={`${d.day}: ${d.score} · ${d.orders} orders · ${d.visitors} visitors`}>
                  <span className="text-[9px] font-bold tabular-nums mb-0.5" style={{ color: grade(d.score).color }}>{d.score}</span>
                  <div className="w-full rounded-t" style={{ height: `${Math.max(4, d.score * 0.6)}%`, background: grade(d.score).color, opacity: d.partial ? 1 : 0.6 }} />
                </div>
              ))}
            </div>
            <div className="flex gap-1 mt-1">{scores.map((d) => <span key={d.day} className="flex-1 text-center text-[9px] dc-muted">{WD_MINI[weekdayOf(d.day)]}</span>)}</div>
          </div>
        </>
      ) : <p className="text-sm dc-muted">স্কোর হিসাব করা যায়নি।</p>}
    </Section>
  );
}

// ───────────────────────────── Website health ─────────────────────────────

export async function HealthSection({ r }: { r: Range }) {
  const supabase = getServerSupabase();
  const now = Date.now();
  const today = todayDhaka();
  const [{ orders }, [, , v8], todayB, todayS, weekB, lastVisit] = await Promise.all([
    loadOrders(r.histStartMs),
    loadVisits(r.startMs, r.endMs, r.prevStartMs, r.todayStartMs),
    loadEvents(["PageView", "InitiateCheckout", "Purchase"], r.todayStartMs, now + 60000),
    loadEvents(["PageView", "Purchase"], r.todayStartMs, now + 60000, "server"),
    loadEvents(["InitiateCheckout", "Purchase"], r.todayStartMs - 7 * DAY_MS, r.todayStartMs),
    supabase.from("page_visits").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  type H = { level: "ok" | "warn" | "bad" | "info"; title: string; detail: string; href?: string };
  const health: H[] = [];
  const hourNow = dhakaHour(now);
  const daytime = hourNow >= 9;
  const lastOrderT = orders.length ? orders[orders.length - 1].t : null;
  if (lastOrderT) {
    const mins = (now - lastOrderT) / 60000;
    health.push({ level: !daytime ? (mins > 720 ? "warn" : "ok") : mins > 360 ? "bad" : mins > 180 ? "warn" : "ok", title: "শেষ অর্ডার", detail: ago(now - lastOrderT) + (mins > 180 && daytime ? " — অর্ডার ফর্ম/চেকআউট চেক করুন" : ""), href: "/admin/orders" });
  }
  const lv = (lastVisit as any)?.data?.created_at ? Date.parse((lastVisit as any).data.created_at) : null;
  if (lv) {
    const mins = (now - lv) / 60000;
    health.push({ level: daytime ? (mins > 90 ? "bad" : mins > 30 ? "warn" : "ok") : "ok", title: "শেষ ভিজিটর", detail: ago(now - lv) + (mins > 30 && daytime ? " — অ্যাড চলছে কিনা / সাইট খুলছে কিনা দেখুন" : "") });
  }
  const v7days = Object.entries(v8.byDay).filter(([d]) => d < today);
  const v7avg = v7days.length ? v7days.reduce((s, [, n]) => s + n, 0) / v7days.length : 0;
  const hourTot = v8.byHour.reduce((s, n) => s + n, 0);
  const shareNow = hourTot ? v8.byHour.slice(0, hourNow).reduce((s, n) => s + n, 0) / hourTot + (v8.byHour[hourNow] / hourTot) * (new Date(now + 6 * 3600000).getUTCMinutes() / 60) : 0.5;
  const vToday = v8.byDay[today] ?? 0;
  const vExpected = Math.round(v7avg * Math.max(0.05, shareNow));
  if (v7avg > 0) {
    const q = vToday / Math.max(1, vExpected);
    health.push({ level: q < 0.25 ? "bad" : q < 0.5 ? "warn" : "ok", title: "আজকের ভিজিটর", detail: `${vToday} জন — এই সময় পর্যন্ত সাধারণত ~${vExpected}` });
  }
  const oToday = orders.filter((o) => o.day === today);
  const ordersLast7 = orders.filter((o) => o.t >= r.todayStartMs - 7 * DAY_MS && o.t < r.todayStartMs).length;
  const v7sum = v7days.reduce((s, [, n]) => s + n, 0);
  const conv7 = v7sum ? ordersLast7 / v7sum : 0;
  if (vToday >= 30 && conv7 > 0) {
    const c = oToday.length / vToday; const q = c / conv7;
    health.push({ level: q < 0.35 ? "bad" : q < 0.6 ? "warn" : "ok", title: "আজকের কনভার্শন", detail: `${(c * 100).toFixed(1)}% — গত ৭ দিনে ${(conv7 * 100).toFixed(1)}%` + (q < 0.6 ? " · ল্যান্ডিং/দাম/অফার চেক করুন" : "") });
  }
  if (todayB.InitiateCheckout != null && todayB.Purchase != null && weekB.InitiateCheckout && weekB.Purchase != null && todayB.InitiateCheckout >= 5) {
    const c = todayB.Purchase / todayB.InitiateCheckout, c7 = weekB.Purchase / weekB.InitiateCheckout;
    health.push({ level: c < c7 * 0.4 ? "bad" : c < c7 * 0.7 ? "warn" : "ok", title: "ফর্ম → অর্ডার", detail: `${Math.round(c * 100)}% ফর্ম শেষ করেছে (৭ দিনে ${Math.round(c7 * 100)}%)` });
  }
  const siteToday = oToday.filter((o) => !o.manual).length;
  if (siteToday > 0 && todayB.Purchase != null) {
    const q = todayB.Purchase / siteToday;
    health.push({ level: q < 0.5 ? "bad" : q < 0.8 ? "warn" : "ok", title: "Meta Pixel (Purchase)", detail: `${todayB.Purchase}/${siteToday} অর্ডারে Purchase গেছে`, href: "/admin/tracking" });
  }
  if (todayB.PageView != null && todayS.PageView != null && todayB.PageView > 20) {
    const q = todayS.PageView / todayB.PageView;
    health.push({ level: q < 0.5 ? "bad" : q < 0.8 ? "warn" : "ok", title: "Server CAPI", detail: `PageView ব্রাউজার ${todayB.PageView} · সার্ভার ${todayS.PageView}`, href: "/admin/tracking" });
  }
  if (todayB.Purchase == null) health.push({ level: "info", title: "পিক্সেল ডাটা", detail: "আজকের পিক্সেল ইভেন্ট এখনো গোনা হয়নি — কয়েক মিনিট পর আবার দেখুন", href: "/admin/tracking" });
  const stalePending = orders.filter((o) => o.status === "pending" && now - o.t > DAY_MS).length;
  health.push({ level: stalePending > 10 ? "bad" : stalePending > 0 ? "warn" : "ok", title: "২৪ ঘণ্টার বেশি পেন্ডিং", detail: stalePending ? `${stalePending}টা অর্ডার কল/কনফার্ম বাকি` : "সব অর্ডার সময়মতো হ্যান্ডেল হয়েছে", href: "/admin/orders?status=pending" });
  const stuck = orders.filter((o) => o.status === "shipped" && now - o.t > 7 * DAY_MS).length;
  health.push({ level: stuck > 15 ? "bad" : stuck > 0 ? "warn" : "ok", title: "৭+ দিন ধরে শিপড", detail: stuck ? `${stuck}টা পার্সেল এখনও ডেলিভারি/রিটার্ন হয়নি — কুরিয়ারে খোঁজ নিন` : "কোনো আটকে থাকা পার্সেল নেই", href: "/admin/orders?status=shipped" });

  const badCount = health.filter((h) => h.level === "bad").length, warnCount = health.filter((h) => h.level === "warn").length;
  return (
    <Section title="ওয়েবসাইট হেলথ" right={<span className="text-[12px] font-bold" style={{ color: badCount ? "#dc2626" : warnCount ? "#b45309" : "#15803d" }}>{badCount ? `${badCount}টা সমস্যা` : warnCount ? `${warnCount}টা নজর দিন` : "সব ঠিক আছে ✓"}</span>} hint="এখনকার অবস্থা — অর্ডার, ভিজিটর, পিক্সেল আর পেন্ডিং কাজ ঠিকঠাক চলছে কিনা।">
      <ul className="grid sm:grid-cols-2 gap-2">
        {health.map((h) => {
          const L = LEVEL[h.level];
          const inner = (
            <>
              <span className="mt-1 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: L.dot }} />
              <span className="min-w-0"><span className="block text-[13px] font-bold">{h.title}</span><span className="block text-[12px] dc-muted leading-snug">{h.detail}</span></span>
            </>
          );
          return <li key={h.title}>{h.href ? <a href={h.href} className="flex gap-2.5 rounded-xl p-2.5 h-full" style={{ background: L.bg }}>{inner}</a> : <div className="flex gap-2.5 rounded-xl p-2.5 h-full" style={{ background: L.bg }}>{inner}</div>}</li>;
        })}
      </ul>
    </Section>
  );
}

// ───────────────────────────── KPIs ─────────────────────────────

export async function KpiSection({ r }: { r: Range }) {
  const [{ orders }, [vCur, vPrev]] = await Promise.all([loadOrders(r.histStartMs), loadVisits(r.startMs, r.endMs, r.prevStartMs, r.todayStartMs)]);
  const cur = inRange(orders, r.startMs, r.endMs), prev = inRange(orders, r.prevStartMs, r.startMs);
  const k = kpi(cur), kp = kpi(prev);
  const conv = pct(k.orders, vCur.unique), convPrev = pct(kp.orders, vPrev.unique);
  const firstSeen = new Map<string, number>();
  for (const o of orders) if (o.phone.length === 10 && !firstSeen.has(o.phone)) firstSeen.set(o.phone, o.t);
  const phones = new Set(cur.filter((o) => o.phone.length === 10).map((o) => o.phone));
  let repeat = 0; phones.forEach((p) => { if ((firstSeen.get(p) ?? Infinity) < r.startMs) repeat += 1; });
  const pp = (a: number, b: number, has: boolean) => (has ? Math.round((a - b) * 10) / 10 : null);
  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <Kpi label="Visitors" value={num(vCur.unique)} d={delta(vCur.unique, vPrev.unique)} />
        <Kpi label="Orders" value={String(k.orders)} d={delta(k.orders, kp.orders)} sub={`${(k.orders / r.days).toFixed(1)}/দিন`} />
        <Kpi label="Conversion" value={`${conv}%`} d={pp(conv, convPrev, !!convPrev)} unit="pp" sub="অর্ডার ÷ ভিজিটর" />
        <Kpi label="Confirmed sales" value={taka(k.liveRevenue)} d={delta(k.liveRevenue, kp.liveRevenue)} />
        <Kpi label="Delivered sales" value={taka(k.deliveredRevenue)} sub={`${k.delivered} parcel`} />
        <Kpi label="Confirm rate" value={`${k.confirmRate}%`} d={pp(k.confirmRate, kp.confirmRate, kp.orders > 0)} unit="pp" />
        <Kpi label="Return rate" value={`${k.returnRate}%`} d={pp(k.returnRate, kp.returnRate, kp.delivered > 0)} invert unit="pp" sub={`${k.returned} ফেরত · ${k.shipped} পথে`} />
        <Kpi label="Cancel rate" value={`${k.cancelRate}%`} d={pp(k.cancelRate, kp.cancelRate, kp.orders > 0)} invert unit="pp" />
        <Kpi label="Avg order" value={taka(k.aov)} d={delta(k.aov, kp.aov)} />
        <Kpi label="Repeat customers" value={`${pct(repeat, phones.size)}%`} sub={`${repeat}/${phones.size} জন আগেও কিনেছে`} />
      </div>
      <p className="text-[11px] dc-muted mt-2">▲▼ = আগের সমান সময়ের তুলনায় (রেটে pp = পয়েন্ট)। Return rate = ফেরত ÷ (ডেলিভারড + ফেরত) — পথে থাকা পার্সেল বাদ।</p>
    </div>
  );
}

// ───────────────────────────── Orders by day (horizontal scroll) ─────────────────────────────

export async function DailySection({ r }: { r: Range }) {
  const [{ orders }, [vCur]] = await Promise.all([loadOrders(r.histStartMs), loadVisits(r.startMs, r.endMs, r.prevStartMs, r.todayStartMs)]);
  // Up to the last 120 days of the selected range, oldest → newest (scrolled to the newest).
  const startMs = Math.max(r.startMs, dayStartMs(r.endDay) - 119 * DAY_MS);
  const days: string[] = [];
  for (let t = startMs; t < r.endMs; t += DAY_MS) days.push(dhakaDay(t));
  const items = await loadItems(startMs, r.endMs);
  const byDay = new Map<string, O[]>();
  for (const o of inRange(orders, startMs, r.endMs)) { const l = byDay.get(o.day) || []; l.push(o); byDay.set(o.day, l); }
  const orderDay = new Map(orders.map((o) => [o.id, o.day]));
  const prodByDay = new Map<string, Map<string, number>>();
  for (const it of items) {
    const d = orderDay.get(it.order_id); if (!d) continue;
    const m = prodByDay.get(d) || new Map(); m.set(it.product_name, (m.get(it.product_name) || 0) + Number(it.quantity || 0)); prodByDay.set(d, m);
  }
  const cols = days.map((d) => {
    const k = kpi(byDay.get(d) || []);
    const v = vCur.byDay[d] ?? 0;
    const top = Array.from(prodByDay.get(d)?.entries() ?? []).sort((a, b) => b[1] - a[1])[0];
    return { d, k, v, conv: pct(k.orders, v), top };
  });
  const max = Math.max(1, ...cols.map((c) => c.k.orders));
  const best = cols.reduce((b, c) => (c.k.orders > b.k.orders ? c : b), cols[0]);
  const today = todayDhaka();
  const ROWS: { label: string; cell: (c: (typeof cols)[number]) => React.ReactNode }[] = [
    { label: "কনফার্ম", cell: (c) => <>{c.k.confirmed} <span className="dc-muted">({c.k.confirmRate}%)</span></> },
    { label: "ডেলিভারড", cell: (c) => <span style={{ color: "#15803d" }}>{c.k.delivered}</span> },
    { label: "ফেরত", cell: (c) => <span style={{ color: c.k.returned ? "#ea580c" : undefined }}>{c.k.returned}</span> },
    { label: "ক্যানসেল", cell: (c) => <span style={{ color: c.k.cancelled ? "#dc2626" : undefined }}>{c.k.cancelled}</span> },
    { label: "পেন্ডিং / পথে", cell: (c) => <>{c.k.pending} / {c.k.shipped}</> },
    { label: "সেলস (কনফার্ম)", cell: (c) => taka(c.k.liveRevenue) },
    { label: "ভিজিটর", cell: (c) => num(c.v) },
    { label: "কনভার্শন", cell: (c) => (c.v ? `${c.conv}%` : "—") },
    { label: "টপ প্রোডাক্ট", cell: (c) => (c.top ? <span className="block max-w-[7.5rem] truncate" title={c.top[0]}>{c.top[0]} ×{c.top[1]}</span> : "—") },
  ];
  return (
    <Section title="দিন অনুযায়ী অর্ডার" hint="ডানে-বামে স্ক্রল করে প্রতিদিনের হিসাব দেখুন। সবচেয়ে নতুন দিন ডানে। শুক্রবার হালকা রঙে।"
      right={cols.length ? <span className="text-[12px]">সেরা দিন: <b className="text-green-700">{best.d.slice(8, 10)}/{best.d.slice(5, 7)} ({best.k.orders})</b></span> : undefined}>
      <ScrollToEnd className="overflow-x-auto pb-2">
        <table className="text-[12px] tabular-nums border-separate" style={{ borderSpacing: 0 }}>
          <thead>
            <tr>
              <th className="sticky left-0 z-10 text-left pr-3 font-semibold dc-muted align-bottom" style={{ background: "var(--a-surface)" }}>দিন</th>
              {cols.map((c) => {
                const fri = weekdayOf(c.d) === 5;
                return (
                  <th key={c.d} className="px-1 pb-1 font-semibold text-center min-w-[4.6rem]" style={{ background: fri ? "var(--a-surface-2)" : undefined }}>
                    <span className="block text-[11px] dc-muted">{WD_BN[weekdayOf(c.d)]}</span>
                    <span className="block" style={{ color: c.d === today ? "var(--a-violet)" : undefined }}>{c.d.slice(8, 10)}/{c.d.slice(5, 7)}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="sticky left-0 z-10 pr-3 font-semibold" style={{ background: "var(--a-surface)" }}>অর্ডার</td>
              {cols.map((c) => (
                <td key={c.d} className="px-1 align-bottom text-center" style={{ background: weekdayOf(c.d) === 5 ? "var(--a-surface-2)" : undefined }}>
                  <div className="h-16 flex flex-col justify-end items-center" title={`${c.d}: ${c.k.orders} orders`}>
                    <span className="text-[13px] font-extrabold" style={{ color: c === best ? "#15803d" : undefined }}>{c.k.orders}</span>
                    <span className="w-7 rounded-t" style={{ height: `${Math.max(2, (c.k.orders / max) * 44)}px`, background: c === best ? "#16a34a" : "var(--a-violet)", opacity: c === best ? 1 : 0.6 }} />
                  </div>
                </td>
              ))}
            </tr>
            {ROWS.map((row) => (
              <tr key={row.label}>
                <td className="sticky left-0 z-10 pr-3 py-1.5 font-semibold whitespace-nowrap border-t" style={{ background: "var(--a-surface)", borderColor: "var(--a-border-2)" }}>{row.label}</td>
                {cols.map((c) => (
                  <td key={c.d} className="px-1 py-1.5 text-center whitespace-nowrap border-t" style={{ borderColor: "var(--a-border-2)", background: weekdayOf(c.d) === 5 ? "var(--a-surface-2)" : undefined }}>{row.cell(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollToEnd>
    </Section>
  );
}

// ───────────────────────────── Monthly report ─────────────────────────────

export async function MonthlySection({ r }: { r: Range }) {
  const months = lastMonths(12);
  const firstMs = dayStartMs(`${months[0]}-01`);
  const [{ orders }, items, mVisits] = await Promise.all([loadOrders(r.histStartMs), loadItems(firstMs, Date.now() + 60000), loadMonthVisits(months)]);
  const today = todayDhaka();
  const orderInfo = new Map(orders.map((o) => [o.id, o]));
  const firstSeen = new Map<string, number>();
  for (const o of orders) if (o.phone.length === 10 && !firstSeen.has(o.phone)) firstSeen.set(o.phone, o.t);
  const prodByMonth = new Map<string, Map<string, number>>();
  for (const it of items) {
    const o = orderInfo.get(it.order_id); if (!o) continue;
    const mk = o.day.slice(0, 7); const m = prodByMonth.get(mk) || new Map();
    m.set(it.product_name, (m.get(it.product_name) || 0) + Number(it.quantity || 0)); prodByMonth.set(mk, m);
  }
  const rows = months.map((mk) => {
    const list = orders.filter((o) => o.day.startsWith(mk));
    const k = kpi(list);
    const daysIn = new Set<string>();
    for (let t = dayStartMs(`${mk}-01`) + 3600000; dhakaDay(t).startsWith(mk) && dhakaDay(t) <= today; t += DAY_MS) daysIn.add(dhakaDay(t));
    const nDays = Math.max(1, Array.from(daysIn).filter((d) => !orders.length || d >= orders[0].day).length);
    const perDay = new Map<string, number>(); for (const o of list) perDay.set(o.day, (perDay.get(o.day) || 0) + 1);
    const bestDay = Array.from(perDay.entries()).sort((a, b) => b[1] - a[1])[0];
    const wd = new Array(7).fill(0), wdDays = new Array(7).fill(0);
    daysIn.forEach((d) => { wdDays[weekdayOf(d)] += 1; wd[weekdayOf(d)] += perDay.get(d) || 0; });
    const wdAvg = wd.map((n, i) => (wdDays[i] ? n / wdDays[i] : 0));
    const bestWd = wdAvg.indexOf(Math.max(...wdAvg));
    const phones = new Set(list.filter((o) => o.phone.length === 10).map((o) => o.phone));
    let repeat = 0; phones.forEach((p) => { if ((firstSeen.get(p) ?? Infinity) < dayStartMs(`${mk}-01`)) repeat += 1; });
    const dist = new Map<string, number>(); for (const o of list) dist.set(o.district, (dist.get(o.district) || 0) + 1);
    const topDist = Array.from(dist.entries()).sort((a, b) => b[1] - a[1])[0];
    const topProd = Array.from(prodByMonth.get(mk)?.entries() ?? []).sort((a, b) => b[1] - a[1])[0];
    const visits = mVisits[mk];
    return { mk, k, nDays, perDay: k.orders / nDays, bestDay, bestWd: list.length ? bestWd : -1, repeat, customers: phones.size, topDist, topProd, visits, conv: visits ? pct(k.orders, visits) : null };
  }).filter((m) => m.k.orders > 0);

  const COLS: { label: string; cell: (m: (typeof rows)[number], i: number) => React.ReactNode; title?: string }[] = [
    { label: "অর্ডার", cell: (m, i) => <><b>{m.k.orders}</b>{i > 0 && <span className="ml-1"><Delta v={delta(m.k.orders / m.nDays, rows[i - 1].k.orders / rows[i - 1].nDays)} /></span>}</>, title: "▲▼ = আগের মাসের দৈনিক গড়ের তুলনায়" },
    { label: "দিনে গড়", cell: (m) => m.perDay.toFixed(1) },
    { label: "কনফার্ম", cell: (m) => <span style={{ color: rateColor(m.k.confirmRate, 75, 55) }}>{m.k.confirmRate}%</span> },
    { label: "ডেলিভারড", cell: (m) => m.k.delivered },
    { label: "ফেরত", cell: (m) => m.k.returned },
    { label: "রিটার্ন রেট", cell: (m) => <b style={{ color: rateColor(m.k.returnRate, 12, 22) }}>{m.k.returnRate}%</b> },
    { label: "ক্যানসেল", cell: (m) => <span style={{ color: rateColor(m.k.cancelRate, 12, 25) }}>{m.k.cancelRate}%</span> },
    { label: "পেন্ডিং / পথে", cell: (m) => `${m.k.pending} / ${m.k.shipped}` },
    { label: "কনফার্ম সেলস", cell: (m) => taka(m.k.liveRevenue) },
    { label: "ডেলিভারড সেলস", cell: (m) => taka(m.k.deliveredRevenue) },
    { label: "গড় অর্ডার", cell: (m) => taka(m.k.aov) },
    { label: "ভিজিট", cell: (m) => num(m.visits), title: "সেশন (একজন একাধিকবার এলে একাধিক)" },
    { label: "কনভার্শন", cell: (m) => (m.conv != null ? `${m.conv}%` : "—") },
    { label: "রিপিট কাস্টমার", cell: (m) => `${pct(m.repeat, m.customers)}%` },
    { label: "সেরা দিন", cell: (m) => (m.bestDay ? `${m.bestDay[0].slice(8, 10)}/${m.bestDay[0].slice(5, 7)} (${m.bestDay[1]})` : "—") },
    { label: "সেরা বার", cell: (m) => (m.bestWd >= 0 ? WD_BN[m.bestWd] : "—") },
    { label: "টপ প্রোডাক্ট", cell: (m) => (m.topProd ? <span className="block max-w-[10rem] truncate" title={m.topProd[0]}>{m.topProd[0]} ×{m.topProd[1]}</span> : "—") },
    { label: "টপ জেলা", cell: (m) => (m.topDist ? `${m.topDist[0]} (${m.topDist[1]})` : "—") },
  ];
  return (
    <Section title="মাসিক রিপোর্ট" hint="গত ১২ মাস — প্রতিটা মাসের পুরো হিসাব। ডানে-বামে স্ক্রল করুন। চলতি মাস আংশিক, রিটার্ন রেট পার্সেল শেষ হলে বদলাবে।">
      <div className="overflow-x-auto pb-2">
        <table className="text-[12.5px] tabular-nums border-separate" style={{ borderSpacing: 0 }}>
          <thead>
            <tr>
              <th className="sticky left-0 z-10 text-left pr-3 py-1.5 font-semibold dc-muted" style={{ background: "var(--a-surface)" }}>মাস</th>
              {COLS.map((c) => <th key={c.label} title={c.title} className="px-2.5 py-1.5 text-right font-semibold dc-muted whitespace-nowrap text-[11px]">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.slice().reverse().map((m) => {
              const i = rows.indexOf(m);
              return (
                <tr key={m.mk}>
                  <td className="sticky left-0 z-10 pr-3 py-2 font-bold whitespace-nowrap border-t" style={{ background: "var(--a-surface)", borderColor: "var(--a-border-2)" }}>
                    {monthLabel(m.mk)}{m.mk === today.slice(0, 7) && <span className="ml-1 text-[10px] font-semibold dc-muted">চলতি</span>}
                  </td>
                  {COLS.map((c) => <td key={c.label} className="px-2.5 py-2 text-right whitespace-nowrap border-t" style={{ borderColor: "var(--a-border-2)" }}>{c.cell(m, i)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ───────────────────────────── Funnel + hours ─────────────────────────────

export async function FunnelSection({ r }: { r: Range }) {
  const supabase = getServerSupabase();
  const [{ orders }, [vCur], ev, evPrev, abAll, abWon] = await Promise.all([
    loadOrders(r.histStartMs),
    loadVisits(r.startMs, r.endMs, r.prevStartMs, r.todayStartMs),
    loadEvents(["ViewContent", "AddToCart", "InitiateCheckout", "Purchase"], r.startMs, r.endMs),
    loadEvents(["InitiateCheckout", "Purchase"], r.prevStartMs, r.startMs),
    supabase.from("abandoned_carts").select("id", { count: "exact", head: true }).gte("created_at", iso(r.startMs)).lt("created_at", iso(r.endMs)),
    supabase.from("abandoned_carts").select("id", { count: "exact", head: true }).gte("created_at", iso(r.startMs)).lt("created_at", iso(r.endMs)).not("order_id", "is", null),
  ]);
  const cur = inRange(orders, r.startMs, r.endMs);
  const k = kpi(cur);
  const funnel = [
    { label: "ভিজিটর", sub: "Unique visitors", n: vCur.unique as number | null },
    { label: "প্রোডাক্ট দেখেছে", sub: "ViewContent", n: ev.ViewContent },
    { label: "প্রোডাক্ট বেছেছে", sub: "AddToCart", n: ev.AddToCart },
    { label: "ফর্ম শুরু", sub: "InitiateCheckout", n: ev.InitiateCheckout },
    { label: "অর্ডার", sub: "Orders placed", n: k.orders },
    { label: "কনফার্ম", sub: "Confirmed+", n: k.confirmed },
    { label: "ডেলিভারড", sub: "Delivered", n: k.delivered },
  ];
  const fMax = Math.max(1, funnel[0].n ?? 1);
  const checkout = ev.Purchase != null && ev.InitiateCheckout ? pct(ev.Purchase, ev.InitiateCheckout) : null;
  const checkoutPrev = evPrev.Purchase != null && evPrev.InitiateCheckout ? pct(evPrev.Purchase, evPrev.InitiateCheckout) : null;
  const speeds = cur.filter((o) => o.status === "delivered" && o.statusAt && o.statusAt > o.t).map((o) => (o.statusAt! - o.t) / DAY_MS);
  const avgDel = speeds.length ? Math.round((speeds.reduce((s, x) => s + x, 0) / speeds.length) * 10) / 10 : null;

  const hourOrders = new Array(24).fill(0);
  for (const o of cur) hourOrders[dhakaHour(o.t)] += 1;
  const hourVisits = vCur.byHour;
  const top = hourOrders.map((n, h) => ({ h, n })).sort((a, b) => b.n - a.n).slice(0, 3).filter((x) => x.n > 0);
  const hMax = Math.max(1, ...hourOrders), vMax = Math.max(1, ...hourVisits);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="কনভার্শন ফানেল" hint="ভিজিটর থেকে ডেলিভারি পর্যন্ত কোথায় কত জন ঝরে যাচ্ছে (পিক্সেল ইভেন্ট + অর্ডার)।">
        <ul className="space-y-2">
          {funnel.map((f, i) => {
            const prevN = i ? funnel[i - 1].n : null;
            const step = i && prevN && f.n != null ? Math.round((f.n / prevN) * 100) : null;
            return (
              <li key={f.sub}>
                <div className="flex justify-between text-[12px] mb-0.5">
                  <span><b>{f.label}</b> <span className="dc-muted">{f.sub}</span></span>
                  <span className="tabular-nums"><b>{num(f.n)}</b>{step != null && <span className="dc-muted"> · {step}%</span>}</span>
                </div>
                <div className="h-3 rounded-md overflow-hidden" style={{ background: "var(--a-surface-2)" }}>
                  <div className="h-full rounded-md" style={{ width: `${f.n == null ? 0 : Math.max(1, Math.min(100, (f.n / fMax) * 100))}%`, background: i < 4 ? "var(--a-violet)" : "#16a34a", opacity: 1 - i * 0.07 }} />
                </div>
              </li>
            );
          })}
        </ul>
        {ev.ViewContent == null && <p className="text-[11px] dc-muted mt-2">— = এই সময়ের কিছু দিনের পিক্সেল ইভেন্ট এখনো গোনা হয়নি (প্রতি ৫ মিনিটে আপনা-আপনি তৈরি হয়)।</p>}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl p-2" style={{ background: "var(--a-surface-2)" }}><p className="text-[11px] dc-muted">ফর্ম → অর্ডার</p><p className="font-extrabold tabular-nums">{checkout != null ? `${checkout}%` : "—"}</p><Delta v={checkout != null && checkoutPrev != null ? Math.round((checkout - checkoutPrev) * 10) / 10 : null} unit="pp" /></div>
          <div className="rounded-xl p-2" style={{ background: "var(--a-surface-2)" }}><p className="text-[11px] dc-muted">অ্যাবান্ডনড লিড</p><p className="font-extrabold tabular-nums">{abAll.count ?? 0}</p><p className="text-[11px] dc-muted">{abWon.count ?? 0} রিকভার</p></div>
          <div className="rounded-xl p-2" style={{ background: "var(--a-surface-2)" }}><p className="text-[11px] dc-muted">গড় ডেলিভারি</p><p className="font-extrabold tabular-nums">{avgDel != null ? `${avgDel} দিন` : "—"}</p><p className="text-[11px] dc-muted">অর্ডার → ডেলিভারড</p></div>
        </div>
      </Section>

      <Section title="কোন সময়ে অর্ডার বেশি" hint="ঘণ্টা অনুযায়ী অর্ডার (বার) আর ভিজিট (দাগ) — অ্যাড বাজেট বাড়ানোর সেরা সময় বুঝতে।"
        right={top.length ? <span className="text-[12px]">সেরা: <b className="text-green-700">{top.map((x) => h12(x.h)).join(", ")}</b></span> : undefined}>
        <div className="flex items-end gap-[2px] h-40" role="img" aria-label="Orders by hour">
          {hourOrders.map((n, h) => (
            <div key={h} className="flex-1 h-full flex flex-col justify-end relative" title={`${h12(h)}: ${n} orders · ${hourVisits[h]} visits`}>
              <div className="absolute left-0 right-0 border-t-2" style={{ bottom: `${(hourVisits[h] / vMax) * 100}%`, borderColor: "#f59e0b" }} />
              <div className="rounded-t-sm" style={{ height: `${(n / hMax) * 100}%`, background: top.some((x) => x.h === h) ? "#16a34a" : "var(--a-violet)", opacity: top.some((x) => x.h === h) ? 1 : 0.55 }} />
            </div>
          ))}
        </div>
        <div className="flex justify-between text-[10px] dc-muted mt-1"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div>
        <p className="text-[11px] dc-muted mt-2"><span className="inline-block w-3 h-2 rounded-sm align-middle mr-1" style={{ background: "var(--a-violet)" }} />অর্ডার <span className="inline-block w-3 border-t-2 align-middle mx-1" style={{ borderColor: "#f59e0b" }} />ভিজিট</p>
      </Section>
    </div>
  );
}

// ───────────────────────────── Best weekday per month ─────────────────────────────

export async function WeekdaySection({ r }: { r: Range }) {
  const { orders } = await loadOrders(r.histStartMs);
  const today = todayDhaka();
  const firstDay = orders.length ? orders[0].day : today;
  const per = new Map<string, { n: number; live: number }>();
  for (const o of orders) { const c = per.get(o.day) || { n: 0, live: 0 }; c.n += 1; if (isLive(o.status)) c.live += 1; per.set(o.day, c); }
  const heat = lastMonths(6).map((mk) => {
    const cells = Array.from({ length: 7 }, () => ({ days: 0, n: 0, live: 0 }));
    for (let t = dayStartMs(`${mk}-01`) + 3600000; ; t += DAY_MS) {
      const d = dhakaDay(t);
      if (d.slice(0, 7) !== mk || d > today) break;
      if (d < firstDay) continue;
      const c = per.get(d); const w = weekdayOf(d);
      cells[w].days += 1; cells[w].n += c?.n ?? 0; cells[w].live += c?.live ?? 0;
    }
    const avg = cells.map((c) => (c.days ? c.n / c.days : null));
    const vals = avg.map((v, i) => ({ v, i })).filter((x) => x.v != null) as { v: number; i: number }[];
    const best = vals.length ? vals.reduce((a, b) => (b.v > a.v ? b : a)).i : -1;
    const worst = vals.length ? vals.reduce((a, b) => (b.v < a.v ? b : a)).i : -1;
    return { mk, cells, avg, best, worst, has: vals.length > 0 };
  }).filter((x) => x.has);
  const all = Array.from({ length: 7 }, (_, w) => {
    const days = heat.reduce((s, x) => s + x.cells[w].days, 0), n = heat.reduce((s, x) => s + x.cells[w].n, 0), live = heat.reduce((s, x) => s + x.cells[w].live, 0);
    return { days, avg: days ? n / days : 0, confirm: n ? Math.round((live / n) * 100) : 0 };
  });
  const hMax = Math.max(1, ...heat.flatMap((x) => x.avg.map((v) => v ?? 0)));
  const bestW = all.reduce((b, v, i) => (v.avg > all[b].avg ? i : b), 0);
  const worstW = all.reduce((w, v, i) => (v.days && v.avg < all[w].avg ? i : w), 0);
  return (
    <Section title="সপ্তাহের কোন দিন সেরা — মাস অনুযায়ী" hint="প্রতিটা ঘরে ওই মাসে ওই বারে দিনে গড়ে কয়টা অর্ডার। ★ = সেই মাসের সেরা দিন, ↓ = সবচেয়ে কম।"
      right={<span className="text-[12px]">সব মিলিয়ে সেরা: <b className="text-green-700">{WD_BN[bestW]}</b> · কম: <b className="text-red-600">{WD_BN[worstW]}</b></span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-[12px] tabular-nums border-separate" style={{ borderSpacing: 3 }}>
          <thead><tr><th className="text-left dc-muted font-semibold px-1">মাস</th>{WD_ORDER.map((w) => <th key={w} className="dc-muted font-semibold">{WD_BN[w]}</th>)}</tr></thead>
          <tbody>
            {heat.map((x) => (
              <tr key={x.mk}>
                <td className="px-1 font-semibold whitespace-nowrap">{monthLabel(x.mk)}</td>
                {WD_ORDER.map((w) => {
                  const v = x.avg[w]; const a = v == null ? 0 : v / hMax;
                  return (
                    <td key={w} className="text-center rounded-lg py-2" title={v == null ? "" : `${x.cells[w].days} দিন · ${x.cells[w].n} অর্ডার · ${x.cells[w].n ? Math.round((x.cells[w].live / x.cells[w].n) * 100) : 0}% কনফার্ম`}
                      style={{ background: v == null ? "transparent" : `rgba(22,163,74,${0.08 + a * 0.62})`, color: a > 0.6 ? "#fff" : "var(--a-text)", fontWeight: w === x.best ? 800 : 500 }}>
                      {v == null ? "—" : v.toFixed(1)}{w === x.best && v != null ? " ★" : w === x.worst && v != null ? " ↓" : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td className="px-1 font-bold">গড়</td>
              {WD_ORDER.map((w) => <td key={w} className="text-center rounded-lg py-2 font-bold" style={{ background: "var(--a-surface-2)", color: w === bestW ? "#15803d" : w === worstW ? "#dc2626" : "var(--a-text)" }} title={`${all[w].confirm}% কনফার্ম`}>{all[w].avg.toFixed(1)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ───────────────────────────── Breakdown tables ─────────────────────────────

type Row = { name: string; orders: number; live: number; delivered: number; returned: number; cancelled: number; revenue: number; units?: number };
function group(list: O[], key: (o: O) => string): Row[] {
  const m = new Map<string, Row>();
  for (const o of list) {
    const n = key(o); const x = m.get(n) || { name: n, orders: 0, live: 0, delivered: 0, returned: 0, cancelled: 0, revenue: 0 };
    x.orders += 1; if (isLive(o.status)) { x.live += 1; x.revenue += o.total; }
    if (o.status === "delivered") x.delivered += 1; if (o.status === "returned") x.returned += 1; if (o.status === "cancelled") x.cancelled += 1;
    m.set(n, x);
  }
  return Array.from(m.values()).sort((a, b) => b.orders - a.orders);
}

export async function BreakdownSection({ r }: { r: Range }) {
  const [{ orders, hasReason }, items] = await Promise.all([loadOrders(r.histStartMs), loadItems(r.startMs, r.endMs)]);
  const cur = inRange(orders, r.startMs, r.endMs);
  const status = new Map(cur.map((o) => [o.id, o.status]));
  const prod = new Map<string, Row & { units: number }>(); const seen = new Set<string>();
  for (const it of items) {
    const st = status.get(it.order_id); if (!st) continue;
    const name = String(it.product_name || "—");
    const x = prod.get(name) || { name, orders: 0, live: 0, delivered: 0, returned: 0, cancelled: 0, revenue: 0, units: 0 };
    x.units += Number(it.quantity || 0);
    if (isLive(st)) x.revenue += Number(it.unit_price || 0) * Number(it.quantity || 0);
    const key = name + "|" + it.order_id;
    if (!seen.has(key)) { seen.add(key); x.orders += 1; if (isLive(st)) x.live += 1; if (st === "delivered") x.delivered += 1; if (st === "returned") x.returned += 1; if (st === "cancelled") x.cancelled += 1; }
    prod.set(name, x);
  }
  const reasons = new Map<string, number>();
  for (const o of cur) if (o.status === "cancelled") { const t = (o.reason || "কারণ লেখা নেই").replace(/DC-\d+/g, "DC-…").slice(0, 60); reasons.set(t, (reasons.get(t) || 0) + 1); }
  const topReasons = Array.from(reasons.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="অর্ডার সোর্স" hint="কোন সোর্সের অর্ডার বেশি কনফার্ম হয় আর কম ফেরত আসে।"><Table rows={group(cur, (o) => o.source)} nameLabel="Source" /></Section>
        <Section title="প্রোডাক্ট পারফরম্যান্স" hint="এই সময়ে কোন প্রোডাক্ট কতটা বিক্রি, কনফার্ম আর ফেরত।"><Table rows={Array.from(prod.values()).sort((a, b) => b.orders - a.orders).slice(0, 15)} nameLabel="Product" showUnits /></Section>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="কুরিয়ার তুলনা" hint="CarryBee আর Pathao-তে পাঠানো অর্ডার: কতটা ডেলিভারি হলো, কতটা ফেরত এলো। সুইচ: Settings → কুরিয়ার সুইচ।">
          {(() => {
            const rows = group(cur.filter((o) => o.courier === "CarryBee" || o.courier === "Pathao"), (o) => o.courier as string);
            return rows.length ? <Table rows={rows} nameLabel="Courier" /> : <p className="text-sm dc-muted">এই সময়ে কোনো অর্ডার কুরিয়ারে যায়নি।</p>;
          })()}
        </Section>
        <Section title="এলাকা (জেলা)" hint="যেসব জেলায় রিটার্ন বেশি, সেখানে কনফার্মেশন কল আরও সাবধানে করুন।"><Table rows={group(cur, (o) => o.district).slice(0, 12)} nameLabel="District" /></Section>
        <Section title="ক্যানসেলের কারণ" hint={hasReason ? "অর্ডার ক্যানসেল করার সময় যে কারণ লেখা হয়েছে।" : "কারণ দেখতে supabase-migration-cancel-reason.sql একবার রান করুন।"}>
          {topReasons.length === 0 ? <p className="text-sm dc-muted">এই সময়ে কোনো ক্যানসেল নেই।</p> : (
            <ul className="space-y-2 text-[13px]">
              {topReasons.map(([t, n]) => (
                <li key={t}>
                  <div className="flex justify-between gap-2 mb-0.5"><span className="truncate">{t}</span><b className="tabular-nums shrink-0">{n}</b></div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--a-surface-2)" }}><div className="h-full rounded-full" style={{ width: `${(n / topReasons[0][1]) * 100}%`, background: "#dc2626", opacity: 0.7 }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
