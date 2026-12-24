// GET /api/app/me — who the app is signed in as (and a cheap "is my token still good?").
import { appMe, deny, json } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const me = await appMe();
  if (!me) return deny();
  return json({ ok: true, user: { email: me.email, role: me.role, name: me.name } });
}
