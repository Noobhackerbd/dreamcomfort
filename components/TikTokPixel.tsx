// components/TikTokPixel.tsx
// Browser TikTok Pixel loader + typed helpers to fire events WITH an event_id (for
// deduplication against the server Events API). Loaded lazily (on first interaction or a
// short timeout) so it stays off the initial-paint critical path — same strategy as the
// Meta Pixel, for speed.
"use client";

import { useEffect } from "react";

let TT_PIXEL_ID: string | undefined =
  process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || "DA6Q9UBC77UES9741GT0";

declare global {
  interface Window {
    ttq?: any;
    TiktokAnalyticsObject?: string;
    __dcTTLoaded?: boolean;
  }
}

function normPhone(raw: string): string {
  let d = (raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "88" + d;
  else if (d.startsWith("1")) d = "880" + d;
  else if (!d.startsWith("880")) d = "880" + d;
  return "+" + d;
}

/** Fire a TikTok Pixel event with an explicit event_id (must equal the server copy's). */
export function trackTikTok(eventName: string, params?: Record<string, unknown>, eventId?: string) {
  if (typeof window === "undefined") return;
  if (!window.ttq) installTikTokStub();
  if (!window.ttq) return;
  loadTikTokSoon();
  try {
    window.ttq.track(eventName, params ?? {}, eventId ? { event_id: eventId } : undefined);
  } catch {
    /* ignore */
  }
}

/** Advanced matching — attach customer info so TikTok can match events to users. */
export function identifyTikTok(u: { email?: string; phone?: string; externalId?: string }) {
  if (typeof window === "undefined") return;
  if (!window.ttq) installTikTokStub();
  if (!window.ttq) return;
  loadTikTokSoon();
  const id: Record<string, string> = {};
  if (u.email) id.email = u.email.trim().toLowerCase();
  if (u.phone) id.phone_number = normPhone(u.phone);
  if (u.externalId) id.external_id = u.externalId;
  try {
    if (Object.keys(id).length) window.ttq.identify(id);
  } catch {
    /* ignore */
  }
}

/**
 * TikTok's standard queueing stub, without the network request: every ttq call is queued
 * and replayed when the SDK arrives. The script itself is injected later (loadTikTok).
 */
function installTikTokStub() {
  if (typeof window === "undefined" || window.ttq || !TT_PIXEL_ID) return;
  /* eslint-disable */
  (function (w: any, d: any, t: any) {
    w.TiktokAnalyticsObject = t;
    var ttq = (w[t] = w[t] || []);
    ttq.methods = ["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"];
    ttq.setAndDefer = function (t: any, e: any) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; };
    for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
    ttq.instance = function (t: any) { for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]); return e; };
    ttq.load = function (e: any, n: any) {
      var r = "https://analytics.tiktok.com/i18n/pixel/events.js";
      ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._i[e]._u = r; ttq._t = ttq._t || {}; ttq._t[e] = +new Date(); ttq._o = ttq._o || {}; ttq._o[e] = n || {};
      w.__dcTTSrc = r + "?sdkid=" + e + "&lib=" + t; // injected by loadTikTok()
    };
    ttq.load(TT_PIXEL_ID);
    ttq.page();
  })(window, document, "ttq");
  /* eslint-enable */
}

function loadTikTok() {
  if (typeof window === "undefined" || window.__dcTTLoaded || !TT_PIXEL_ID) return;
  installTikTokStub();
  window.__dcTTLoaded = true;
  const src = (window as any).__dcTTSrc as string | undefined;
  if (!src) return;
  const n = document.createElement("script");
  n.type = "text/javascript";
  n.async = true;
  n.src = src;
  const s0 = document.getElementsByTagName("script")[0];
  (s0?.parentNode ?? document.head).insertBefore(n, s0 ?? null);
}

/** Queued event waiting: load ~3.5 s after page load (then when idle); interaction loads it sooner. */
let ttSoonScheduled = false;
function loadTikTokSoon() {
  if (typeof window === "undefined" || window.__dcTTLoaded || ttSoonScheduled) return;
  ttSoonScheduled = true;
  const go = () => loadTikTok();
  const whenIdle = () => {
    const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => number);
    setTimeout(() => (ric ? ric(go, { timeout: 2000 }) : go()), 3500);
  };
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}

export function TikTokPixel({ pixelId }: { pixelId?: string }) {
  if (pixelId) TT_PIXEL_ID = pixelId;

  // Same deferral as the Meta Pixel: load on the visitor's FIRST interaction, or when
  // they leave the tab, or after a long safety timeout — whichever comes first.
  //
  // The old 3.5s timeout fired in the middle of the initial-load window, and TikTok's
  // SDK then pulled ~155 KB over seven requests and blocked the main thread right when
  // the page was still painting. Coverage does NOT drop: anyone who scrolls or taps
  // loads it instantly (that is nearly everyone on mobile), and a visitor who bounces
  // without touching anything now fires on page-leave, which the old version missed.
  useEffect(() => {
    if (!TT_PIXEL_ID || window.__dcTTLoaded) return;
    const events = ["pointerdown", "touchstart", "scroll", "keydown", "mousemove"];
    const leaveEvents = ["visibilitychange", "pagehide"];
    const trigger = () => { cleanup(); loadTikTok(); };
    const onLeave = () => {
      if (document.visibilityState === "hidden") { cleanup(); loadTikTok(); }
    };
    function cleanup() {
      events.forEach((ev) => window.removeEventListener(ev, trigger));
      leaveEvents.forEach((ev) => document.removeEventListener(ev, onLeave));
      clearTimeout(timer);
    }
    events.forEach((ev) => window.addEventListener(ev, trigger, { once: true, passive: true }));
    leaveEvents.forEach((ev) => document.addEventListener(ev, onLeave));
    const timer = setTimeout(trigger, 8000);
    return cleanup;
  }, []);

  return null;
}
