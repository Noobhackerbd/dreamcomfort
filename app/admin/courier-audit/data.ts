// app/admin/courier-audit/data.ts — Admin → কুরিয়ার হিসাব.
// Puts our delivered / returned orders next to the courier invoice lines the owner uploaded
// (courier_invoice_lines) and finds: delivered orders not paid yet, short collections, payout
// or fee arithmetic that doesn't add up, unusual charges, return fees on delivered parcels,
// and returned parcels the courier hasn't handed back.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";

const DAY = 86_400_000;
const BD = 6 * 3600_000;
export const bdDay = (ms: number) => new Date(ms + BD).toISOString().slice(0, 10);
const bdDayStart = (now = Date.now()) => { const b = now + BD; return b - (b % DAY) - BD; };

export type CourierKey = "pathao" | "carrybee";
export const courierKey = (c: string | null | undefined): CourierKey | null => {
  const s = String(c || "").toLowerCase();
  return s.includes("pathao") ? "pathao" : s.includes("carry") ? "carrybee" : null;
};

type Line = {
  id: number; courier: string; consignment: string; line_type: string; line_date: string | null; order_number: string | null;
  order_id: string | null; phone: string | null; collectable: number; collected: number; delivery_fee: number; cod_fee: number;
  discount: number; promo: number; additional: number; compensation: number; adjustment: number; final_fee: number; payout: number;
  weight: number | null; invoice_file: string | null;
};
type Ord = {
  id: string; order_number: string; customer_name: string | null; customer_phone: string | null; total: number; status: string;
  courier: string | null; tracking_id: string | null; courier_status: string | null; courier_status_at: string | null;
  created_at: string; returned_at?: string | null; return_received_at?: string | null;
};

export type Problem = {
  kind: string; title: string; detail: string; severity: "red" | "amber" | "blue";
  amount: number; orderId: string | null; orderNumber: string | null; consignment: string; courier: string; date: string | null;
};
export type UnpaidRow = { id: string; no: string; name: string; total: number; courier: CourierKey; tracking: string; deliveredAt: string; days: number };
export type ReturnRow = { id: string; no: string; name: string; total: number; courier: CourierKey | null; tracking: string; returnedAt: string; received: boolean; receivedAt: string | null; days: number; fee: number };
export type DayRow = { d: string; delivered: number; amount: number; paidCount: number; payout: number; fees: number; unpaidCount: number; unpaidAmount: number };

const DELIVERY = new Set(["delivery", "partial_delivery", "exchange"]);
const RETURNISH = new Set(["return", "paid_return", "returned_to_merchant", "return_fee"]);
const n = (v: any) => Number(v) || 0;
const phone10 = (p: string | null | undefined) => String(p || "").replace(/\D/g, "").slice(-10);

