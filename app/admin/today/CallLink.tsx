"use client";

// "কল" on আজকের কাজ: counts the call for Admin → Team, then dials.
import { logCallClick } from "@/app/admin/orders/actions";
import { Icon } from "@/components/admin/icons";

export function CallLink({ orderId, href }: { orderId: string; href: string }) {
  return (
    <a href={href} onClick={() => { logCallClick(orderId).catch(() => {}); }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold"
      style={{ background: "var(--a-coral-soft)", color: "var(--a-coral)" }}>
      <Icon name="phone" className="h-4 w-4" /> কল
    </a>
  );
}
