// lib/fcm.ts — pushes to the Android admin app through Firebase Cloud Messaging (HTTP v1).
//
// Setup (once): Firebase console → Project settings → Service accounts → "Generate new private
// key", and put that JSON (as is, or base64) in the Vercel env var FCM_SERVICE_ACCOUNT.
// No key → every call is a quiet no-op, so nothing breaks before it is set up.
//
// Messages are data-only with high priority: the app itself shows the notification on its
// loud "New orders" channel with Call / Open buttons, even when the app is closed.
import "server-only";
import crypto from "node:crypto";
import { getServerSupabase } from "@/lib/supabase/server";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

function account(): ServiceAccount | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const txt = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const j = JSON.parse(txt);
    if (!j.project_id || !j.client_email || !j.private_key) return null;
    return { project_id: j.project_id, client_email: j.client_email, private_key: String(j.private_key).replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function fcmConfigured(): boolean {
  return !!account();
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

let cached: { token: string; exp: number } | null = null;
async function accessToken(sa: ServiceAccount): Promise<string | null> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const sig = b64url(crypto.createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }),
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) return null;
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

export type AppPush = {
  title: string; body: string; url: string; tag: string;
  kind?: "order" | "alert"; orderId?: string; phone?: string;
  extra?: Record<string, string>;
  audience?: "owner" | "all";
};

/** Send to every signed-in app (managers only when audience = "all"). Returns phones reached. Never throws. */
export async function sendAppPush(p: AppPush): Promise<number> {
  try {
    const sa = account();
    if (!sa) return 0;
    const db = getServerSupabase();
    let q = db.from("app_push_tokens").select("token, role");
    if (p.audience !== "all") q = q.neq("role", "manager");
    const { data, error } = await q;
    if (error || !data?.length) return 0;
    const at = await accessToken(sa);
    if (!at) return 0;
    const dataPayload: Record<string, string> = {
      title: p.title, body: p.body, url: p.url, tag: p.tag, kind: p.kind ?? "alert",
      ...(p.orderId ? { orderId: p.orderId } : {}), ...(p.phone ? { phone: p.phone } : {}),
      ...Object.fromEntries(Object.entries(p.extra ?? {}).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v).slice(0, 200)])),
    };
    let sent = 0;
    await Promise.all((data as any[]).map(async (t) => {
      try {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: { token: t.token, data: dataPayload, android: { priority: "HIGH", ttl: "86400s" } } }),
        });
        if (r.ok) { sent++; return; }
        const txt = await r.text();
        if (r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT.*token/i.test(txt)) {
          await db.from("app_push_tokens").delete().eq("token", t.token);
        }
      } catch { /* next phone */ }
    }));
    return sent;
  } catch {
    return 0;
  }
}
