import { getSupabaseServerClient } from "@/lib/supabase/ssr-server";
import { getServerSupabase } from "@/lib/supabase/server";
import { AdminLive } from "@/components/admin/AdminLive";
import { AdminNav, type NavItem } from "@/components/admin/AdminNav";
import { AdminMobileBar } from "@/components/admin/AdminMobileBar";
import { AdminTabBar } from "@/components/admin/AdminTabBar";
import { GlobalSearch } from "@/components/admin/GlobalSearch";
import { AdminTopBar } from "@/components/admin/AdminTopBar";
import type { BookedItem } from "./BookedReminders";
import { STORE_NAME } from "@/lib/config";
import { getAdminIdentity } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

// Premium, refined typography — scoped to the admin only (storefront keeps its
// playful Fredoka). Jakarta for Latin/numbers, Hind Siliguri for Bangla.
// Fonts (--font-admin-latin / --font-admin-bn) are self-hosted — see app/fonts.css.

// Design system — a single premium, minimal light theme. Tokens + shared component
// classes, scoped to .admin-shell so the storefront is untouched.
const ADMIN_CSS = `
  /* ── Tokens ─────────────────────────────────────────────────────────── */
  .admin-shell{
    --a-bg:#ffffff; --a-surface:#ffffff; --a-surface-2:#f6f7f9; --a-surface-3:#eef0f3;
    --a-sidebar:#fafbfc;
    --a-border:#e5e7eb; --a-border-2:#eef0f3;
    --a-text:#101828; --a-muted:#667085; --a-faint:#98a2b3;
    --a-primary:#2563eb; --a-primary-600:#1d4ed8; --a-primary-soft:#eef4ff; --a-ring:rgba(37,99,235,.18);
    --a-accent:#101828; --a-accent-fg:#ffffff; --a-accent-soft:#f2f4f7;
    --a-brand:var(--a-primary); --a-brand-soft:var(--a-primary-soft);
    --a-violet:var(--a-primary); --a-violet-soft:var(--a-primary-soft);
    --a-coral:#f04438; --a-coral-2:#d92d20; --a-coral-soft:#fef3f2; --a-peach:#fef6ee;
    --a-warn:#b54708; --a-warn-soft:#fffaeb;
    --a-ok:#067647; --a-ok-soft:#ecfdf3;
    --a-shadow:0 1px 2px rgba(16,24,40,.05);
    --a-shadow-md:0 1px 3px rgba(16,24,40,.08),0 1px 2px rgba(16,24,40,.04);
    --a-shadow-lg:0 12px 32px -8px rgba(16,24,40,.16),0 4px 8px -4px rgba(16,24,40,.06);
    background:var(--a-bg); color:var(--a-text); min-height:100vh;
    font-family:var(--font-admin-latin),var(--font-admin-bn),system-ui,-apple-system,sans-serif;
    font-size:14px; line-height:1.5;
    -webkit-font-smoothing:antialiased; -moz-osx-font-smoothing:grayscale; letter-spacing:-0.005em;
  }
  :where(.admin-shell) *, :where(.admin-shell) ::before, :where(.admin-shell) ::after{border-color:var(--a-border)}
  .admin-shell ::selection{background:var(--a-primary-soft)}
  .admin-shell .font-display{font-family:var(--font-admin-latin),var(--font-admin-bn),system-ui,sans-serif;letter-spacing:-0.02em}
  .admin-shell h1{font-size:1.5rem;line-height:2rem;font-weight:650;letter-spacing:-0.025em;color:var(--a-text)}
  .admin-shell h2{letter-spacing:-0.012em}
  .admin-shell table{font-variant-numeric:tabular-nums}
  .admin-shell a{text-underline-offset:3px}
  .admin-shell :focus-visible{outline:2px solid var(--a-primary);outline-offset:2px;border-radius:6px}

  /* ── Shell ──────────────────────────────────────────────────────────── */
  .admin-shell .dc-sidebar{background:var(--a-sidebar);border-right:1px solid var(--a-border)}
  .admin-shell .dc-topbar{position:sticky;top:0;z-index:40;height:60px;background:rgba(255,255,255,.86);backdrop-filter:saturate(180%) blur(10px);-webkit-backdrop-filter:saturate(180%) blur(10px);border-bottom:1px solid var(--a-border)}
  .admin-shell .dc-navgroup{padding:14px 10px 6px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--a-faint)}
  .admin-shell .dc-navlink{display:flex;align-items:center;justify-content:space-between;gap:.5rem;border-radius:8px;padding:.42rem .6rem;font-size:13.5px;font-weight:500;color:#475467;text-decoration:none;transition:background .12s,color .12s}
  .admin-shell .dc-navlink svg{color:#98a2b3;transition:color .12s}
  .admin-shell .dc-navlink:hover{background:var(--a-surface-3);color:var(--a-text)}
  .admin-shell .dc-navlink:hover svg{color:#667085}
  .admin-shell .dc-navlink-active,.admin-shell .dc-navlink-active:hover{background:var(--a-surface);color:var(--a-text);font-weight:600;box-shadow:0 0 0 1px var(--a-border),var(--a-shadow)}
  .admin-shell .dc-navlink-active svg{color:var(--a-primary)}
  .admin-shell .dc-navbadge{display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:18px;padding:0 6px;border-radius:999px;font-size:11px;font-weight:600;background:var(--a-surface-3);color:#475467;font-variant-numeric:tabular-nums}
  .admin-shell .dc-navbadge-active{background:var(--a-primary);color:#fff}
  .admin-shell .dc-mark{background:var(--a-surface-2);box-shadow:inset 0 0 0 1px var(--a-border);overflow:hidden}
  .admin-shell .dc-mark img{width:100%;height:100%;object-fit:cover}
  .admin-shell .dc-kbd{display:inline-flex;align-items:center;height:20px;padding:0 6px;border:1px solid var(--a-border);border-bottom-width:2px;border-radius:5px;font-size:11px;font-weight:600;color:var(--a-muted);background:var(--a-surface)}
  .admin-shell .dc-searchbtn{display:flex;align-items:center;gap:8px;height:36px;width:100%;max-width:380px;padding:0 8px 0 11px;border:1px solid var(--a-border);border-radius:9px;background:var(--a-surface-2);color:var(--a-faint);font-size:13.5px;transition:border-color .12s,background .12s}
  .admin-shell .dc-searchbtn:hover{border-color:#d0d5dd;background:var(--a-surface)}

  /* ── Surfaces ───────────────────────────────────────────────────────── */
  .admin-shell .dc-card{background:var(--a-surface);border:1px solid var(--a-border);border-radius:12px;box-shadow:var(--a-shadow)}
  .admin-shell .dc-muted{color:var(--a-muted)}
  .admin-shell .rounded-2xl{border-radius:12px}
  .admin-shell .rounded-3xl{border-radius:16px}
  .admin-shell .shadow-sm,.admin-shell .shadow{box-shadow:var(--a-shadow)}
  .admin-shell .shadow-md{box-shadow:var(--a-shadow-md)}
  .admin-shell .shadow-lg,.admin-shell .shadow-xl,.admin-shell .shadow-2xl{box-shadow:var(--a-shadow-lg)}

  /* ── Buttons ────────────────────────────────────────────────────────── */
  .admin-shell .dc-iconbtn{border:1px solid var(--a-border);background:var(--a-surface);color:var(--a-muted);transition:color .12s,border-color .12s,background .12s}
  .admin-shell .dc-iconbtn:hover{color:var(--a-text);border-color:#d0d5dd;background:var(--a-surface-2)}
  :where(.admin-shell) .dc-btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;min-height:34px;border:1px solid #d0d5dd;background:var(--a-surface);color:#344054;border-radius:8px;padding:.4rem .8rem;font-size:13px;font-weight:600;box-shadow:var(--a-shadow);transition:border-color .12s,background .12s,color .12s}
  :where(.admin-shell) .dc-btn:hover{background:var(--a-surface-2);color:var(--a-text)}
  .admin-shell .dc-btn-solid{background:var(--a-primary);border-color:var(--a-primary);color:#fff}
  .admin-shell .dc-btn-solid:hover{background:var(--a-primary-600);border-color:var(--a-primary-600);color:#fff}
  .admin-shell .dc-ibtn{display:inline-flex;align-items:center;justify-content:center;height:32px;width:32px;border:1px solid var(--a-border);background:var(--a-surface);color:var(--a-muted);border-radius:8px;transition:color .12s,border-color .12s,background .12s;position:relative}
  .admin-shell .dc-ibtn:hover{color:var(--a-text);border-color:#d0d5dd;background:var(--a-surface-2)}
  .admin-shell .dc-ibtn:disabled{opacity:.5}
  .admin-shell .dc-act{display:inline-flex;align-items:center;justify-content:center;height:32px;width:32px;border:none;background:transparent;color:var(--a-muted);border-radius:8px;position:relative;cursor:pointer;transition:background .12s,color .12s}
  .admin-shell .dc-act:hover{background:var(--a-surface-3);color:var(--a-text)}
  .admin-shell .dc-act:disabled{opacity:.5}
  .admin-shell .dc-act-sm{height:28px;width:28px;border-radius:7px}
  .admin-shell .dc-softbtn{display:inline-flex;align-items:center;justify-content:center;height:34px;width:34px;border:none;border-radius:9px;transition:filter .12s,transform .05s;position:relative}
  .admin-shell .dc-softbtn:hover{filter:brightness(.96)}
  .admin-shell .dc-softbtn:active{transform:scale(.94)}
  .admin-shell .dc-softbtn:disabled{opacity:.55}
  .admin-shell .dc-softpill{display:inline-flex;align-items:center;gap:.3rem;border-radius:999px;padding:.26rem .6rem;font-size:12px;font-weight:600;line-height:1;transition:filter .12s}
  .admin-shell .dc-softpill:hover{filter:brightness(.97)}
  .admin-shell .dc-chip{display:inline-flex;align-items:center;gap:.3rem;border:1px solid var(--a-border);border-radius:6px;padding:.1rem .45rem;font-size:11.5px;font-weight:600;color:#475467;background:var(--a-surface-2)}
  :where(.admin-shell) .dc-pill{display:inline-flex;align-items:center;gap:.35rem;border:1px solid;border-radius:999px;padding:.36rem .85rem;font-size:13px;font-weight:500;white-space:nowrap}
  .admin-shell .dc-pill{border-color:var(--a-border);color:#475467;background:var(--a-surface);transition:background .12s,border-color .12s,color .12s}
  .admin-shell .dc-pill:hover{border-color:#d0d5dd;color:var(--a-text);background:var(--a-surface-2)}
  .admin-shell .dc-pill-active,.admin-shell .dc-pill-active:hover{border-color:var(--a-text)!important;background:var(--a-text);color:#fff}

  /* ── Forms ──────────────────────────────────────────────────────────── */
  :where(.admin-shell) :is(input,select,textarea,div):where(.dc-input){width:100%;background:var(--a-surface);border:1px solid #d0d5dd;border-radius:8px;padding:.5rem .7rem;font-size:14px;color:var(--a-text);outline:none;box-shadow:var(--a-shadow);transition:border-color .12s,box-shadow .12s}
  :where(.admin-shell) .dc-input::placeholder{color:var(--a-faint)}
  /* (base .dc-input has element-level specificity, so Tailwind utilities next to it — pl-9, w-auto, text-[13px] — still apply) */
  .admin-shell .dc-input:focus{border-color:var(--a-primary);box-shadow:0 0 0 4px var(--a-ring)}
  .admin-shell .dc-input:disabled{background:var(--a-surface-2);color:var(--a-muted)}
  .admin-shell input[type="checkbox"],.admin-shell input[type="radio"]{accent-color:var(--a-primary)}

  /* ── Tables ─────────────────────────────────────────────────────────── */
  .admin-shell thead th{font-size:12px;font-weight:600;color:var(--a-muted);letter-spacing:.01em}
  .admin-shell thead tr{background:var(--a-surface-2)}
  .admin-shell tbody tr{transition:background .1s}
  .admin-shell tbody tr:hover{background:#fafbfc}

  /* ── Misc ───────────────────────────────────────────────────────────── */
  .admin-shell .dc-coral{background:var(--a-primary);color:#fff}
  /* Storefront brand utilities used on older admin screens → the admin's primary */
  .admin-shell .bg-brand{background-color:var(--a-primary)}
  .admin-shell .hover\\:bg-brand-dark:hover,.admin-shell .bg-brand-dark{background-color:var(--a-primary-600)}
  .admin-shell .text-brand,.admin-shell .text-brand-dark{color:var(--a-primary)}
  .admin-shell .border-brand,.admin-shell .focus\\:border-brand:focus,.admin-shell .hover\\:border-brand:hover{border-color:var(--a-primary)}
  .admin-shell .bg-brand\\/5{background-color:var(--a-primary-soft)}
  .admin-shell .dc-scroll-x{scrollbar-width:none;-ms-overflow-style:none}
  .admin-shell .dc-scroll-x::-webkit-scrollbar{display:none}
  .admin-shell .dc-skeleton{background:linear-gradient(90deg,var(--a-surface-2) 25%,var(--a-surface-3) 37%,var(--a-surface-2) 63%);background-size:400% 100%;animation:dcShimmer 1.4s ease infinite;border-radius:8px}
  @keyframes dcShimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}
  .admin-shell ::-webkit-scrollbar{width:10px;height:10px}
  .admin-shell ::-webkit-scrollbar-thumb{background:#d0d5dd;border-radius:999px;border:3px solid transparent;background-clip:content-box}
  .admin-shell ::-webkit-scrollbar-thumb:hover{background-color:#98a2b3}
  @media (prefers-reduced-motion:reduce){.admin-shell *{transition:none!important;animation:none!important}}
`;

