// GET /api/app/orders?status=&q=&page= — the app's Orders list: the same cards as the web
// (AI address level, call attempts, booked, courier, same device/IP flag, IP city).
import { NextRequest } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { orderSearchFilter } from "@/lib/phone";
import { ipRiskFor } from "@/lib/ip-risk";
import { appMe, deny, json, toAppOrder } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = 25;
const CALL_LIMIT = 3;
const BASE = "id, order_number, customer_name, customer_phone, address_line, area, city, district, total, status, notes, created_at, courier, tracking_id, is_booked, booked_date, client_ip, fbp, order_items(product_name, quantity)";
const OPTIONAL = ["call_attempts", "source", "courier_status", "address_check", "cancel_reason", "courier_note"];
const STATUSES = ["pending", "call_attempt", "booked", "confirmed", "processing", "shipped", "delivered", "cancelled", "returned"];

// Which optional columns exist (migrations run) — checked once per server instance.
let colCache: { at: number; has: Record<string, boolean> } | null = null;
async function optionalColumns(db: ReturnType<typeof getServerSupabase>) {
  if (colCache && Date.now() - colCache.at < 10 * 60_000) return colCache.has;
  const probes = await Promise.all(OPTIONAL.map((c) => db.from("orders").select(c).limit(1)));
  const has = Object.fromEntries(OPTIONAL.map((c, i) => [c, !probes[i].error]));
  colCache = { at: Date.now(), has };
  return has;
}

export async function GET(req: NextRequest) {
  const me = await appMe();
  if (!me) return deny();
  const db = getServerSupabase();
  const sp = req.nextUrl.searchParams;
  const status = STATUSES.includes(sp.get("status") || "") ? sp.get("status")! : "";
  const q = (sp.get("q") || "").trim();
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);

  const has = await optionalColumns(db);
  const cols = BASE + OPTIONAL.filter((c) => has[c]).map((c) => ", " + c).join("");

  const filter = (qb: any, st: string) => {
    qb = qb.is("deleted_at", null);
    if (st === "pending") {
      qb = qb.eq("status", "pending").or(`is_booked.eq.false,booked_date.lte.${today}`);
      if (has.call_attempts) qb = qb.lt("call_attempts", CALL_LIMIT);
    } else if (st === "call_attempt") {
      qb = qb.eq("status", "pending").or(`is_booked.eq.false,booked_date.lte.${today}`);
      qb = has.call_attempts ? qb.gte("call_attempts", CALL_LIMIT) : qb.eq("id", "00000000-0000-0000-0000-000000000000");
    } else if (st === "booked") {
      qb = qb.eq("is_booked", true).eq("status", "pending").or(`booked_date.is.null,booked_date.gt.${today}`);
    } else if (st) qb = qb.eq("status", st);
    if (q) { const f = orderSearchFilter(q); if (f) qb = qb.or(f); }
    return qb;
  };

  let list: any = db.from("orders").select(cols, { count: "exact" });
  if (status === "pending" || status === "call_attempt") list = list.order("is_booked", { ascending: false });
  list = filter(list, status).order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);

  const countFor = (st: string) => filter(db.from("orders").select("id", { count: "exact", head: true }), st);
  const [res, ...counts] = await Promise.all([list, countFor(""), ...["pending", "call_attempt", "confirmed", "shipped"].map(countFor)]);
  if (res.error) return json({ ok: false, error: res.error.message }, 500);
  const raw = (res.data ?? []) as any[];

  const [risk, geo] = raw.length
    ? await Promise.all([
        ipRiskFor(raw),
        db.from("order_geo").select("order_id, city, region").in("order_id", raw.map((o) => o.id)),
      ])
    : [new Map(), { data: [] as any[] }];
  const geoById = new Map(((geo as any).data ?? []).map((g: any) => [g.order_id, g.city || g.region]));

  return json({
    ok: true,
    page,
    total: res.count ?? 0,
    hasMore: page * PAGE < (res.count ?? 0),
    counts: { all: counts[0].count ?? 0, pending: counts[1].count ?? 0, call_attempt: counts[2].count ?? 0, confirmed: counts[3].count ?? 0, shipped: counts[4].count ?? 0 },
    orders: raw.map((o) => toAppOrder(o, { risk: risk.get(o.id) ?? null, ipCity: (geoById.get(o.id) as string) ?? null })),
  });
}
