"use server";

import { requireStaff } from "@/lib/admin-auth";
import { getSupabaseServerClient } from "@/lib/supabase/ssr-server";
import { getServerSupabase } from "@/lib/supabase/server";

/** Change the signed-in admin's own password (owner or manager). */
export async function changeMyPassword(password: string, confirm: string) {
  const me = await requireStaff();
  const p = String(password || "");
  if (p.length < 8) return { ok: false, error: "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।" };
  if (p !== String(confirm || "")) return { ok: false, error: "দুইবার একই পাসওয়ার্ড লিখুন।" };
  const { error } = await getSupabaseServerClient().auth.updateUser({ password: p });
  if (error) return { ok: false, error: error.message };
  if (me.staffId) {
    await getServerSupabase().from("staff").update({ must_change_password: false }).eq("id", me.staffId);
  }
  return { ok: true };
}
