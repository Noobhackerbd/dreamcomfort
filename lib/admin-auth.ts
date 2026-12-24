// lib/admin-auth.ts — who is signed in to the admin, and what they may do.
//
// Two roles:
//   • owner   — the emails in ADMIN_ALLOWED_EMAILS (Vercel env). Everything, as before.
//   • manager — an active row in the `staff` table (Admin → Team). Orders only: see
//               lib/staff-access.ts for the pages and the order actions they may use.
// If ADMIN_ALLOWED_EMAILS is empty (old setups), any signed-in user who is NOT in `staff` is
// treated as the owner, exactly as before — a staff email is always a manager, never an owner.
//
// requireAdmin() stays OWNER-ONLY, so every existing server action is closed to managers by
// default. Only the order actions a manager needs call requireStaff().
import { cache } from "react";
import { headers } from "next/headers";
import { getSupabaseServerClient } from "@/lib/supabase/ssr-server";
import { getServerSupabase } from "@/lib/supabase/server";

export type AdminRole = "owner" | "manager";
export interface AdminIdentity {
  role: AdminRole;
  email: string;
  name: string;
  staffId: string | null;
  avatarUrl: string | null;
  mustChangePassword: boolean;
}

export function ownerEmails(): string[] {
  return (process.env.ADMIN_ALLOWED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** The staff row for an email, or null (also null when the `staff` table isn't there yet). */
export async function findStaff(email: string) {
  try {
    const { data, error } = await getServerSupabase()
      .from("staff")
      .select("id, email, name, active, avatar_url, must_change_password")
      .eq("email", email.toLowerCase())
      .maybeSingle();
    if (error || !data) return null;
    return data as { id: string; email: string; name: string; active: boolean; avatar_url: string | null; must_change_password: boolean };
  } catch {
    return null;
  }
}

/** The admin identity for a signed-in email (owner / active manager), or null. */
export async function identityForEmail(rawEmail: string | null | undefined): Promise<AdminIdentity | null> {
  const email = rawEmail?.toLowerCase();
  if (!email) return null;
  const owners = ownerEmails();
  if (owners.includes(email)) {
    return { role: "owner", email, name: "মালিক", staffId: null, avatarUrl: null, mustChangePassword: false };
  }
  const staff = await findStaff(email);
  if (staff) {
    if (!staff.active) return null;
    return {
      role: "manager", email, name: staff.name, staffId: staff.id,
      avatarUrl: staff.avatar_url, mustChangePassword: !!staff.must_change_password,
    };
  }
  if (!owners.length) {
    return { role: "owner", email, name: "মালিক", staffId: null, avatarUrl: null, mustChangePassword: false };
  }
  return null;
}

/** The Android admin app sends the same Supabase login as `Authorization: Bearer <access token>`
 *  (app/api/app/*). Only a JWT is tried — the old mobile API key is not one. */
async function bearerEmail(): Promise<string | null> {
  try {
    const h = headers().get("authorization") || "";
    const token = h.replace(/^Bearer\s+/i, "").trim();
    if (!token || token.split(".").length !== 3) return null;
    const { data } = await getServerSupabase().auth.getUser(token);
    return data.user?.email ?? null;
  } catch {
    return null;
  }
}

/** Who is signed in to the admin (once per request), or null: the web admin's cookie
 *  session, or the app's bearer token. Every server action's role check goes through here. */
export const getAdminIdentity = cache(async (): Promise<AdminIdentity | null> => {
  let email: string | null | undefined = null;
  try {
    const { data: { user } } = await getSupabaseServerClient().auth.getUser();
    email = user?.email;
  } catch { /* no cookie context */ }
  if (!email) email = await bearerEmail();
  return identityForEmail(email);
});

/** Owner only. Throws for managers and everyone else. (Every action that doesn't say
 *  otherwise uses this, so a new action is never open to managers by accident.) */
export async function requireAdmin(): Promise<AdminIdentity> {
  const me = await getAdminIdentity();
  if (!me || me.role !== "owner") throw new Error("অননুমোদিত।");
  return me;
}
export const requireOwner = requireAdmin;

/** Owner or an active manager — only for the order actions in the manager panel. */
export async function requireStaff(): Promise<AdminIdentity> {
  const me = await getAdminIdentity();
  if (!me) throw new Error("অননুমোদিত।");
  return me;
}
