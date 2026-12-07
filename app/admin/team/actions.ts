"use server";

// Admin → Team (owner only): add managers, switch them off, reset passwords, see their work.
import { requireAdmin, requireStaff, ownerEmails } from "@/lib/admin-auth";
import { getServerSupabase } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const tableMissing = (err: any) => !!err && (err.code === "42P01" || err.code === "PGRST205" || /does not exist|schema cache/i.test(err.message || ""));

/** Save a photo (data URL, already resized in the browser) to Storage; returns its public URL. */
async function savePhoto(staffId: string, dataUrl?: string | null): Promise<string | null> {
  const m = String(dataUrl || "").match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return null;
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length > 1_500_000) throw new Error("ছবিটা খুব বড়।");
  const db = getServerSupabase();
  const path = `staff/${staffId}-${Date.now()}.${m[1] === "image/png" ? "png" : m[1] === "image/webp" ? "webp" : "jpg"}`;
  const up = await db.storage.from("product-images").upload(path, bytes, { contentType: m[1], cacheControl: "31536000", upsert: true });
  if (up.error) throw new Error(up.error.message);
  return db.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

/** The auth user for an email: created with this password, or (already there, e.g. a customer
 *  account) given this password. */
async function ensureAuthUser(email: string, password: string, name: string): Promise<string> {
  const admin = getServerSupabase().auth.admin;
  const created = await admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
  if (created.data?.user?.id) return created.data.user.id;
  // Already registered → find it and set the password.
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    const u = data.users.find((x) => (x.email || "").toLowerCase() === email);
    if (u) {
      const upd = await admin.updateUserById(u.id, { password, email_confirm: true });
      if (upd.error) throw new Error(upd.error.message);
      return u.id;
    }
    if (data.users.length < 1000) break;
  }
  throw new Error(created.error?.message || "অ্যাকাউন্ট তৈরি করা যায়নি।");
}

export async function getTeam() {
  await requireAdmin();
  const db = getServerSupabase();
  const ownersConfigured = ownerEmails().length > 0;
  const { data: staff, error } = await db.from("staff").select("*").order("created_at", { ascending: true });
  if (error) return { ok: true as const, ready: false, ownersConfigured, members: [], feed: [] };

  const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
  const today = new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
  const dayStart = new Date(`${today}T00:00:00+06:00`).toISOString();
  const { data: acts } = await db.from("order_activity")
    .select("id, order_id, action, detail, actor_email, actor_name, actor_role, created_at, orders(order_number)")
    .gte("created_at", since7).order("created_at", { ascending: false }).limit(3000);
  const rows = (acts ?? []) as any[];
  const tally = (list: any[]) => ({
    calls: list.filter((a) => a.action === "call").length,
    confirmed: list.filter((a) => a.action === "status" && a.detail?.to === "confirmed").length,
    cancelled: list.filter((a) => a.action === "status" && a.detail?.to === "cancelled").length,
    couriered: list.filter((a) => a.action === "carrybee" && a.detail?.ok !== false).length,
    created: list.filter((a) => a.action === "created").length,
    // Orders edited (one per order, however many saves) — the AI's own address tidying isn't theirs.
    edits: new Set(list.filter((a) => (a.action === "edit_info" || a.action === "edit_items") && a.detail?.via !== "ai_align").map((a) => a.order_id)).size,
  });
  const members = (staff ?? []).map((m: any) => {
    const mine = rows.filter((a) => a.actor_email === m.email);
    return {
      id: m.id as string, name: m.name as string, email: m.email as string, active: !!m.active,
      avatarUrl: (m.avatar_url as string) || null, mustChangePassword: !!m.must_change_password,
      createdAt: m.created_at as string,
      today: tally(mine.filter((a) => a.created_at >= dayStart)),
      week: tally(mine),
      lastAt: (mine[0]?.created_at as string) || null,
      cancels: mine
        .filter((a) => a.action === "status" && a.detail?.to === "cancelled")
        .slice(0, 15)
        .map((a) => ({ orderId: a.order_id as string, orderNumber: (a.orders?.order_number as string) || "", reason: (a.detail?.reason as string) || "", at: a.created_at as string })),
    };
  });
  const feed = rows.slice(0, 40).map((a) => ({
    id: a.id as number, orderId: a.order_id as string, orderNumber: (a.orders?.order_number as string) || "",
    action: a.action as string, detail: a.detail ?? {}, who: (a.actor_name as string) || a.actor_email, role: a.actor_role as string,
    at: a.created_at as string,
  }));
  return { ok: true as const, ready: true, ownersConfigured, members, feed };
}

