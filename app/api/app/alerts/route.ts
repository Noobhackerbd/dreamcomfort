// GET /api/app/alerts — the app's Alerts tab: things waiting for someone, booked call-backs,
// and the latest new orders.
import { getServerSupabase } from "@/lib/supabase/server";
import { getNotifications } from "@/lib/admin-notifications";
import { appMe, deny, json } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const me = await appMe();
  if (!me) return deny();
  const owner = me.role === "owner";
  const [n, latest] = await Promise.all([
    getNotifications(),
    getServerSupabase().from("orders").select("id, order_number, customer_name, total, district, created_at, status")
      .is("deleted_at", null).order("created_at", { ascending: false }).limit(25),
  ]);
  const items: { kind: string; title: string; body: string; at: string | null; orderId?: string; tone: string }[] = [];
  if (n.unshippedLate) items.push({ kind: "late", title: `${n.unshippedLate}টা কনফার্মড অর্ডার ১ দিনের বেশি শিপ হয়নি`, body: "Shipping → Not shipped", at: null, tone: "red" });
  if (owner && n.noEntry) items.push({ kind: "no_entry", title: `${n.noEntry}টা পার্সেলে কুরিয়ার এন্ট্রি দেয়নি`, body: "হ্যান্ডওভারের ২ ঘণ্টা পরেও Pickup requested", at: null, tone: "amber" });
  if (owner && n.returnsWaiting) items.push({ kind: "returns", title: `${n.returnsWaiting}টা রিটার্ন রিসিভ হয়নি`, body: "Returns", at: null, tone: "amber" });
  if (owner && n.support) items.push({ kind: "support", title: `${n.support}টা সাপোর্ট টিকিট খোলা`, body: "Support", at: null, tone: "blue" });
  if (owner && n.lowStock) items.push({ kind: "stock", title: `${n.lowStock}টা পণ্যের স্টক ৫ বা কম`, body: "Products", at: null, tone: "amber" });
  for (const b of n.booked) items.push({ kind: "booked", title: `কল করুন · ${b.order_number}`, body: `${b.name} · ${b.overdue ? "তারিখ পার হয়েছে" : b.date}`, at: null, orderId: b.id, tone: b.overdue ? "red" : "violet" });
  for (const o of (latest.data ?? []) as any[]) {
    items.push({ kind: "order", title: `নতুন অর্ডার · ${o.order_number}`, body: `${o.customer_name ?? ""} · ৳${Math.round(Number(o.total) || 0)}${o.district ? " · " + o.district : ""}`, at: o.created_at, orderId: o.id, tone: o.status === "pending" ? "blue" : "gray" });
  }
  return json({ ok: true, counts: { pending: n.pending, abandoned: n.abandoned, booked: n.booked.length }, items });
}
