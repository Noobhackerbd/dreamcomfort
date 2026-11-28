// lib/order-activity.ts — who did what to an order (Admin → Team, order timeline).
// Best-effort: a missing table (supabase-migration-staff.sql not run) never breaks an action.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import type { AdminIdentity } from "@/lib/admin-auth";

export type OrderAction =
  | "status" | "call" | "call_reset" | "edit_info" | "edit_items" | "booked" | "courier"
  | "carrybee" | "sms" | "trash" | "restore" | "created";

export async function logOrderActivity(
  me: AdminIdentity,
  orderIds: string | string[],
  action: OrderAction,
  detail: Record<string, unknown> = {},
): Promise<void> {
  const ids = (Array.isArray(orderIds) ? orderIds : [orderIds]).filter(Boolean);
  if (!ids.length) return;
  try {
    await getServerSupabase().from("order_activity").insert(
      ids.map((order_id) => ({
        order_id, action, detail,
        actor_email: me.email, actor_name: me.name, actor_role: me.role,
      })),
    );
  } catch {
    /* never block the action */
  }
}

/** What changed between two objects (only the given keys): { key: [before, after] }. */
export function changedFields(before: Record<string, any>, after: Record<string, any>, keys: string[]) {
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of keys) {
    const a = before?.[k] ?? null, b = after?.[k] ?? null;
    if (String(a ?? "") !== String(b ?? "")) out[k] = [a, b];
  }
  return out;
}
