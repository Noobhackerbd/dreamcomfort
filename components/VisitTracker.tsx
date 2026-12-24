"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * Records one visitor row per browser session (storefront pages only), then keeps it "live"
 * for Admin → Visitor map: a tiny beat on every page change and once a minute while the tab
 * is visible (stops after 30 minutes without a page change). Waits until the browser is idle,
 * so it never competes with the page loading.
 */
const BEAT_MS = 60_000;
const IDLE_STOP_MS = 30 * 60_000;

function xid(): string {
  const m = document.cookie.match(/(?:^|; )dc_xid=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : "";
}

function sourceOf(): string {
  const q = new URLSearchParams(location.search);
  if (q.get("fbclid")) return "Facebook ad";
  if (q.get("ttclid")) return "TikTok ad";
  if (q.get("gclid")) return "Google ad";
  const utm = q.get("utm_source");
  if (utm) return utm.slice(0, 40);
  try {
    if (!document.referrer) return "Direct";
    const h = new URL(document.referrer).hostname.replace(/^www\.|^m\.|^l\.|^lm\./, "");
    if (h === location.hostname.replace(/^www\./, "")) return "Direct";
    if (/facebook|fb\.com|messenger/.test(h)) return "Facebook";
    if (/instagram/.test(h)) return "Instagram";
    if (/google\./.test(h)) return "Google";
    if (/tiktok/.test(h)) return "TikTok";
    if (/youtube/.test(h)) return "YouTube";
    return h.slice(0, 40);
  } catch {
    return "Direct";
  }
}

function post(body: Record<string, unknown>): Promise<any> {
  return fetch("/api/visit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  }).then((r) => r.json()).catch(() => null);
}

export function VisitTracker() {
  const pathname = usePathname();
  const lastMove = useRef(Date.now());

  // New page: start the session (once) or beat with the new page.
  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    lastMove.current = Date.now();
    const run = () => {
      try {
        const id = sessionStorage.getItem("dc_visit_id");
        const started = sessionStorage.getItem("dc_visit_sent");
        if (id) {
          const last = sessionStorage.getItem("dc_visit_path");
          let pages = Number(sessionStorage.getItem("dc_visit_pages") || "1");
          if (last !== pathname) pages += 1;
          sessionStorage.setItem("dc_visit_pages", String(pages));
          sessionStorage.setItem("dc_visit_path", pathname);
          post({ id, visitorId: xid(), path: pathname, pages });
          return;
        }
        if (started) return; // counted already (the map just can't follow this tab)
        sessionStorage.setItem("dc_visit_sent", "1");
        sessionStorage.setItem("dc_visit_path", pathname);
        sessionStorage.setItem("dc_visit_pages", "1");
        post({ visitorId: xid(), path: pathname, referrer: document.referrer || null, source: sourceOf() }).then((r) => {
          if (r?.id) sessionStorage.setItem("dc_visit_id", r.id);
        });
      } catch {
        /* ignore */
      }
    };
    const w = window as any;
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(run, { timeout: 4000 });
      return () => w.cancelIdleCallback?.(h);
    }
    const t = setTimeout(run, 1500);
    return () => clearTimeout(t);
  }, [pathname]);

  // Still here: one beat a minute while the tab is visible.
  useEffect(() => {
    const t = setInterval(() => {
      try {
        if (document.visibilityState !== "visible") return;
        if (Date.now() - lastMove.current > IDLE_STOP_MS) return;
        const id = sessionStorage.getItem("dc_visit_id");
        const path = location.pathname;
        if (!id || path.startsWith("/admin")) return;
        post({ id, visitorId: xid(), path, pages: Number(sessionStorage.getItem("dc_visit_pages") || "1") });
      } catch {
        /* ignore */
      }
    }, BEAT_MS);
    return () => clearInterval(t);
  }, []);

  return null;
}