async function pageAll<T>(q: (a: number, b: number) => any, cap = 20000): Promise<{ rows: T[]; error: any }> {
  const rows: T[] = [];
  for (let a = 0; a < cap; a += 1000) {
    const { data, error } = await q(a, a + 999);
    if (error) return { rows, error };
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return { rows, error: null };
}

/** Start of a Bangladesh day "YYYY-MM-DD" as UTC ms. */
export const bdDayMs = (d: string) => Date.parse(`${d}T00:00:00+06:00`);
export const todayStartMs = () => bdDayStart();

/** The oldest uploaded invoice line (for "সব সময়"). */
export async function firstInvoiceDate(courier?: CourierKey): Promise<number | null> {
  let q = getServerSupabase().from("courier_invoice_lines").select("line_date").not("line_date", "is", null);
  if (courier) q = q.eq("courier", courier);
  const { data } = await q.order("line_date", { ascending: true }).limit(1);
  const d = (data as any)?.[0]?.line_date;
  return d ? Date.parse(d) : null;
}

export async function auditData(range: { from: number; to: number }, only: CourierKey | "all") {
  const db = getServerSupabase();
  const now = Date.now();
  const from = range.from;
  const to = Math.min(range.to, now + DAY);

  // Invoice lines around the window (payments come after delivery; return fees can be late).
  const lres = await pageAll<Line>((a, b) => db.from("courier_invoice_lines").select("*").gte("line_date", new Date(from - 20 * DAY).toISOString()).lte("line_date", new Date(to + 60 * DAY).toISOString()).order("line_date", { ascending: true }).range(a, b), 40000);
  if (lres.error) return { ready: false as const, error: String(lres.error.message || lres.error) };
  const lines = lres.rows.map((l) => ({ ...l, collectable: n(l.collectable), collected: n(l.collected), delivery_fee: n(l.delivery_fee), cod_fee: n(l.cod_fee), discount: n(l.discount), promo: n(l.promo), additional: n(l.additional), compensation: n(l.compensation), adjustment: n(l.adjustment), final_fee: n(l.final_fee), payout: n(l.payout) }));
  const useLine = (l: Line) => only === "all" || l.courier === only;

  // When each courier's uploaded invoices start (orders delivered before that aren't checked).
  const starts: Record<CourierKey, number | null> = { pathao: null, carrybee: null };
  for (const c of ["pathao", "carrybee"] as CourierKey[]) {
    const { data } = await db.from("courier_invoice_lines").select("line_date").eq("courier", c).not("line_date", "is", null).order("line_date", { ascending: true }).limit(1);
    const d = (data as any)?.[0]?.line_date;
    starts[c] = d ? Date.parse(d) - 3 * DAY : null;
  }

  // Our delivered + returned courier orders that could fall in the window.
  const cols = "id, order_number, customer_name, customer_phone, total, status, courier, tracking_id, courier_status, courier_status_at, created_at, returned_at, return_received_at";
  let ores = await pageAll<Ord>((a, b) => db.from("orders").select(cols).in("status", ["delivered", "returned"]).gte("created_at", new Date(from - 45 * DAY).toISOString()).lte("created_at", new Date(to).toISOString()).is("deleted_at", null).order("created_at", { ascending: true }).range(a, b));
  if (ores.error) ores = await pageAll<Ord>((a, b) => db.from("orders").select(cols.replace(", returned_at, return_received_at", "")).in("status", ["delivered", "returned"]).gte("created_at", new Date(from - 45 * DAY).toISOString()).order("created_at", { ascending: true }).range(a, b));
  const orders = ores.rows.filter((o) => courierKey(o.courier) && (only === "all" || courierKey(o.courier) === only)).map((o) => ({ ...o, total: n(o.total) }));
  const byId = new Map(orders.map((o) => [o.id, o]));

  // When each order turned delivered (timeline), else the courier status time.
  const deliveredAt = new Map<string, number>();
  const delivered = orders.filter((o) => o.status === "delivered");
  const chunks: string[][] = [];
  for (let i = 0; i < delivered.length; i += 150) chunks.push(delivered.slice(i, i + 150).map((o) => o.id));
  for (let i = 0; i < chunks.length; i += 8) { // 8 at a time: long ranges stay fast
    const res = await Promise.all(chunks.slice(i, i + 8).map((ids) => db.from("order_activity").select("order_id, created_at").eq("action", "status").eq("detail->>to", "delivered").in("order_id", ids)));
    for (const { data } of res) for (const a of (data ?? []) as any[]) { const t = Date.parse(a.created_at); if (!deliveredAt.has(a.order_id) || t > deliveredAt.get(a.order_id)!) deliveredAt.set(a.order_id, t); }
  }

  const linesByCons = new Map<string, Line[]>();
  const linesByOrder = new Map<string, Line[]>();
  for (const l of lines) {
    (linesByCons.get(l.consignment) ?? linesByCons.set(l.consignment, []).get(l.consignment)!).push(l);
    if (l.order_id) (linesByOrder.get(l.order_id) ?? linesByOrder.set(l.order_id, []).get(l.order_id)!).push(l);
  }
  const linesOf = (o: Ord) => {
    const a = (o.tracking_id && linesByCons.get(o.tracking_id)) || [];
    const b = linesByOrder.get(o.id) || [];
    return Array.from(new Set([...a, ...b]));
  };
  // A delivery paid before the window still counts as paid: look it up directly.
  const deliveredInWindow = delivered.map((o) => {
    const t = deliveredAt.get(o.id) ?? (o.courier_status === "delivered" && o.courier_status_at ? Date.parse(o.courier_status_at) : Date.parse(o.created_at));
    return { o, t };
  }).filter((x) => x.t >= from && x.t < to);
  const missing = deliveredInWindow.filter(({ o }) => !linesOf(o).some((l) => DELIVERY.has(l.line_type)) && o.tracking_id).map(({ o }) => o.tracking_id!);
  for (let i = 0; i < missing.length; i += 200) {
    const { data } = await db.from("courier_invoice_lines").select("*").in("consignment", missing.slice(i, i + 200));
    for (const l of (data ?? []) as Line[]) {
      const ll = { ...l, collected: n(l.collected), final_fee: n(l.final_fee), payout: n(l.payout) } as Line;
      (linesByCons.get(ll.consignment) ?? linesByCons.set(ll.consignment, []).get(ll.consignment)!).push(ll);
    }
  }

  // ---------------------------------------------------------------- daily + unpaid
  const dayMap = new Map<string, DayRow>();
  for (let t = from; t < Math.min(to, now + 1); t += DAY) dayMap.set(bdDay(t), { d: bdDay(t), delivered: 0, amount: 0, paidCount: 0, payout: 0, fees: 0, unpaidCount: 0, unpaidAmount: 0 });
  const unpaid: UnpaidRow[] = [];
  let notChecked = 0;
  for (const { o, t } of deliveredInWindow) {
    const row = dayMap.get(bdDay(t));
    if (!row) continue;
    const c = courierKey(o.courier)!;
    row.delivered++; row.amount += o.total;
    const dl = linesOf(o).filter((l) => DELIVERY.has(l.line_type));
    if (dl.length) {
      row.paidCount++;
      row.payout += dl.reduce((s, l) => s + l.payout, 0);
      row.fees += dl.reduce((s, l) => s + l.final_fee, 0);
    } else if (starts[c] != null && t >= starts[c]!) {
      row.unpaidCount++; row.unpaidAmount += o.total;
      unpaid.push({ id: o.id, no: o.order_number, name: o.customer_name ?? "", total: o.total, courier: c, tracking: o.tracking_id ?? "", deliveredAt: new Date(t).toISOString(), days: Math.floor((now - t) / DAY) });
    } else notChecked++;
  }
  unpaid.sort((a, b) => b.days - a.days);

  // ---------------------------------------------------------------- problems
  const inWin = lines.filter((l) => useLine(l) && l.line_date && Date.parse(l.line_date) >= from && Date.parse(l.line_date) < to);
  // Orders behind those lines that weren't loaded above.
  const need = Array.from(new Set(inWin.map((l) => l.order_id).filter((x): x is string => !!x && !byId.has(x))));
  for (let i = 0; i < need.length; i += 200) {
    const { data } = await db.from("orders").select(cols).in("id", need.slice(i, i + 200));
    for (const o of (data ?? []) as Ord[]) byId.set(o.id, { ...o, total: n(o.total) });
  }
  // Usual delivery charges per courier (anything above them is flagged).
  const usual: Record<string, number> = {};
  for (const c of ["pathao", "carrybee"]) {
    const fees = lines.filter((l) => l.courier === c && DELIVERY.has(l.line_type) && l.delivery_fee > 0).map((l) => l.delivery_fee);
    if (fees.length < 5) continue;
    const cnt = new Map<number, number>(); for (const f of fees) cnt.set(f, (cnt.get(f) || 0) + 1);
    const sorted = Array.from(cnt.entries()).sort((a, b) => b[1] - a[1]);
    let covered = 0; let max = 0;
    for (const [f, k] of sorted) { if (covered / fees.length >= 0.9) break; covered += k; max = Math.max(max, f); }
    usual[c] = max;
  }

  const problems: Problem[] = [];
  const add = (l: Line, kind: string, title: string, detail: string, severity: Problem["severity"], amount: number) =>
    problems.push({ kind, title, detail, severity, amount: Math.round(amount * 100) / 100, orderId: l.order_id, orderNumber: (l.order_id && byId.get(l.order_id)?.order_number) || l.order_number, consignment: l.consignment, courier: l.courier, date: l.line_date });
  const deliveredCount = new Map<string, number>();
  for (const l of inWin) if (DELIVERY.has(l.line_type) && l.collected > 0) deliveredCount.set(l.consignment, (deliveredCount.get(l.consignment) || 0) + 1);

  for (const l of inWin) {
    const o = l.order_id ? byId.get(l.order_id) : undefined;
    const isDel = DELIVERY.has(l.line_type);
    if (l.line_type === "insta_fee") continue;
    if (!o && l.line_type !== "lost") { add(l, "not_found", "অর্ডারটা আমাদের সিস্টেমে নেই", `${l.order_number || "অর্ডার নং নেই"} · কুরিয়ার টাকা ${l.collected}`, "blue", 0); }
    // Money: payout must equal collected − fee (+ compensation / adjustment).
    const expect = l.collected - l.final_fee + l.compensation + l.adjustment;
    if (l.payout < expect - 0.6) add(l, "payout_short", "পেআউট হিসাবের চেয়ে কম", `কালেক্ট ${l.collected} − চার্জ ${l.final_fee} = ${expect.toFixed(2)}, দিয়েছে ${l.payout}`, "red", expect - l.payout);
    if (l.delivery_fee > 0) {
      const fee = l.delivery_fee + l.cod_fee - l.discount - l.promo + l.additional;
      if (Math.abs(fee - l.final_fee) > 0.6) add(l, "fee_math", "চার্জের যোগফল মেলে না", `ডেলিভারি ${l.delivery_fee} + COD ${l.cod_fee} − ছাড় ${l.discount + l.promo}${l.additional ? ` + বাড়তি ${l.additional}` : ""} = ${fee.toFixed(2)}, কেটেছে ${l.final_fee}`, "red", Math.max(0, l.final_fee - fee));
    }
    if (l.additional > 0) add(l, "extra_charge", "বাড়তি চার্জ কেটেছে", `Additional charge ${l.additional}${l.weight ? ` · ওজন ${l.weight} কেজি` : ""}`, "amber", l.additional);
    if (isDel && usual[l.courier] && l.delivery_fee > usual[l.courier] + 0.5) add(l, "high_fee", "ডেলিভারি চার্জ স্বাভাবিকের চেয়ে বেশি", `${l.delivery_fee} (সাধারণত সর্বোচ্চ ${usual[l.courier]})${l.weight ? ` · ওজন ${l.weight} কেজি` : ""}`, "amber", l.delivery_fee - usual[l.courier]);
    if (o && isDel) {
      if (l.collected > 0 && l.collected < o.total - 1) add(l, "short", "কম টাকা তুলেছে", `অর্ডার ${o.total}, কুরিয়ার তুলেছে ${l.collected}`, "red", o.total - l.collected);
      if (l.collectable > 0 && Math.abs(l.collectable - o.total) > 1) add(l, "collectable", "কুরিয়ারের কাছে টাকার অঙ্ক আলাদা", `অর্ডার ${o.total}, কুরিয়ারে ${l.collectable}`, "amber", Math.abs(o.total - l.collectable));
      if (l.collected > 0 && o.status !== "delivered") add(l, "status", "কুরিয়ারে ডেলিভারড, আমাদের সিস্টেমে না", `আমাদের স্ট্যাটাস: ${o.status}`, "blue", 0);
      if (l.phone && o.customer_phone && phone10(l.phone) !== phone10(o.customer_phone)) add(l, "phone", "ফোন নম্বর মেলে না", `কুরিয়ারে …${phone10(l.phone).slice(-4)}, অর্ডারে …${phone10(o.customer_phone).slice(-4)}`, "amber", 0);
    }
    if (o && RETURNISH.has(l.line_type) && l.final_fee > 0 && o.status === "delivered") {
      const refunded = (linesByCons.get(l.consignment) || []).some((x) => x !== l && x.payout > 0 && x.final_fee === 0 && !DELIVERY.has(x.line_type));
      if (!refunded) add(l, "return_on_delivered", "ডেলিভারড পার্সেলে রিটার্ন চার্জ", `রিটার্ন চার্জ ${l.final_fee} কেটেছে, কিন্তু অর্ডার ডেলিভারড`, "red", l.final_fee);
    }
  }
  for (const [c, k] of deliveredCount) if (k > 1) {
    const l = inWin.find((x) => x.consignment === c && DELIVERY.has(x.line_type))!;
    add(l, "duplicate", "একই পার্সেলের টাকা একাধিকবার", `${k}টা ডেলিভারি লাইন`, "blue", 0);
  }
  const order = { red: 0, amber: 1, blue: 2 };
  problems.sort((a, b) => order[a.severity] - order[b.severity] || b.amount - a.amount);

  // ---------------------------------------------------------------- returns
  const returns: ReturnRow[] = orders.filter((o) => o.status === "returned").map((o) => {
    const t = o.returned_at ? Date.parse(o.returned_at) : (o.courier_status_at ? Date.parse(o.courier_status_at) : Date.parse(o.created_at));
    const fee = linesOf(o).filter((l) => RETURNISH.has(l.line_type)).reduce((s, l) => s + l.final_fee - Math.max(0, l.payout), 0);
    return {
      id: o.id, no: o.order_number, name: o.customer_name ?? "", total: o.total, courier: courierKey(o.courier), tracking: o.tracking_id ?? "",
      returnedAt: new Date(t).toISOString(), received: !!o.return_received_at, receivedAt: o.return_received_at ?? null,
      days: Math.floor((now - t) / DAY), fee: Math.max(0, Math.round(fee * 100) / 100),
    };
  }).filter((r) => Date.parse(r.returnedAt) >= from && Date.parse(r.returnedAt) < to).sort((a, b) => Number(a.received) - Number(b.received) || b.days - a.days);

  // ---------------------------------------------------------------- totals
  const winLines = inWin;
  const sum = (f: (l: Line) => number, p: (l: Line) => boolean = () => true) => Math.round(winLines.filter(p).reduce((s, l) => s + f(l), 0) * 100) / 100;
  const dayRows = Array.from(dayMap.values());
  const kpi = {
    delivered: dayRows.reduce((s, d) => s + d.delivered, 0),
    deliveredAmount: dayRows.reduce((s, d) => s + d.amount, 0),
    paidOut: sum((l) => l.payout),
    collected: sum((l) => l.collected),
    fees: sum((l) => l.final_fee, (l) => l.line_type !== "insta_fee"),
    instaFees: sum((l) => l.final_fee, (l) => l.line_type === "insta_fee"),
    returnFees: sum((l) => Math.max(0, l.final_fee - Math.max(0, l.payout)), (l) => RETURNISH.has(l.line_type)),
    unpaidCount: unpaid.length,
    unpaidAmount: unpaid.reduce((s, u) => s + u.total, 0),
    overdue: unpaid.filter((u) => u.days > (u.courier === "pathao" ? 4 : 10)).length,
    problems: problems.filter((p) => p.severity !== "blue").length,
    atStake: Math.round(problems.reduce((s, p) => s + (p.severity === "red" ? p.amount : 0), 0) * 100) / 100,
    returnsWaiting: returns.filter((r) => !r.received && r.days > 7).length,
    notChecked,
  };

  // Uploaded files (all time).
  const fres = await pageAll<any>((a, b) => {
    let q = db.from("courier_invoice_lines").select("invoice_file, courier, payout, uploaded_at, line_date");
    if (only !== "all") q = q.eq("courier", only);
    return q.order("uploaded_at", { ascending: false }).range(a, b);
  }, 60000);
  const files = new Map<string, { file: string; courier: Set<string>; lines: number; payout: number; uploaded: string; first: string | null; last: string | null }>();
  for (const r of fres.rows) {
    const k = r.invoice_file || "—";
    const f = files.get(k) ?? files.set(k, { file: k, courier: new Set(), lines: 0, payout: 0, uploaded: r.uploaded_at, first: null, last: null }).get(k)!;
    f.courier.add(r.courier); f.lines++; f.payout += n(r.payout);
    if (r.line_date) { if (!f.first || r.line_date < f.first) f.first = r.line_date; if (!f.last || r.line_date > f.last) f.last = r.line_date; }
  }

  return {
    ready: true as const,
    kpi,
    days: dayRows.reverse(),
    unpaid,
    problems: problems.slice(0, 600),
    problemCount: problems.length,
    returns,
    files: Array.from(files.values()).map((f) => ({ ...f, courier: Array.from(f.courier), payout: Math.round(f.payout * 100) / 100 })),
    starts: { pathao: starts.pathao ? new Date(starts.pathao + 3 * DAY).toISOString() : null, carrybee: starts.carrybee ? new Date(starts.carrybee + 3 * DAY).toISOString() : null },
    usual,
  };
}
