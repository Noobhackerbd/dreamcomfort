// GET  /api/app/orders/:id — one order with everything the app's detail screen shows.
// POST /api/app/orders/:id {action, ...} — the same order actions as the web admin, through
// the very same server actions (so the same role checks and activity log apply):
//   confirm · status {status, reason?} · call · reset_calls · call_click · resend ·
//   recheck_address · apply_address · revert_address · booking {booked, date} · courier_note {text}
import { NextRequest } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { ipRiskFor } from "@/lib/ip-risk";
import { getCachedRatios } from "@/lib/bdcourier";
import { appMe, deny, json, riskText } from "@/lib/app-api";
import {
  updateOrderStatus, logCallAttempt, resetCallAttempts, resendToCarryBee, checkOrderAddress,
  applyAlignedAddress, revertAiAddress, saveBooking, logCallClick,
} from "@/app/admin/orders/actions";
import { logOrderActivity } from "@/lib/order-activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const me = await appMe();
  if (!me) return deny();
  const db = getServerSupabase();
  const { data: o, error } = await db.from("orders").select("*, order_items(product_name, quantity, unit_price)").eq("id", params.id).maybeSingle();
  if (error || !o) return json({ ok: false, error: "অর্ডার পাওয়া যায়নি।" }, 404);
  const [risk, geo, acts, ratios] = await Promise.all([
    ipRiskFor([o as any]),
    db.from("order_geo").select("ip, city, region, country").eq("order_id", o.id).maybeSingle(),
    db.from("order_activity").select("action, detail, actor_name, actor_email, created_at").eq("order_id", o.id).order("created_at", { ascending: false }).limit(30),
    getCachedRatios([o.customer_phone || ""]).catch(() => new Map()),
  ]);
  const ac = (o as any).address_check;
  const r = risk.get(o.id);
  const ratio: any = Array.from((ratios as Map<string, any>).values())[0]?.data ?? null;
  const lastCall = ((acts.data ?? []) as any[]).find((a) => a.action === "call");
  return json({
    ok: true,
    order: {
      id: o.id, no: o.order_number, status: o.status, createdAt: o.created_at, source: (o as any).source ?? null,
      name: o.customer_name ?? "", phone: o.customer_phone ?? "",
      addressLine: o.address_line ?? "", area: o.area ?? "", city: o.city ?? "", district: o.district ?? "",
      notes: o.notes ?? "", courierNote: (o as any).courier_note ?? "",
      courier: o.courier ?? "", tracking: o.tracking_id ?? "", courierStatus: (o as any).courier_status ?? null,
      courierLast: (o as any).courier_last_raw ?? null,
      subtotal: Number(o.subtotal ?? 0), shipping: Number(o.shipping_fee ?? 0), discount: Number(o.discount ?? 0), total: Number(o.total ?? 0),
      calls: Number((o as any).call_attempts ?? 0), lastCallAt: lastCall?.created_at ?? null,
      booked: !!o.is_booked, bookedDate: o.booked_date ?? null, cancelReason: (o as any).cancel_reason ?? null,
      items: ((o as any).order_items ?? []).map((it: any) => ({ name: it.product_name, qty: Number(it.quantity || 0), price: Number(it.unit_price || 0) })),
      address: ac?.level ? {
        level: ac.level, issues: ac.issues ?? [], aligned: ac.aligned ?? null,
        autoApplied: !!ac.autoApplied && !ac.revertedAt, before: ac.beforeLine ?? null,
        stale: !!ac.input && ac.input !== [o.address_line, o.area, o.city, o.district].filter(Boolean).join(", "),
      } : null,
      risk: r ? { level: r.level, text: riskText(r), list: r.list } : null,
      ip: (geo.data as any)?.ip ?? (o as any).client_ip ?? null,
      ipPlace: geo.data ? [(geo.data as any).city, (geo.data as any).region].filter(Boolean).join(", ") : null,
      ratio: ratio ? { total: ratio.total, success: ratio.success, cancelled: ratio.cancelled, ratio: ratio.ratio } : null,
      activity: ((acts.data ?? []) as any[]).map((a) => ({ action: a.action, detail: a.detail ?? null, by: a.actor_name || a.actor_email || "", at: a.created_at })),
    },
  });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const me = await appMe();
  if (!me) return deny();
  let b: any = {};
  try { b = await req.json(); } catch { /* empty */ }
  const id = params.id;
  try {
    let r: any;
    switch (b.action) {
      case "confirm": r = await updateOrderStatus(id, "confirmed"); break;
      case "status": r = await updateOrderStatus(id, String(b.status || ""), b.reason ? String(b.reason) : undefined); break;
      case "call": r = await logCallAttempt(id); break;
      case "reset_calls": r = await resetCallAttempts(id); break;
      case "call_click": r = await logCallClick(id); break;
      case "resend": r = await resendToCarryBee(id); break;
      case "recheck_address": r = await checkOrderAddress(id, true); break;
      case "apply_address": r = await applyAlignedAddress(id); break;
      case "revert_address": r = await revertAiAddress(id); break;
      case "booking": r = await saveBooking(id, !!b.booked, b.date ? String(b.date) : null); break;
      case "courier_note": {
        const text = String(b.text ?? "").slice(0, 300);
        const { error } = await getServerSupabase().from("orders").update({ courier_note: text || null }).eq("id", id);
        if (!error) await logOrderActivity(me, id, "edit_info", { changed: { courier_note: [null, text] } });
        r = error ? { ok: false, error: error.message } : { ok: true };
        break;
      }
      default: return json({ ok: false, error: "unknown action" }, 400);
    }
    const ok = r?.ok !== false;
    return json({ ...(r && typeof r === "object" ? r : {}), ok }, ok ? 200 : 422);
  } catch (e: any) {
    return json({ ok: false, error: e?.message || "failed" }, 403);
  }
}
