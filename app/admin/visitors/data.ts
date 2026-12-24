// app/admin/visitors/data.ts — rows for Admin → Visitor map.
// Visitors: page_visits (one row per browser session, with IP / city / map point and a
// last_seen beat while the tab is open — see app/api/visit). Orders: order_geo (where each
// website order was placed from). City-level only.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";

export type Range = "live" | "today" | "7d" | "30d";
export const LIVE_MS = 3 * 60_000; // a beat comes every minute; 3 min of silence = gone

export type Visit = {
  id: string; created_at: string; last_seen: string | null; path: string | null; last_path: string | null; pages: number;
  ip: string | null; city: string | null; region: string | null; country: string | null; lat: number | null; lng: number | null;
  device: string | null; source: string | null; visitor_id: string | null;
};
export type GeoOrder = {
  order_id: string; order_number: string | null; created_at: string; ip: string | null; city: string | null; region: string | null;
  country: string | null; lat: number | null; lng: number | null; visitor_id: string | null;
  customer_name?: string; status?: string; total?: number; address?: string;
};
export type Place = { key: string; name: string; sub: string; lat: number | null; lng: number | null; visitors: number; live: number; orders: number };

/** 00:00 today in Bangladesh (UTC+6), as a UTC ms timestamp. */
export function bdDayStart(now = Date.now()): number {
  const bd = now + 6 * 3600_000;
  return bd - (bd % 86_400_000) - 6 * 3600_000;
}

export function rangeStart(r: Range, now = Date.now()): number {
  if (r === "live") return now - LIVE_MS;
  if (r === "today") return bdDayStart(now);
  return now - (r === "7d" ? 7 : 30) * 86_400_000;
}

const VISIT_COLS = "id, created_at, last_seen, path, last_path, pages, ip, city, region, country, lat, lng, device, source, visitor_id";

export async function visitorMapData(r: Range) {
  const db = getServerSupabase();
  const now = Date.now();
  const from = new Date(rangeStart(r, now)).toISOString();
  const ordersFrom = new Date(r === "live" ? bdDayStart(now) : rangeStart(r, now)).toISOString();

  let vq = db.from("page_visits").select(VISIT_COLS);
  vq = r === "live" ? vq.gte("last_seen", from).order("last_seen", { ascending: false }) : vq.gte("created_at", from).order("created_at", { ascending: false });
  const [vRes, oRes] = await Promise.all([
    vq.limit(r === "30d" ? 20000 : 8000),
    db.from("order_geo").select("order_id, order_number, created_at, ip, city, region, country, lat, lng, visitor_id").gte("created_at", ordersFrom).order("created_at", { ascending: false }).limit(2000),
  ]);
  const ready = !vRes.error;
  const ordersReady = !oRes.error;
  const visits = ((vRes.data ?? []) as any[]).map((v) => ({ ...v, pages: Number(v.pages) || 1 })) as Visit[];
  const orders = (oRes.data ?? []) as GeoOrder[];

  // Order details for the list (name, status, total, written address).
  const ids = orders.slice(0, 300).map((o) => o.order_id);
  if (ids.length) {
    const { data } = await db.from("orders").select("id, customer_name, status, total, address_line, city, district").in("id", ids);
    const byId = new Map(((data ?? []) as any[]).map((o) => [o.id, o]));
    for (const o of orders) {
      const d = byId.get(o.order_id);
      if (!d) continue;
      o.customer_name = d.customer_name ?? "";
      o.status = d.status;
      o.total = Number(d.total) || 0;
      o.address = [d.address_line, d.city && d.city !== d.district ? d.city : null, d.district].filter(Boolean).join(", ");
    }
  }

  // One map point per city (Vercel gives a city's centre, so a city is one point anyway).
  const places = new Map<string, Place>();
  const placeOf = (x: { city: string | null; region: string | null; country: string | null; lat: number | null; lng: number | null }) => {
    const name = x.city || x.region || (x.country ? `(${x.country})` : "অজানা");
    const key = `${name}|${x.country ?? ""}`;
    let p = places.get(key);
    if (!p) {
      p = { key, name, sub: [x.city ? x.region : null, x.country].filter(Boolean).join(", "), lat: null, lng: null, visitors: 0, live: 0, orders: 0 };
      places.set(key, p);
    }
    if (p.lat == null && x.lat != null && x.lng != null) { p.lat = x.lat; p.lng = x.lng; }
    return p;
  };
  const liveSince = now - LIVE_MS;
  let live = 0;
  for (const v of visits) {
    const p = placeOf(v);
    p.visitors++;
    if (v.last_seen && Date.parse(v.last_seen) >= liveSince) { p.live++; live++; }
  }
  for (const o of orders) placeOf(o).orders++;

  const located = visits.filter((v) => v.lat != null).length;
  return {
    ready, ordersReady, visits, orders, live, located,
    places: Array.from(places.values()).sort((a, b) => b.visitors - a.visitors || b.orders - a.orders),
  };
}