const NAV = [
  { href: "/admin", label: "Dashboard", icon: "dashboard", group: "Overview" },
  { href: "/admin/analytics", label: "Analytics", icon: "trend", group: "Overview" },
  { href: "/admin/visitors", label: "Visitor Map", icon: "map", group: "Overview" },
  { href: "/admin/orders", label: "Orders", icon: "orders", badgeKey: "bookedDue", group: "Sales" },
  { href: "/admin/shipping", label: "Shipping", icon: "box", badgeKey: "unshippedLate", group: "Sales" },
  { href: "/admin/dispatch", label: "Dispatch", icon: "truck", badgeKey: "noEntry", group: "Sales" },
  { href: "/admin/print-station", label: "Print Station", icon: "print", group: "Sales" },
  { href: "/admin/returns", label: "Returns", icon: "refresh", badgeKey: "returnsWaiting", group: "Sales" },
  { href: "/admin/abandoned", label: "Abandoned Carts", icon: "abandoned", badgeKey: "abandoned", group: "Sales" },
  { href: "/admin/products", label: "Products", icon: "products", group: "Catalog" },
  { href: "/admin/categories", label: "Categories", icon: "categories", group: "Catalog" },
  { href: "/admin/coupons", label: "Coupons", icon: "tag", group: "Catalog" },
  { href: "/admin/reviews", label: "Reviews", icon: "target", group: "Catalog" },
  { href: "/admin/translate", label: "AI Translate", icon: "target", group: "Catalog" },
  { href: "/admin/home", label: "Home Page", icon: "image", group: "Storefront" },
  { href: "/admin/landing", label: "Landing (funnel)", icon: "landing", group: "Storefront" },
  { href: "/admin/customers", label: "Customers", icon: "customers", group: "Customers" },
  { href: "/admin/registered", label: "Registered", icon: "workers", group: "Customers" },
  { href: "/admin/subscribers", label: "Subscribers", icon: "bell", group: "Customers" },
  { href: "/admin/chatbot", label: "AI Chat Bot", icon: "chat", group: "Messaging" },
  { href: "/admin/support", label: "Support", icon: "chat", badgeKey: "support", group: "Messaging" },
  { href: "/admin/sms", label: "SMS", icon: "sms", group: "Messaging" },
  { href: "/admin/reminders", label: "Reminder", icon: "bell", group: "Messaging" },
  { href: "/admin/workers", label: "Workers", icon: "workers", group: "Team" },
  { href: "/admin/team", label: "Team", icon: "customers", group: "Team" },
  { href: "/admin/tracking", label: "Tracking Health", icon: "tracking", group: "System" },
  { href: "/admin/settings", label: "Settings", icon: "settings", group: "System" },
];

