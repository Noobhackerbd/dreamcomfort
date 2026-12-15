"use client";

// A horizontally scrolling box that opens scrolled to its right end (the newest day).
import { useEffect, useRef } from "react";

export function ScrollToEnd({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}
