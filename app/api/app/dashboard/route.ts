// GET /api/app/dashboard?range=today|7d|30d — the app's Home screen in one call.
import { NextRequest } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { getNotifications } from "@/lib/admin-notifications";
import { shippedOn, bdToday } from "@/app/admin/shipping/data";
import { appMe, bdTodayStartIso, deny, json, toAppOrder } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
const LIST_COLS = "id, order_number, customer_name, customer_phone, address_line, area, city, district, total, status, created_at, courier, tracking_id, is_booked, booked_date, order_items(product_name, quantity)";

export async function GET(req: NextRequest) {
  const me = await appMe();
  if (!me) return deny();
  const db = getServerSupabase();
  const range = (["today", "7d", "30d"].includes(req.nextUrl.searchParams.get("range") || "") ? req.nextUrl.searchParams.get("range") : "today") as "today" | "7d" | "30d";
  const todayStart = Date.parse(bdTodayStartIso());
  const from = range === "today" ? todayStart : todayStart - (range === "7d" ? 6 : 29) * DAY;
  const prevFrom = from - (range === "today" ? DAY : (range === "7d" ? 7 : 30) * DAY);
  const since30 = new Date(todayStart - 29 * DAY).toISOString();

  const [cur, prev, pend, conf, ret30, latest, notif, shipped] = await Promise.all([
    db.from("orders").select("total, status, created_at").gte("created_at", new Date(from).toISOString()).is("deleted_at", null).limit(20000),
    db.from("orders").select("id", { count: "exact", head: true }).gte("created_at", new Date(prevFrom).toISOString()).lt("created_at", new Date(from).toISOString()).is("deleted_at", null),
    db.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending").is("deleted_at", null),
    db.from("orders").select("id", { count: "exact", head: true }).in("status", ["confirmed", "processing"]).is("deleted_at", null),
    db.from("orders").select("status").in("status", ["delivered", "returned"]).gte("created_at", since30).is("deleted_at", null).limit(20000),
    db.from("orders").select(LIST_COLS).is("deleted_at", null).order("created_at", { ascending: false }).limit(5),
    getNotifications(),
    shippedOn(bdToday(), 1).catch(() => ({ rows: [] as any[] })),
  ]);

  const rows = (cur.data ?? []) as any[];
  const live = rows.filter((o) => o.status !== "cancelled");
  const decided = rows.filter((o) => o.status !== "pending");
  const confirmed = decided.filter((o) => o.status !== "cancelled");
  // Bars: 2-hour slots today, one bar per day otherwise.
  const slots = range === "today" ? 12 : range === "7d" ? 7 : 30;
  const width = range === "today" ? 2 * 3600_000 : DAY;
  const bars = Array.from({ length: slots }, () => 0);
  for (const o of rows) {
    const i = Math.floor((Date.parse(o.created_at) - from) / width);
    if (i >= 0 && i < slots) bars[i]++;
  }
  const r30 = (ret30.data ?? []) as any[];
  const returned = r30.filter((o) => o.status === "returned").length;
  const prevN = prev.count ?? 0;

  return json({
    ok: true,
    range,
    orders: rows.length,
    change: prevN ? Math.round(((rows.length - prevN) / prevN) * 100) : null,
    revenue: Math.round(live.reduce((s, o) => s + Number(o.total || 0), 0)),
    confirmRate: decided.length ? Math.round((confirmed.length / decided.length) * 100) : null,
    bars,
    pending: pend.count ?? 0,
    confirmed: conf.count ?? 0,
    shippedToday: (shipped as any).rows?.length ?? 0,
    returnRate30: r30.length ? Math.round((returned / r30.length) * 100) : null,
    attention: {
      unshippedLate: notif.unshippedLate,
      bookedDue: notif.booked.length,
      noEntry: me.role === "owner" ? notif.noEntry : 0,
      returnsWaiting: me.role === "owner" ? notif.returnsWaiting : 0,
      abandoned: notif.abandoned,
      support: me.role === "owner" ? notif.support : 0,
    },
    latest: ((latest.data ?? []) as any[]).map((o) => toAppOrder(o)),
    user: { name: me.name, role: me.role },
  });
}
