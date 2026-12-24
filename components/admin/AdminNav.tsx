"use client";

// components/admin/AdminNav.tsx — admin sidebar navigation with active highlight + icons.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";

export interface NavItem {
  href: string;
  label: string;
  icon?: string;
  badge?: number;
  group?: string; // sidebar section heading
}

export function AdminNav({ items, vertical }: { items: NavItem[]; vertical?: boolean }) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);

  return (
    <nav
      className={
        vertical
          ? "flex flex-col gap-px"
          : "flex md:flex-col gap-0.5 overflow-x-auto md:overflow-visible -mx-1 px-1 md:mx-0 md:px-0"
      }
    >
      {items.map((n, i) => {
        const active = isActive(n.href);
        const heading = vertical && n.group && n.group !== items[i - 1]?.group ? n.group : null;
        return (
          <div key={n.href} className="contents">
            {heading && <p className="dc-navgroup">{heading}</p>}
            <Link
              href={n.href}
              prefetch
              aria-current={active ? "page" : undefined}
              className={"dc-navlink" + (active ? " dc-navlink-active" : "")}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon name={n.icon ?? "dashboard"} className="h-[18px] w-[18px] shrink-0" />
                <span className="whitespace-nowrap truncate">{n.label}</span>
              </span>
              {n.badge != null && n.badge > 0 && (
                <span className={"dc-navbadge" + (active ? " dc-navbadge-active" : "")}>{n.badge > 99 ? "99+" : n.badge}</span>
              )}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}
