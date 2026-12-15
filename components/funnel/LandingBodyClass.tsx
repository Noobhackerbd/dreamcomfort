"use client";

import { useEffect } from "react";

/**
 * Adds `dc-landing` to <body> so the global site header is hidden on the funnel,
 * plus the theme class so the page background and any portaled overlay (the
 * order-confirming screen) use that landing's palette.
 *
 * In-page colours do NOT depend on this: the themed wrapper <div> is rendered on
 * the server, so there is never a flash of the wrong palette.
 */
export function LandingBodyClass({ theme = "pillow" }: { theme?: "pillow" | "bee" }) {
  useEffect(() => {
    const classes = ["dc-landing", theme === "bee" ? "dc-theme-bee" : "dc-theme-fresh"];
    document.body.classList.add(...classes);
    // Start the decorative button animations only after the page has loaded.
    let t: ReturnType<typeof setTimeout> | undefined;
    const start = () => { t = setTimeout(() => document.body.classList.add("dc-motion"), 1500); };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      if (t) clearTimeout(t);
      document.body.classList.remove(...classes, "dc-motion");
    };
  }, [theme]);
  return null;
}
