// lib/ip-risk.ts — "this order came from the same device / IP as other orders".
//
// Website orders save the buyer's IP (client_ip) and browser id (fbp, the _fbp cookie the
// site sets on the first visit). For the orders on screen we look for OTHER orders with:
//   • the same browser id  → "same device" (strong: one phone/browser), last 180 days;
//   • the same IP          → "same IP" (weaker: mobile data shares one IP between many
//                            people in Bangladesh), only within 3 days of this order.
// Then we count how those orders ended. Any return → red "risk"; 2+ other orders or a
// different phone number → amber "repeat". A normal repeat buyer (same phone, delivered)
// is not flagged. Messenger / manual orders have no IP and are never flagged.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";

export type IpRisk = {
  level: "risk" | "repeat";
  device: number;    // other orders from the same browser
  ip: number;        // other orders from the same IP (not the same browser)
  returned: number;
  cancelled: number;
  delivered: number;
  phones: number;    // other phone numbers among them
  list: string[];    // "DC-123 · returned" …
  q: string;         // order search for all of them
};

type Row = { id: string; customer_phone: string; created_at: string; client_ip?: string | null; fbp?: string | null };

const IP_WINDOW_MS = 3 * 86_400_000;
const DEVICE_DAYS = 180;
const core = (p: string) => String(p || "").replace(/\D/g, "").slice(-10);
const quote = (v: string) => `"${v.replace(/["\\]/g, "")}"`;

export async function ipRiskFor(rows: Row[]): Promise<Map<string, IpRisk>> {
  const out = new Map<string, IpRisk>();
  const ips = Array.from(new Set(rows.map((r) => r.client_ip).filter((v): v is string => !!v && v.length < 64)));
  const fbps = Array.from(new Set(rows.map((r) => r.fbp).filter((v): v is string => !!v && v.length < 120)));
  if (!ips.length && !fbps.length) return out;

  const ors: string[] = [];
  if (ips.length) ors.push(`client_ip.in.(${ips.map(quote).join(",")})`);
  if (fbps.length) ors.push(`fbp.in.(${fbps.map(quote).join(",")})`);
  const since = new Date(Date.now() - DEVICE_DAYS * 86_400_000).toISOString();
  const { data, error } = await getServerSupabase()
    .from("orders")
    .select("id, order_number, status, customer_phone, client_ip, fbp, created_at")
    .or(ors.join(","))
    .gte("created_at", since)
    .limit(5000);
  if (error || !data) return out;
  const hist = data as any[];

  for (const r of rows) {
    if (!r.client_ip && !r.fbp) continue;
    const t = Date.parse(r.created_at);
    const seen = new Set<string>();
    let device = 0, ip = 0, returned = 0, cancelled = 0, delivered = 0;
    const phones = new Set<string>();
    const list: string[] = [];
    for (const h of hist) {
      if (h.id === r.id || seen.has(h.id)) continue;
      const sameDevice = !!r.fbp && h.fbp === r.fbp;
      const sameIp = !sameDevice && !!r.client_ip && h.client_ip === r.client_ip && Math.abs(Date.parse(h.created_at) - t) <= IP_WINDOW_MS;
      if (!sameDevice && !sameIp) continue;
      seen.add(h.id);
      if (sameDevice) device++; else ip++;
      if (h.status === "returned") returned++;
      else if (h.status === "cancelled") cancelled++;
      else if (h.status === "delivered") delivered++;
      if (core(h.customer_phone) !== core(r.customer_phone)) phones.add(core(h.customer_phone));
      list.push(`${h.order_number} · ${h.status}${sameDevice ? "" : " (IP)"}`);
    }
    const n = device + ip;
    if (!n) continue;
    const level = returned > 0 ? "risk" : n >= 2 || phones.size > 0 ? "repeat" : null;
    if (!level) continue;
    out.set(r.id, {
      level, device, ip, returned, cancelled, delivered, phones: phones.size, list: list.slice(0, 12),
      q: r.fbp && device ? `device:${r.fbp}` : `ip:${r.client_ip}`,
    });
  }
  return out;
}
