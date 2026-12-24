// lib/app-api.ts — shared bits for the Android admin app API (app/api/app/*).
//
// The app signs in with the same Supabase email + password as the web admin and then sends
// `Authorization: Bearer <access token>`. lib/admin-auth.ts reads that header, so every
// existing server action (confirm, call attempt, resend, address check…) runs with the same
// role checks as on the web — the app never gets more than the person's own admin rights.
import "server-only";
import { getAdminIdentity, type AdminIdentity } from "@/lib/admin-auth";
import type { IpRisk } from "@/lib/ip-risk";

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export const deny = () => json({ ok: false, error: "unauthorized" }, 401);
export const ownerOnly = () => json({ ok: false, error: "owner only" }, 403);

export async function appMe(): Promise<AdminIdentity | null> {
  try {
    return await getAdminIdentity();
  } catch {
    return null;
  }
}

/** The Supabase project's auth cookie name, so the app can open web-admin pages signed in. */
export function authCookieName(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const ref = url.match(/^https?:\/\/([^.]+)\./)?.[1] ?? "localhost";
  return `sb-${ref}-auth-token`;
}

export type AppOrder = {
  id: string; no: string; name: string; phone: string; address: string; district: string;
  total: number; status: string; createdAt: string; source: string | null;
  courier: string; tracking: string; courierStatus: string | null;
  calls: number; booked: boolean; bookedDate: string | null;
  items: { name: string; qty: number }[];
  addr: { level: string; issues: string[] } | null;
  risk: { level: string; text: string } | null;
  ipCity: string | null;
  courierNote: string; notes: string; cancelReason: string | null;
};

export function riskText(r: IpRisk): string {
  const n = r.device + r.ip;
  const parts = [`${n}টা অর্ডার`];
  if (r.returned) parts.push(`${r.returned} রিটার্ন`);
  if (r.cancelled) parts.push(`${r.cancelled} ক্যান্সেল`);
  if (r.phones) parts.push(`${r.phones}টা অন্য নম্বর`);
  return `${r.device ? "একই ডিভাইস" : "একই IP"} · ${parts.join(" · ")}`;
}

export function toAppOrder(o: any, extra?: { risk?: IpRisk | null; ipCity?: string | null }): AppOrder {
  const ac = o.address_check;
  return {
    id: o.id,
    no: o.order_number,
    name: o.customer_name ?? "",
    phone: o.customer_phone ?? "",
    address: [o.address_line, o.area, o.city && o.city !== o.district ? o.city : null, o.district].filter(Boolean).join(", "),
    district: o.district ?? "",
    total: Number(o.total ?? 0),
    status: o.status,
    createdAt: o.created_at,
    source: o.source ?? null,
    courier: o.courier ?? "",
    tracking: o.tracking_id ?? "",
    courierStatus: o.courier_status ?? null,
    calls: Number(o.call_attempts ?? 0),
    booked: !!o.is_booked,
    bookedDate: o.booked_date ?? null,
    items: (o.order_items ?? []).map((it: any) => ({ name: it.product_name, qty: Number(it.quantity || 0) })),
    addr: ac && ac.level ? { level: ac.level, issues: Array.isArray(ac.issues) ? ac.issues : [] } : null,
    risk: extra?.risk ? { level: extra.risk.level, text: riskText(extra.risk) } : null,
    ipCity: extra?.ipCity ?? null,
    courierNote: o.courier_note ?? "",
    notes: o.notes ?? "",
    cancelReason: o.cancel_reason ?? null,
  };
}

/** 00:00 today in Bangladesh as an ISO instant. */
export function bdTodayStartIso(now = Date.now()): string {
  const bd = now + 6 * 3600_000;
  return new Date(bd - (bd % 86_400_000) - 6 * 3600_000).toISOString();
}
