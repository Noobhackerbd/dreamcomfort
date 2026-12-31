// lib/order-risk-train.ts — re-fit the return-risk model (lib/order-risk.ts) on our own
// finished orders. Run monthly by /api/cron/order-risk and from Admin → রিটার্ন ঝুঁকি.
//
// 1. Every delivered/returned order from the last 180 days whose number has a saved
//    courier check. The check is often newer than the order, so this order's own result
//    (and later results of the same number) are taken back out of the courier score.
// 2. Products whose own return rate is clearly above average become "hiProduct".
// 3. Accuracy: fitted on everything but the last 30 days, tested on those 30 days.
// 4. The model saved is fitted on all of it. A fit on too few orders, or one that ranks
//    returns worse than the model in use, is not saved.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import { saveSetting, getRiskModel } from "@/lib/settings";
import { riskFeatures, FEATURES, type RiskInput, type RiskModel } from "@/lib/order-risk";

type Row = { input: RiskInput; y: number; at: string; productId: string | null };
const KEYS = Object.keys(FEATURES);
const COURIER_KEYS = ["noHist", "r_lt50", "r_50_69", "r_70_84", "r_85_94", "pathaoLow", "steadLow"];
const core = (p: string) => String(p || "").replace(/[০-৯]/g, (c) => String("০১২৩৪৫৬৭৮৯".indexOf(c))).replace(/\D/g, "").slice(-10);

async function all(table: string, select: string, filter?: (q: any) => any): Promise<any[]> {
  const db = getServerSupabase();
  let out: any[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(select).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out = out.concat(data ?? []);
    if (!data || data.length < 1000) break;
  }
  return out;
}

function fit(rows: { f: Record<string, number>; y: number }[], keys: string[], l2 = 1, epochs = 2500, lr = 0.6) {
  const K = keys.length, n = rows.length;
  const X = rows.map((r) => keys.map((k) => r.f[k] || 0));
  const w = new Array(K).fill(0);
  let b = 0;
  for (let e = 0; e < epochs; e++) {
    const g = new Array(K).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      for (let j = 0; j < K; j++) z += w[j] * X[i][j];
      const d = 1 / (1 + Math.exp(-z)) - rows[i].y;
      gb += d;
      for (let j = 0; j < K; j++) g[j] += d * X[i][j];
    }
    for (let j = 0; j < K; j++) w[j] -= lr * (g[j] / n + (l2 * w[j]) / n);
    b -= (lr * gb) / n;
  }
  return { b, w: Object.fromEntries(keys.map((k, j) => [k, Math.round(w[j] * 1000) / 1000])) as Record<string, number> };
}

const prob = (m: { b: number; w: Record<string, number> }, f: Record<string, number>) => {
  let z = m.b;
  for (const k in f) if (f[k] && m.w[k] != null) z += m.w[k];
  return 1 / (1 + Math.exp(-z));
};
function auc(ps: [number, number][]) {
  const s = [...ps].sort((a, b) => a[0] - b[0]);
  let pos = 0, neg = 0, sum = 0;
  s.forEach((v, i) => { if (v[1]) { pos++; sum += i + 1; } else neg++; });
  return pos && neg ? (sum - (pos * (pos + 1)) / 2) / (pos * neg) : 0.5;
}
const TIERS: [string, number, number][] = [["safe", 0, 0.08], ["normal", 0.08, 0.15], ["caution", 0.15, 0.25], ["risky", 0.25, 1.01]];

