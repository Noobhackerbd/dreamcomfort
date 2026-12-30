// lib/whatsapp.ts — WhatsApp Cloud API for the AI Chat Bot (same Facebook app as Messenger).
//
// Sending: POST /{phone-number-id}/messages with the WhatsApp access token.
// Receiving: Facebook calls /api/whatsapp (signed with the same App Secret as Messenger).
// Customer photos arrive as a media id: we download them with the token, keep a copy in
// Storage for the inbox, and hand the data to the AI.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import { fbApp, type ChatbotSettings, type ProductCard } from "@/lib/chatbot";
import type { SendResult } from "@/lib/chat-engine";

const GRAPH = "https://graph.facebook.com/v23.0";
// messages + the extra fields Meta asks for when the number also runs in the WhatsApp
// Business app on the phone ("coexistence"): phone replies, contact/history sync, offboarding.
export const WA_WEBHOOK_FIELDS = "messages,smb_message_echoes,history,smb_app_state_sync,account_update";
const auth = (s: ChatbotSettings) => ({ authorization: `Bearer ${s.waToken}` });

async function call(s: ChatbotSettings, path: string, init?: { method?: string; body?: unknown; query?: Record<string, string>; timeout?: number }) {
  const url = new URL(GRAPH + path);
  for (const [k, v] of Object.entries(init?.query ?? {})) url.searchParams.set(k, v);
  const r = await fetch(url, {
    method: init?.method ?? "GET",
    headers: { ...auth(s), ...(init?.body ? { "content-type": "application/json" } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(init?.timeout ?? 15_000),
  });
  const j: any = await r.json().catch(() => ({}));
  return { ok: r.ok && !j?.error, status: r.status, j };
}

async function send(s: ChatbotSettings, to: string, message: Record<string, unknown>): Promise<SendResult> {
  if (!s.waToken || !s.waPhoneNumberId) return { ok: false, error: "WhatsApp is not connected (AI Chat Bot → Connect)." };
  try {
    const { ok, status, j } = await call(s, `/${encodeURIComponent(s.waPhoneNumberId)}/messages`, {
      method: "POST",
      body: { messaging_product: "whatsapp", recipient_type: "individual", to, ...message },
    });
    if (!ok) {
      const msg = j?.error?.message || `WhatsApp error ${status}`;
      const code = Number(j?.error?.code || 0);
      // 131047: more than 24 hours since the customer's last message
      const hint = code === 131047 || /24 hours|re-engagement/i.test(msg)
        ? " — the customer's last message is more than 24 hours old. WhatsApp only allows approved templates after that."
        : "";
      return { ok: false, error: msg + hint, code };
    }
    return { ok: true, mid: j?.messages?.[0]?.id };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Could not reach WhatsApp." };
  }
}

export const waSendText = (s: ChatbotSettings, to: string, text: string) =>
  send(s, to, { type: "text", text: { body: text.slice(0, 4096), preview_url: true } });

export const waSendImage = (s: ChatbotSettings, to: string, url: string, caption?: string) =>
  send(s, to, { type: "image", image: { link: url, ...(caption ? { caption: caption.slice(0, 1024) } : {}) } });

/** Photos one after another — WhatsApp groups several in a row into an album. */
export async function waSendImages(s: ChatbotSettings, to: string, urls: string[], captions: string[] = []): Promise<SendResult> {
  let first: SendResult | null = null;
  let lastErr = "";
  for (const [i, u] of urls.slice(0, 30).entries()) {
    const r = await waSendImage(s, to, u, captions[i]);
    if (r.ok && !first) first = r;
    if (!r.ok) lastErr = r.error || "";
  }
  return first ?? { ok: false, error: lastErr || "No pictures." };
}

/** Product photos with name, price and link written under each. */
export function waSendCards(s: ChatbotSettings, to: string, cards: ProductCard[]) {
  return waSendImages(s, to, cards.map((c) => c.image), cards.map((c) =>
    [c.name, c.price ? `💰 দাম: ${c.price}` : "", c.details ? `✨ ${c.details.slice(0, 200)}` : "", c.url ? `🛒 অর্ডার: ${c.url}` : ""]
      .filter(Boolean).join("\n")));
}

/** Blue ticks + "typing…" while the AI answers. Cosmetic. */
export async function waTyping(s: ChatbotSettings, messageId: string | null) {
  if (!messageId || !s.waToken || !s.waPhoneNumberId) return;
  try {
    await call(s, `/${encodeURIComponent(s.waPhoneNumberId)}/messages`, {
      method: "POST",
      body: { messaging_product: "whatsapp", status: "read", message_id: messageId, typing_indicator: { type: "text" } },
      timeout: 5_000,
    });
  } catch { /* cosmetic */ }
}

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** A customer's photo by its media id: the data for the AI + a copy in Storage for the inbox. */
export async function waFetchPhoto(s: ChatbotSettings, mediaId: string): Promise<{ mediaType: string; data: string; url: string | null } | null> {
  try {
    const meta = await call(s, `/${encodeURIComponent(mediaId)}`);
    const link: string | undefined = meta.j?.url;
    if (!meta.ok || !link) return null;
    const host = new URL(link).hostname;
    if (!/(^|\.)(fbsbx\.com|fbcdn\.net|whatsapp\.net)$/.test(host)) return null;
    const r = await fetch(link, { headers: auth(s), cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const type = (r.headers.get("content-type") || meta.j?.mime_type || "").split(";")[0].trim().toLowerCase();
    if (!r.ok || !PHOTO_TYPES.includes(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 5 * 1024 * 1024) return null;
    let url: string | null = null;
    try {
      const db = getServerSupabase();
      const path = `chat/wa-${Date.now()}-${Math.floor(Math.random() * 1e6)}.${type.split("/")[1] || "jpg"}`;
      const up = await db.storage.from("product-images").upload(path, buf, { contentType: type, cacheControl: "604800" });
      if (!up.error) url = db.storage.from("product-images").getPublicUrl(path).data.publicUrl;
    } catch { /* inbox copy is optional */ }
    return { mediaType: type, data: buf.toString("base64"), url };
  } catch {
    return null;
  }
}

/** A voice message's audio (for the AI to hear it — lib/chat-voice.ts). */
export async function waFetchAudio(s: ChatbotSettings, mediaId: string): Promise<{ mime: string; data: string } | null> {
  try {
    const meta = await call(s, `/${encodeURIComponent(mediaId)}`);
    const link: string | undefined = meta.j?.url;
    if (!meta.ok || !link) return null;
    if (!/(^|\.)(fbsbx\.com|fbcdn\.net|whatsapp\.net)$/.test(new URL(link).hostname)) return null;
    const r = await fetch(link, { headers: auth(s), cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 12 * 1024 * 1024) return null;
    const mime = (r.headers.get("content-type") || meta.j?.mime_type || "audio/ogg").split(";")[0].trim().toLowerCase();
    return { mime, data: buf.toString("base64") };
  } catch {
    return null;
  }
}

/** Is the number reachable with this token? Used by Connect. */
export async function waCheck(s: ChatbotSettings): Promise<{ ok: boolean; display?: string; name?: string; error?: string }> {
  if (!s.waToken || !s.waPhoneNumberId) return { ok: false, error: "Add the Phone number ID and access token first." };
  try {
    const { ok, j, status } = await call(s, `/${encodeURIComponent(s.waPhoneNumberId)}`, { query: { fields: "display_phone_number,verified_name" } });
    if (!ok) return { ok: false, error: j?.error?.message || `WhatsApp error ${status}` };
    return { ok: true, display: j?.display_phone_number, name: j?.verified_name };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Could not reach WhatsApp." };
  }
}

/**
 * Wire it up: the WhatsApp Business Account sends its messages to our app, and the app
 * sends them to /api/whatsapp. Returns warnings for any step Facebook refused.
 */
export async function waConnect(s: ChatbotSettings, origin: string): Promise<string[]> {
  const warnings: string[] = [];
  if (s.waBusinessId) {
    const sub = await call(s, `/${encodeURIComponent(s.waBusinessId)}/subscribed_apps`, { method: "POST" }).catch(() => null);
    if (!sub?.ok) warnings.push(`Could not subscribe the WhatsApp Business Account to the app: ${sub?.j?.error?.message || "unknown error"}.`);
  } else {
    warnings.push("Add the WhatsApp Business Account ID so the account can be subscribed to the app.");
  }
  const app = fbApp(s);
  const callback = `${origin}/api/whatsapp`;
  if (!/^https:\/\//.test(origin) || /localhost|127\.0\.0\.1/.test(origin)) {
    warnings.push(`You are on a local address, so the webhook was not registered. Connect again from https://www.dreamcomfortbd.com/admin/chatbot.`);
  } else if (!app.appSecret) {
    warnings.push("The Facebook App secret is missing, so the webhook could not be registered.");
  } else {
    try {
      const u = new URL(`${GRAPH}/${encodeURIComponent(app.appId)}/subscriptions`);
      for (const [k, v] of Object.entries({
        object: "whatsapp_business_account", callback_url: callback, fields: WA_WEBHOOK_FIELDS,
        verify_token: s.verifyToken, access_token: `${app.appId}|${app.appSecret}`,
      })) u.searchParams.set(k, v);
      const r = await fetch(u, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || j?.error) warnings.push(`Could not register the WhatsApp webhook: ${j?.error?.message || r.status}. Add it by hand: WhatsApp → Configuration → callback URL ${callback} + the verify token, and subscribe to "messages".`);
    } catch (e: any) {
      warnings.push(`Could not register the WhatsApp webhook: ${e?.message}.`);
    }
  }
  return warnings;
}

/**
 * Embedded Signup: swap the one-time code from the Facebook popup for the business's
 * token (server side, needs the App secret). This token belongs to the business that
 * signed up and can manage its WhatsApp account and send messages.
 */
export async function waExchangeCode(appId: string, appSecret: string, code: string): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  try {
    const u = new URL(`${GRAPH}/oauth/access_token`);
    u.searchParams.set("client_id", appId);
    u.searchParams.set("client_secret", appSecret);
    u.searchParams.set("code", code);
    const r = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j?.access_token) return { ok: false, error: j?.error?.message || `Facebook error ${r.status}` };
    return { ok: true, token: String(j.access_token) };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Could not reach Facebook." };
  }
}

/** The numbers in a WhatsApp Business Account (when the popup didn't tell us which one). */
export async function waNumbers(token: string, wabaId: string): Promise<{ id: string; display: string; name: string }[]> {
  const s = { waToken: token } as ChatbotSettings;
  const r = await call(s, `/${encodeURIComponent(wabaId)}/phone_numbers`, { query: { fields: "id,display_phone_number,verified_name" } }).catch(() => null);
  return (r?.j?.data ?? []).map((n: any) => ({ id: String(n.id), display: String(n.display_phone_number || ""), name: String(n.verified_name || "") }));
}

/** Is the number live on the Cloud API (and still on the phone app)? */
export async function waNumberState(s: ChatbotSettings): Promise<{ ok: boolean; status?: string; platform?: string; onApp?: boolean; error?: string }> {
  const r = await call(s, `/${encodeURIComponent(s.waPhoneNumberId)}`, { query: { fields: "status,platform_type,is_on_biz_app" } }).catch(() => null);
  if (!r?.ok) return { ok: false, error: r?.j?.error?.message || "unknown error" };
  return { ok: true, status: r.j?.status, platform: r.j?.platform_type, onApp: !!r.j?.is_on_biz_app };
}

/**
 * Coexistence: right after signup Meta lets us copy the phone app's contacts and chat
 * history once (within 24 hours). Returns the request ids, or the errors.
 */
export async function waSyncCoexistence(s: ChatbotSettings): Promise<{ contacts?: string; history?: string; errors: string[] }> {
  const out: { contacts?: string; history?: string; errors: string[] } = { errors: [] };
  for (const [key, type] of [["contacts", "smb_app_state_sync"], ["history", "history"]] as const) {
    const r = await call(s, `/${encodeURIComponent(s.waPhoneNumberId)}/smb_app_data`, {
      method: "POST", body: { messaging_product: "whatsapp", sync_type: type },
    }).catch((e: any) => ({ ok: false, j: { error: { message: e?.message } } }) as any);
    if (r.ok) out[key] = String(r.j?.request_id || "ok");
    else out.errors.push(`${type}: ${r.j?.error?.message || "refused"}`);
  }
  return out;
}
