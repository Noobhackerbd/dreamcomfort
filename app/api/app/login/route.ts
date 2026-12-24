// POST /api/app/login {email, password} — Android admin app sign-in with the web admin's
// own Supabase login. Returns the session (kept in the phone's encrypted storage, so the app
// never asks again until Log out) plus the role. Wrong password / not an admin → 401.
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { identityForEmail } from "@/lib/admin-auth";
import { authCookieName, json } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { email?: string; password?: string } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!email || !password) return json({ ok: false, error: "ইমেইল আর পাসওয়ার্ড দিন।" }, 400);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error || !data.session) return json({ ok: false, error: "ইমেইল বা পাসওয়ার্ড ভুল।" }, 401);

  const me = await identityForEmail(data.user?.email);
  if (!me) {
    await sb.auth.signOut().catch(() => {});
    return json({ ok: false, error: "এই অ্যাকাউন্টের admin অনুমতি নেই।" }, 403);
  }
  const s = data.session;
  return json({
    ok: true,
    session: { accessToken: s.access_token, refreshToken: s.refresh_token, expiresAt: s.expires_at ?? 0 },
    user: { id: data.user.id, email: me.email, role: me.role, name: me.name },
    cookieName: authCookieName(),
  });
}
