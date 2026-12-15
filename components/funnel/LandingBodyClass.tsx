"use client";

import { useEffect } from "react";

/**
 * Adds `dc-landing` to <body> so the global site header is hidden on the funnel,
 * plus the theme class so the page background and any portaled overlay (the
 * order-confirming screen) use that landing's palette.
 *
 * In-page colours do NOT depend on this: the themed wrapper <div> is rendered on
 * the server, so there is never a flash of the wrong palette.
 *
 * `fresh` = the NEW landing design (white/green). Without it the original design is unchanged.
 */
export function LandingBodyClass({ theme = "pillow", fresh = false }: { theme?: "pillow" | "bee"; fresh?: boolean }) {
  useEffect(() => {
    const classes = ["dc-landing", ...(theme === "bee" ? ["dc-theme-bee"] : fresh ? ["dc-theme-fresh"] : [])];
    document.body.classList.add(...classes);
    if (!fresh || theme === "bee") return () => document.body.classList.remove(...classes);
    // New design: start the button-arrow animation only after the page has loaded.
    let t: ReturnType<typeof setTimeout> | undefined;
    const start = () => { t = setTimeout(() => document.body.classList.add("dc-motion"), 1500); };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      if (t) clearTimeout(t);
      document.body.classList.remove(...classes, "dc-motion");
    };
  }, [theme, fresh]);
  return null;
}
