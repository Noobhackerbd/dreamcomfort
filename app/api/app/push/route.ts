// POST   /api/app/push {token, device?} — save this phone's FCM token for admin pushes.
// DELETE /api/app/push {token}          — forget it (Log out, or pushes switched off).
import { NextRequest } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { appMe, deny, json } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const me = await appMe();
  if (!me) return deny();
  let b: any = {};
  try { b = await req.json(); } catch { /* empty */ }
  const token = String(b.token || "").slice(0, 400);
  if (token.length < 20) return json({ ok: false, error: "bad token" }, 400);
  const { error } = await getServerSupabase().from("app_push_tokens").upsert(
    { token, admin_email: me.email, role: me.role, device: String(b.device || "").slice(0, 80) || null, updated_at: new Date().toISOString() },
    { onConflict: "token" },
  );
  return json({ ok: !error, error: error?.message });
}

export async function DELETE(req: NextRequest) {
  let b: any = {};
  try { b = await req.json(); } catch { /* empty */ }
  const token = String(b.token || "");
  if (token) await getServerSupabase().from("app_push_tokens").delete().eq("token", token);
  return json({ ok: true });
}
