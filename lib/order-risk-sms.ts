// lib/order-risk-sms.ts — ask high-risk customers for the delivery charge in advance (bKash),
// once per order, by SMS. Run by /api/cron/order-risk every 30 minutes when switched on in
// Admin → রিটার্ন ঝুঁকি. Waits 15 minutes after the order so the courier check and the AI
// address check are in; skips orders older than 6 hours (staff have called by then).
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import { getRiskModel, getRiskSettings } from "@/lib/settings";
import { getCachedRatios } from "@/lib/bdcourier";
import { orderRisk } from "@/lib/order-risk";
import { sendSmsAsync } from "@/lib/sms";
import { phoneVariantsOf, bdLocal } from "@/lib/phone";

export async function sweepRiskSms(limit = 15): Promise<{ checked: number; sent: number; skipped?: string }> {
  const s = await getRiskSettings();
  if (!s.smsOn) return { checked: 0, sent: 0, skipped: "off" };
  if (!/^01\d{9}$/.test(String(s.bkash || "").replace(/\D/g, ""))) return { checked: 0, sent: 0, skipped: "no bKash number" };
  const db = getServerSupabase();
  const from = new Date(Date.now() - 6 * 3600e3).toISOString();
  const to = new Date(Date.now() - 15 * 60e3).toISOString();
  const { data: orders } = await db.from("orders")
    .select("id, order_number, customer_name, customer_phone, address_line, area, city, district, address_check, call_attempts, source, is_manual, created_at, client_user_agent, status, order_items(product_id, product_name)")
    .eq("status", "pending").is("deleted_at", null).gte("created_at", from).lte("created_at", to).limit(60);
  const list = (orders ?? []) as any[];
  if (!list.length) return { checked: 0, sent: 0 };

  const { data: done } = await db.from("order_activity").select("order_id").in("order_id", list.map((o) => o.id)).eq("action", "sms").eq("detail->>kind", "risk");
  const already = new Set(((done ?? []) as any[]).map((d) => d.order_id));
  const model = await getRiskModel();
  const ratios = await getCachedRatios(list.map((o) => o.customer_phone));
  let sent = 0, checked = 0;
  for (const o of list) {
    if (sent >= limit) break;
    if (already.has(o.id)) continue;
    const local = bdLocal(o.customer_phone);
    if (!local) continue;
    checked++;
    const T = Date.parse(o.created_at);
    const { data: sib } = await db.from("orders").select("id, status, created_at").in("customer_phone", phoneVariantsOf(local)).is("deleted_at", null)
      .gte("created_at", new Date(T - 3 * 864e5).toISOString()).lte("created_at", new Date(T + 3 * 864e5).toISOString());
    const it = (o.order_items ?? [])[0];
    const risk = orderRisk({
      courierRatio: ratios.get(local)?.data ?? null, addressLevel: o.address_check?.level ?? null,
      addressText: [o.address_line, o.area, o.city, o.district].filter(Boolean).join(", "),
      dupCount: ((sib ?? []) as any[]).filter((x) => x.id !== o.id && x.status !== "cancelled").length,
      callAttempts: Number(o.call_attempts) || 0, source: o.source, isManual: !!o.is_manual, createdAt: o.created_at,
      productId: it?.product_id ?? null, productName: it?.product_name ?? null, userAgent: o.client_user_agent,
    }, model);
    if (risk.p < s.smsAbove) continue;
    const msg = String(s.smsText || "")
      .replace(/\{order\}/g, o.order_number).replace(/\{amount\}/g, String(Math.round(Number(s.advance) || 0)))
      .replace(/\{bkash\}/g, String(s.bkash).replace(/\D/g, "")).replace(/\{name\}/g, String(o.customer_name || "").split(/\s+/)[0] || "");
    const r = await sendSmsAsync({ phone: local, message: msg, orderId: o.id, event: "manual" });
    await db.from("order_activity").insert({
      order_id: o.id, action: "sms", actor_name: "Risk check", actor_role: "ai", actor_email: null,
      detail: { kind: "risk", p: Math.round(risk.p * 100) / 100, status: r.status, amount: Number(s.advance) || 0 },
    });
    if (r.ok) sent++;
  }
  return { checked, sent };
}