export async function trainRiskModel(): Promise<{ ok: boolean; saved: boolean; message: string; stats?: any }> {
  const since = new Date(Date.now() - 200 * 864e5).toISOString();
  const orders = await all("orders",
    "id, status, source, is_manual, customer_phone, area, city, district, address_line, address_check, call_attempts, created_at, updated_at, returned_at, courier_status_at, client_user_agent, order_items(product_id, product_name)",
    (q) => q.is("deleted_at", null).gte("created_at", since));
  const cache = new Map((await all("courier_ratio_cache", "phone, checked_at, data")).map((c) => [core(c.phone), c]));

  const byPhone = new Map<string, any[]>();
  for (const o of orders) { const k = core(o.customer_phone); (byPhone.get(k) ?? byPhone.set(k, []).get(k)!).push(o); }
  const end = (x: any) => Date.parse(x.returned_at || x.courier_status_at || x.updated_at || x.created_at);
  const fin = (x: any) => x.status === "delivered" || x.status === "returned";
  const trainFrom = new Date(Date.now() - 180 * 864e5).toISOString();
  const trainTo = new Date(Date.now() - 7 * 864e5).toISOString();

  const rows: Row[] = [];
  for (const o of orders) {
    if (!fin(o) || o.created_at < trainFrom || o.created_at > trainTo) continue;
    const ph = core(o.customer_phone);
    const c: any = cache.get(ph);
    if (!c?.data) continue;
    let t = Number(c.data.total) || 0, s = Number(c.data.success) || 0;
    const chk = Date.parse(c.checked_at);
    for (const x of byPhone.get(ph) ?? []) {
      if (fin(x) && x.created_at >= o.created_at && end(x) <= chk) { t--; if (x.status === "delivered") s--; }
    }
    t = Math.max(0, t); s = Math.max(0, Math.min(s, t));
    const T = Date.parse(o.created_at);
    const dup = (byPhone.get(ph) ?? []).filter((x) => x.id !== o.id && x.status !== "cancelled" && Math.abs(Date.parse(x.created_at) - T) <= 3 * 864e5).length;
    const it = (o.order_items ?? [])[0];
    rows.push({
      y: o.status === "returned" ? 1 : 0, at: o.created_at, productId: it?.product_id ?? null,
      input: {
        courierRatio: { ...c.data, total: t, success: s }, addressLevel: o.address_check?.level ?? null,
        addressText: [o.address_line, o.area, o.city, o.district].filter(Boolean).join(", "),
        dupCount: dup, callAttempts: Number(o.call_attempts) || 0, source: o.source, isManual: !!o.is_manual,
        createdAt: o.created_at, productId: it?.product_id ?? null, productName: it?.product_name ?? null, userAgent: o.client_user_agent,
      },
    });
  }
  if (rows.length < 800) {
    const cur = await getRiskModel();
    await saveSetting("order_risk_model", { model: cur, stats: { kept: true, n: rows.length, fittedAt: cur.fittedAt, checkedAt: new Date().toISOString() } });
    return { ok: true, saved: false, message: `Only ${rows.length} finished orders with a courier check — kept the model in use.` };
  }

  // Products that come back more than most.
  const base = rows.reduce((s, r) => s + r.y, 0) / rows.length;
  const per = new Map<string, { n: number; r: number }>();
  for (const r of rows) if (r.productId) { const v = per.get(r.productId) ?? { n: 0, r: 0 }; v.n++; v.r += r.y; per.set(r.productId, v); }
  const hiProducts = Array.from(per.entries()).filter(([, v]) => v.n >= 40 && (v.r + 20 * base) / (v.n + 20) >= base + 0.03).map(([id]) => id);
  const shell: RiskModel = { v: 1, b: 0, w: {}, hiProducts, hiProductRx: null, avgCourier: 0 };
  const data = rows.map((r) => ({ f: riskFeatures(r.input, shell).f, y: r.y, at: r.at, checked: true }));

  // Accuracy on the last 30 days, from a fit that never saw them.
  const cut = new Date(Date.parse(trainTo) - 30 * 864e5).toISOString();
  const tr = data.filter((d) => d.at < cut), te = data.filter((d) => d.at >= cut);
  const mTest = fit(tr, KEYS);
  const testAuc = auc(te.map((d) => [prob(mTest, d.f), d.y]));
  const current = await getRiskModel();
  const currentAuc = auc(te.map((d) => [prob(current, riskFeatures(rows[data.indexOf(d)].input, current).f), d.y]));
  const tiers = TIERS.map(([tier, a, z]) => {
    const g = te.filter((d) => { const p = prob(mTest, d.f); return p >= a && p < z; });
    return { tier, n: g.length, actual: g.length ? g.reduce((s, d) => s + d.y, 0) / g.length : null, predicted: g.length ? g.reduce((s, d) => s + prob(mTest, d.f), 0) / g.length : null };
  });

  const m = fit(data, KEYS);
  const avgCourier = data.reduce((s, d) => s + COURIER_KEYS.reduce((t, k) => t + (d.f[k] ? m.w[k] : 0), 0), 0) / data.length;
  const model: RiskModel = { v: 1, b: Math.round(m.b * 1000) / 1000, w: m.w, hiProducts, hiProductRx: null, avgCourier: Math.round(avgCourier * 1000) / 1000, fittedAt: new Date().toISOString(), n: data.length };
  const stats = {
    fittedAt: model.fittedAt, n: data.length, baseRate: base, testN: te.length,
    testFrom: cut.slice(0, 10), testTo: trainTo.slice(0, 10),
    checkedAt: new Date().toISOString(),
    auc: Math.round(testAuc * 1000) / 1000, currentAuc: Math.round(currentAuc * 1000) / 1000, tiers, hiProducts: hiProducts.length,
  };
  // Never swap in a model that ranks the latest orders worse than the one in use.
  if (testAuc + 0.005 < currentAuc) {
    await saveSetting("order_risk_model", { model: current, stats: { ...stats, kept: true, fittedAt: current.fittedAt, checkedAt: new Date().toISOString() } });
    return { ok: true, saved: false, message: `New fit ranked the last 30 days worse (${stats.auc} vs ${stats.currentAuc}) — kept the model in use.`, stats };
  }
  await saveSetting("order_risk_model", { model, stats });
  return { ok: true, saved: true, message: `Fitted on ${data.length} orders · last-30-days AUC ${stats.auc}.`, stats };
}
