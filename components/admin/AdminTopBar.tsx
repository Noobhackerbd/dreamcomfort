"use client";

// components/admin/AdminTopBar.tsx — desktop top bar: where you are, search (Ctrl+K),
// notifications and the signed-in person. Hidden on phones (AdminMobileBar is used there).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { NavItem } from "./AdminNav";
import { NotificationBell } from "@/app/admin/NotificationBell";
import type { BookedItem } from "@/app/admin/BookedReminders";
import { getSupabaseBrowserClient } from "@/lib/supabase/ssr-browser";

export function AdminTopBar({ items, notif, user, canSearch }: {
  items: NavItem[];
  notif: { booked: BookedItem[]; pending: number; abandoned: number; lowStock: number; noEntry?: number; returnsWaiting?: number };
  user: { name: string; email: string; role: string; avatarUrl?: string | null };
  canSearch: boolean;
}) {
  const pathname = usePathname();
  const active = items.find((i) => (i.href === "/admin" ? pathname === "/admin" : pathname.startsWith(i.href)));
  const [menu, setMenu] = useState(false);
  const [mac, setMac] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setMac(/Mac|iPhone|iPad/.test(navigator.platform)); }, []);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [menu]);

  const initials = (user.name || user.email || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  return (
    <header className="dc-topbar hidden md:flex items-center gap-4 px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] min-w-0 shrink-0">
        {active?.group && <><span className="dc-muted">{active.group}</span><Icon name="chevronRight" className="h-3.5 w-3.5 text-[var(--a-faint)]" /></>}
        <span className="font-semibold truncate">{active?.label ?? "Dashboard"}</span>
      </nav>

      <div className="flex-1 flex justify-center min-w-0">
        {canSearch && (
          <button type="button" className="dc-searchbtn" onClick={() => window.dispatchEvent(new Event("dc:open-search"))} aria-label="Search orders, products, customers">
            <Icon name="search" className="h-4 w-4 shrink-0" />
            <span className="flex-1 text-left truncate">Search orders, customers, products…</span>
            <span className="dc-kbd">{mac ? "⌘" : "Ctrl"} K</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <NotificationBell booked={notif.booked} pending={notif.pending} abandoned={notif.abandoned} lowStock={notif.lowStock} noEntry={notif.noEntry} returnsWaiting={notif.returnsWaiting} />
        <div className="relative" ref={menuRef}>
          <button type="button" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu}
            className="flex items-center gap-2 rounded-lg pl-1 pr-2 py-1 hover:bg-[var(--a-surface-2)] transition">
            <span className="h-8 w-8 rounded-full overflow-hidden grid place-items-center text-[12px] font-bold text-white shrink-0" style={{ background: "linear-gradient(135deg,#3b82f6,#1d4ed8)" }}>
              {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : initials}
            </span>
            <span className="hidden lg:block text-left leading-tight max-w-[160px]">
              <span className="block text-[13px] font-semibold truncate">{user.name}</span>
              <span className="block text-[11.5px] dc-muted truncate">{user.role === "owner" ? "Owner" : "Manager"}</span>
            </span>
            <Icon name="chevronDown" className="h-4 w-4 dc-muted" />
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 top-11 z-[70] w-60 dc-card p-1.5" style={{ boxShadow: "var(--a-shadow-lg)" }}>
              <div className="px-2.5 py-2 border-b mb-1">
                <p className="text-[13px] font-semibold truncate">{user.name}</p>
                <p className="text-[12px] dc-muted truncate">{user.email}</p>
              </div>
              <Link role="menuitem" href="/admin/account" onClick={() => setMenu(false)} className="flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] hover:bg-[var(--a-surface-2)]">
                <Icon name="settings" className="h-4 w-4 dc-muted" /> পাসওয়ার্ড বদলান
              </Link>
              <button role="menuitem" type="button" onClick={async () => { await getSupabaseBrowserClient().auth.signOut(); window.location.href = "/admin/login"; }}
                className="w-full flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] hover:bg-[var(--a-surface-2)]" style={{ color: "#b42318" }}>
                <Icon name="logout" className="h-4 w-4" /> Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
