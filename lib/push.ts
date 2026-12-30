// lib/push.ts — server-side Web Push sender (VAPID). Sends new-order pushes to
// every saved admin subscription. Safe no-op if VAPID keys are not configured.
import webpush from "web-push";
import { getServerSupabase } from "@/lib/supabase/server";
import { sendAppPush } from "@/lib/fcm";

const PUB = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const PRIV = process.env.VAPID_PRIVATE_KEY;
const SUBJECT = process.env.VAPID_SUBJECT || "mailto:admin@dreamcomfortbd.com";

let configured = false;
function ensureConfigured(): boolean {
  if (configured) return true;
  if (!PUB || !PRIV) return false;
  webpush.setVapidDetails(SUBJECT, PUB, PRIV);
  configured = true;
  return true;
}

export function pushConfigured(): boolean {
  return !!(PUB && PRIV);
}

export interface OrderPushInput {
  id: string;
  orderNumber: string;
  total: number;
  customerName?: string | null;
  area?: string | null;
  phone?: string | null;
}

/** Send a "new order" push to all subscribed admins. Never throws. */
export async function sendOrderPush(o: OrderPushInput): Promise<void> {
  const msg = {
    title: `🛒 নতুন অর্ডার · ${o.orderNumber}`,
    body: `${o.customerName || "গ্রাহক"} · ৳${Math.round(Number(o.total) || 0)}${o.area ? " · " + o.area : ""}`,
    url: `/admin/orders/${o.id}`,
    tag: `order-${o.id}`,
    audience: "all" as const, // managers handle orders too
  };
  // The first item and its photo, for the app's notification (best effort).
  let item = "", image = "";
  try {
    const { data } = await getServerSupabase().from("order_items").select("product_name, quantity, product_id").eq("order_id", o.id).limit(3);
    const rows = (data ?? []) as any[];
    if (rows[0]) {
      item = String(rows[0].product_name || "") + (rows.length > 1 ? ` +${rows.length - 1}` : "");
      if (rows[0].product_id) {
        const { data: pr } = await getServerSupabase().from("products").select("images").eq("id", rows[0].product_id).maybeSingle();
        image = String((pr as any)?.images?.[0] || "");
      }
    }
  } catch { /* no item details */ }
  await Promise.all([
    sendWebPush(msg),
    sendAppPush({
      ...msg, kind: "order", orderId: o.id, phone: o.phone || undefined,
      // The app writes its own English notification from these.
      extra: { orderNumber: o.orderNumber, total: String(Math.round(Number(o.total) || 0)), customer: o.customerName || "", area: o.area || "", item, image },
    }),
  ]);
}

/** Send a push to the admins' devices. Returns how many devices got it. Never throws.
 *  `audience` "owner" (default) leaves out managers' devices (Admin → Team); "all" = everyone. */
export async function sendAdminPush(p: { title: string; body: string; url: string; tag: string; audience?: "owner" | "all" }): Promise<number> {
  const [web, app] = await Promise.all([sendWebPush(p), sendAppPush({ ...p, kind: "alert" })]);
  return web + app;
}

/** Browser (web push) part of sendAdminPush. */
async function sendWebPush(p: { title: string; body: string; url: string; tag: string; audience?: "owner" | "all" }): Promise<number> {
  try {
    if (!ensureConfigured()) return 0;
    const supabase = getServerSupabase();
    const { data: all } = await supabase
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth, admin_email");
    let subs = all ?? [];
    if (p.audience !== "all" && subs.length) {
      const { data: staff, error } = await supabase.from("staff").select("email");
      const managers = new Set(error ? [] : (staff ?? []).map((r: any) => String(r.email).toLowerCase()));
      subs = subs.filter((s: any) => !managers.has(String(s.admin_email || "").toLowerCase()));
    }
    if (subs.length === 0) return 0;

    const { audience: _a, ...msg } = p;
    const payload = JSON.stringify({ ...msg, icon: "/icon.png" });
    let sent = 0;
    await Promise.all(
      subs.map(async (s: any) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            payload
          );
          sent++;
        } catch (err: any) {
          const code = err?.statusCode;
          // 404/410 = subscription expired/gone → clean it up.
          if (code === 404 || code === 410) {
            await supabase.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
          }
        }
      })
    );
    return sent;
  } catch {
    return 0; // a push must never break the caller
  }
}