export async function addManager(input: { name: string; email: string; password: string; photo?: string | null }) {
  await requireAdmin();
  try {
    const name = String(input.name || "").trim().slice(0, 80);
    const email = String(input.email || "").trim().toLowerCase();
    const password = String(input.password || "");
    if (!ownerEmails().length) {
      return { ok: false, error: "আগে Vercel-এ ADMIN_ALLOWED_EMAILS-এ আপনার (মালিকের) ইমেইল দিন — নইলে কে মালিক আর কে ম্যানেজার, আলাদা করা যায় না।" };
    }
    if (!name) return { ok: false, error: "নাম দিন।" };
    if (!isEmail(email)) return { ok: false, error: "সঠিক ইমেইল দিন।" };
    if (ownerEmails().includes(email)) return { ok: false, error: "এটা মালিকের ইমেইল।" };
    if (password.length < 8) return { ok: false, error: "অস্থায়ী পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের দিন।" };

    const db = getServerSupabase();
    const { data: exists, error: e0 } = await db.from("staff").select("id").eq("email", email).maybeSingle();
    if (e0) return { ok: false, error: tableMissing(e0) ? "আগে supabase-migration-staff.sql চালান।" : e0.message };
    if (exists) return { ok: false, error: "এই ইমেইল আগেই Team-এ আছে।" };

    const userId = await ensureAuthUser(email, password, name);
    const { data: row, error } = await db.from("staff")
      .insert({ user_id: userId, email, name, role: "manager", active: true, must_change_password: true })
      .select("id").single();
    if (error) return { ok: false, error: error.message };
    if (input.photo) {
      const url = await savePhoto(row.id, input.photo);
      if (url) await db.from("staff").update({ avatar_url: url }).eq("id", row.id);
    }
    revalidatePath("/admin/team");
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "যোগ করা যায়নি।" };
  }
}

export async function setManagerActive(id: string, active: boolean) {
  await requireAdmin();
  const { error } = await getServerSupabase().from("staff").update({ active: !!active }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin/team");
  return { ok: true };
}

export async function resetManagerPassword(id: string, password: string) {
  await requireAdmin();
  if (String(password || "").length < 8) return { ok: false, error: "কমপক্ষে ৮ অক্ষর।" };
  const db = getServerSupabase();
  const { data: m } = await db.from("staff").select("user_id, email, name").eq("id", id).maybeSingle();
  if (!m) return { ok: false, error: "পাওয়া যায়নি।" };
  try {
    const userId = m.user_id || (await ensureAuthUser(m.email, password, m.name));
    const upd = await db.auth.admin.updateUserById(userId, { password });
    if (upd.error) return { ok: false, error: upd.error.message };
    await db.from("staff").update({ user_id: userId, must_change_password: true }).eq("id", id);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "হয়নি" };
  }
}

export async function setManagerPhoto(id: string, photo: string) {
  await requireAdmin();
  try {
    const url = await savePhoto(id, photo);
    if (!url) return { ok: false, error: "ছবি পড়া যায়নি।" };
    await getServerSupabase().from("staff").update({ avatar_url: url }).eq("id", id);
    revalidatePath("/admin/team");
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "হয়নি" };
  }
}

/** An order's activity timeline (owner and managers). */
export async function getOrderActivity(orderId: string) {
  await requireStaff();
  const { data, error } = await getServerSupabase().from("order_activity")
    .select("id, action, detail, actor_name, actor_email, actor_role, created_at")
    .eq("order_id", orderId).order("created_at", { ascending: false }).limit(50);
  if (error) return [];
  return (data ?? []).map((a: any) => ({
    id: a.id as number, action: a.action as string, detail: a.detail ?? {},
    who: (a.actor_name as string) || (a.actor_email as string), role: a.actor_role as string, at: a.created_at as string,
  }));
}
