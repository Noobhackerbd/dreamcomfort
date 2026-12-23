// app/api/cron/chatbot-health/route.ts — keeps the AI Chat Bot connected, every hour.
//
// If Facebook drops the subscription that sends messages to the bot (it can happen when
// the WhatsApp number is also used in the WhatsApp Business app on a phone), the bot
// silently stops getting messages. This re-subscribes:
//   • the WhatsApp Business Account → DreamComfort Chat app
//   • the Facebook Page → DreamComfort Chat app
// Auth: `Authorization: Bearer <CRON_SECRET>` (sent by Vercel Cron) or `?secret=`.
import { NextRequest, NextResponse } from "next/server";
import { getChatbotSettings, fbApp, saveSettingQuiet } from "@/lib/chatbot";
import { getServerSupabase } from "@/lib/supabase/server";
import { sendAdminPush } from "@/lib/push";
import { WEBHOOK_FIELDS } from "@/lib/facebook-connect";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const GRAPH = "https://graph.facebook.com/v23.0";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  if (req.headers.get("authorization") === `Bearer ${secret}`) return true;
  return req.nextUrl.searchParams.get("secret") === secret;
}

async function graph(method: string, path: string, opts: { bearer?: string; query?: Record<string, string> } = {}) {
  const u = new URL(GRAPH + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) u.searchParams.set(k, v);
  const r = await fetch(u, {
    method,
    headers: opts.bearer ? { authorization: `Bearer ${opts.bearer}` } : {},
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  return (await r.json().catch(() => ({}))) as any;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const s = await getChatbotSettings();
  const appId = fbApp(s).appId;
  const out: Record<string, string> = {};

  if (s.waEnabled && s.waPhoneNumberId && s.waToken) {
    // Is the number still on the Cloud API? A WhatsApp Business app number used with
    // "coexistence" is dropped by Meta when the phone app isn't opened for ~2 weeks, the
    // app is re-registered / moved to another phone, or uninstalled — then no message
    // reaches the bot and nothing else tells you. Save the state for the admin banner and
    // send one push when it goes bad.
    const ph = await graph("GET", `/${s.waPhoneNumberId}`, { bearer: s.waToken, query: { fields: "status,platform_type,is_on_biz_app,display_phone_number" } });
    const okNow = !ph?.error && ph?.platform_type === "CLOUD_API" && ph?.status !== "DISCONNECTED";
    const why = ph?.error ? `Facebook error: ${ph.error.message || "unknown"}` : `status ${ph?.status || "?"} · platform ${ph?.platform_type || "?"}`;
    out.whatsappNumber = okNow ? "connected" : `NOT connected (${why})`;
    try {
      const { data: prev } = await getServerSupabase().from("settings").select("value").eq("key", "chatbot_health").maybeSingle();
      const wasOk = (prev as any)?.value?.whatsapp?.ok !== false;
      await saveSettingQuiet("chatbot_health", { whatsapp: { ok: okNow, detail: why, number: ph?.display_phone_number || s.waDisplay || "", checkedAt: new Date().toISOString() } });
      if (wasOk && !okNow) {
        await sendAdminPush({ title: "⚠️ WhatsApp বট বন্ধ হয়ে গেছে", body: "নম্বরটা WhatsApp Cloud API থেকে বিচ্ছিন্ন — মেসেজ বটে আসছে না। Admin → AI Chat Bot দেখুন।", url: "/admin/chatbot?tab=connect", tag: "wa-health", audience: "owner" });
      }
    } catch (e) { console.warn("[chatbot-health] could not save WhatsApp state", e); }
  }

  if (s.waEnabled && s.waBusinessId && s.waToken) {
    const subs = await graph("GET", `/${s.waBusinessId}/subscribed_apps`, { bearer: s.waToken });
    const ok = (subs?.data ?? []).some((a: any) => String(a?.whatsapp_business_api_data?.id || a?.id || "") === appId
      || a?.whatsapp_business_api_data?.name === "DreamComfort Chat");
    if (ok) out.whatsapp = "subscribed";
    else {
      const r = await graph("POST", `/${s.waBusinessId}/subscribed_apps`, { bearer: s.waToken });
      out.whatsapp = r?.success ? "was missing — re-subscribed" : `re-subscribe failed: ${r?.error?.message || "unknown"}`;
      console.warn("[chatbot-health] WhatsApp:", out.whatsapp);
    }
  }

  if (s.pageId && s.pageAccessToken) {
    const subs = await graph("GET", `/${s.pageId}/subscribed_apps`, { query: { access_token: s.pageAccessToken } });
    const mine = (subs?.data ?? []).find((a: any) => String(a?.id) === appId);
    const need = WEBHOOK_FIELDS.split(",");
    const have: string[] = mine?.subscribed_fields ?? [];
    const ok = !!mine && need.every((f) => have.includes(f));
    if (ok) out.messenger = "subscribed";
    else {
      const r = await graph("POST", `/${s.pageId}/subscribed_apps`, {
        query: { subscribed_fields: WEBHOOK_FIELDS, access_token: s.pageAccessToken },
      });
      out.messenger = r?.success ? (mine ? `fields were missing (${need.filter((f) => !have.includes(f)).join(", ")}) — re-subscribed` : "was missing — re-subscribed") : `re-subscribe failed: ${r?.error?.message || "unknown"}`;
      console.warn("[chatbot-health] Messenger:", out.messenger);
    }
  }

  return NextResponse.json({ ok: true, ...out });
}
