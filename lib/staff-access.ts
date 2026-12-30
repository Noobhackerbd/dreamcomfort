// lib/staff-access.ts — the admin pages a MANAGER may open. Everything else in /admin sends a
// manager to "আজকের কাজ". Used by middleware.ts (edge), so: no imports.
//
// Opening a page is not enough to change anything: every server action checks the role again
// (requireAdmin = owner only; the order actions a manager uses call requireStaff).
export const MANAGER_HOME = "/admin/today";
const MANAGER_PATHS = ["/admin/today", "/admin/orders", "/admin/abandoned", "/admin/shipping", "/admin/account", "/admin/login", "/admin/caller", "/admin/app-settings"];

export function managerMayOpen(path: string): boolean {
  return MANAGER_PATHS.some((p) => path === p || path.startsWith(p + "/"));
}