/** A manager's menu (Admin → Team): orders work only — lib/staff-access.ts. */
const MANAGER_NAV = [
  { href: "/admin/today", label: "আজকের কাজ", icon: "clock" },
  { href: "/admin/orders", label: "Orders", icon: "orders", badgeKey: "bookedDue" },
  { href: "/admin/abandoned", label: "Abandoned Carts", icon: "abandoned", badgeKey: "abandoned" },
  { href: "/admin/shipping", label: "Shipping", icon: "box", badgeKey: "unshippedLate" },
];
const MANAGER_TABS = [
  { href: "/admin/today", label: "আজ", icon: "clock" },
  { href: "/admin/orders", label: "Orders", icon: "orders" },
  { href: "/admin/abandoned", label: "Carts", icon: "abandoned" },
];

interface Notif { booked: BookedItem[]; pending: number; abandoned: number; lowStock: number; support: number; returnsWaiting: number; noEntry: number; unshippedLate: number }

/** Shared admin notifications: booked reminders (due/overdue), pending orders,
 *  abandoned carts, low-stock products. Resilient to missing tables/columns. */
async function getNotifications(): Promise<Notif> {
  const supabase = getServerSupabase();
  const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + 6 * 3600 * 1000 + 3 * 86400000).toISOString().slice(0, 10);
  const empty: Notif = { booked: [], pending: 0, abandoned: 0, lowStock: 0, support: 0, returnsWaiting: 0, noEntry: 0, unshippedLate: 0 };
  try {
    const [bookedRes, pendingRes, abandonedRes, lowStockRes, supportRes, returnsRes, noEntryRes, lateRes] = await Promise.all([
      supabase.from("orders").select("id, order_number, customer_name, customer_phone, booked_date, total")
        .eq("is_booked", true).not("booked_date", "is", null).lte("booked_date", cutoff)
        .not("status", "in", "(delivered,cancelled,returned)").order("booked_date", { ascending: true }).limit(60),
      supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("abandoned_carts").select("id", { count: "exact", head: true }).eq("status", "abandoned"),
      supabase.from("products").select("id", { count: "exact", head: true }).lte("stock", 5),
      supabase.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open"),
      // Returned parcels not scanned in yet (0 until supabase-migration-returns.sql runs).
      supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "returned")
        .not("returned_at", "is", null).is("return_received_at", null).is("deleted_at", null),
      // Handed to the courier 2h+ ago (last 3 days) but the courier still shows "pickup requested".
      supabase.from("orders").select("id", { count: "exact", head: true })
        .gte("handed_at", new Date(Date.now() - 3 * 86400000).toISOString())
        .lte("handed_at", new Date(Date.now() - 2 * 3600000).toISOString())
        .or("courier_status.is.null,courier_status.in.(pickup_requested,pending,unknown)")
        .not("status", "in", "(delivered,returned,cancelled)").is("deleted_at", null),
      // Confirmed a day ago or more and still not shipped (counted from the order time).
      supabase.from("orders").select("id", { count: "exact", head: true })
        .in("status", ["confirmed", "processing"]).lte("created_at", new Date(Date.now() - 24 * 3600000).toISOString()).is("deleted_at", null),
    ]);
    const booked: BookedItem[] = ((bookedRes.data ?? []) as any[]).map((b) => ({
      id: b.id, order_number: b.order_number, name: b.customer_name ?? "", phone: b.customer_phone ?? "",
      date: b.booked_date, total: Number(b.total || 0), overdue: b.booked_date < today,
    }));
    return { booked, pending: pendingRes.count ?? 0, abandoned: abandonedRes.count ?? 0, lowStock: lowStockRes.count ?? 0, support: supportRes.count ?? 0, returnsWaiting: returnsRes.error ? 0 : returnsRes.count ?? 0, noEntry: noEntryRes.error ? 0 : noEntryRes.count ?? 0, unshippedLate: lateRes.error ? 0 : lateRes.count ?? 0 };
  } catch {
    return empty;
  }
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = getSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The login page renders without the shell.
  if (!user) {
    // middleware normally redirects; this is a fallback for direct render.
    return <>{children}</>;
  }

  const me = await getAdminIdentity();
  if (!me) return <>{children}</>; // signed in but not allowed (middleware sends them to login)
  const isOwner = me.role === "owner";

  const allNotif = await getNotifications();
  // A manager hears only about orders: no stock, returns, courier or support alerts.
  const notif = isOwner ? allNotif : { ...allNotif, lowStock: 0, support: 0, returnsWaiting: 0, noEntry: 0 };
  const badges: Record<string, number> = { abandoned: notif.abandoned, bookedDue: notif.booked.length, support: notif.support, returnsWaiting: notif.returnsWaiting, noEntry: notif.noEntry, unshippedLate: notif.unshippedLate };
  const navItems: NavItem[] = (isOwner ? NAV : MANAGER_NAV).map((n) => ({
    href: n.href,
    label: n.label,
    icon: (n as any).icon,
    badge: (n as any).badgeKey ? badges[(n as any).badgeKey] : undefined,
    group: (n as any).group,
  }));

  return (
    <div className="admin-shell md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <style dangerouslySetInnerHTML={{ __html: ADMIN_CSS }} />

      {/* Mobile top bar (sticky, hidden on desktop) with notification bell */}
      <AdminMobileBar storeName={STORE_NAME} items={navItems} notif={notif} />

      {/* Desktop sidebar (hidden on mobile) */}
      <aside className="hidden md:flex md:flex-col sticky top-0 h-screen dc-sidebar">
        <div className="flex items-center gap-2.5 h-[60px] px-4 border-b shrink-0">
          <span className="h-8 w-8 rounded-lg dc-mark shrink-0 overflow-hidden">
            <img src="/admin-mark.png" alt="" />
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="font-display text-[14px] font-bold truncate">{STORE_NAME}</p>
            <p className="text-[11.5px] dc-muted truncate">{isOwner ? "Admin" : "Manager"}</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <AdminNav items={navItems} vertical />
        </div>

        <div className="px-4 py-3 border-t text-[11.5px] dc-muted flex items-center justify-between shrink-0">
          <span className="truncate">{STORE_NAME} · Admin</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ background: "#12b76a" }} />Live</span>
        </div>
      </aside>

      <div className="min-w-0 flex flex-col">
        <AdminTopBar items={navItems} notif={notif} canSearch={isOwner}
          user={{ name: isOwner ? STORE_NAME : me.name, email: user.email ?? "", role: me.role, avatarUrl: isOwner ? null : me.avatarUrl ?? null }} />
        <main className="min-w-0 w-full max-w-[1440px] mx-auto px-3 md:px-6 lg:px-8 pt-2 md:pt-7 pb-24 md:pb-12">{children}</main>
      </div>

      {/* Mobile bottom tab bar */}
      <AdminTabBar items={navItems} primary={isOwner ? undefined : MANAGER_TABS} />

      {/* Floating global search (orders / products / customers) — owner only */}
      {isOwner && <GlobalSearch />}

      {/* Live updates + new-order sound/toast (client) */}
      <AdminLive />
    </div>
  );
}
