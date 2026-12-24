// POST /api/app/refresh {refreshToken} — a fresh access token for the app (it refreshes by
// itself before the old one runs out, so the person stays signed in).
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { identityForEmail } from "@/lib/admin-auth";
import { authCookieName, json } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { refreshToken?: string } = {};
  try { body = await req.json(); } catch { /* empty */ }
  const refresh = String(body.refreshToken || "");
  if (!refresh) return json({ ok: false, error: "no refresh token" }, 400);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.auth.refreshSession({ refresh_token: refresh });
  if (error || !data.session) return json({ ok: false, error: "session expired" }, 401);
  const me = await identityForEmail(data.user?.email);
  if (!me) return json({ ok: false, error: "no admin access" }, 403);
  const s = data.session;
  return json({
    ok: true,
    session: { accessToken: s.access_token, refreshToken: s.refresh_token, expiresAt: s.expires_at ?? 0 },
    user: { id: data.user!.id, email: me.email, role: me.role, name: me.name },
    cookieName: authCookieName(),
  });
}
