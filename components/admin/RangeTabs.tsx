"use client";

// Range picker for the Dashboard and Analytics pages.
// The custom-range panel sits OUTSIDE the horizontally-scrolling tab row — inside it, the
// row's overflow clipped the panel, so on a phone "Custom" opened nothing you could use.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "./icons";

const DHAKA = 6 * 3600 * 1000;
const dayKey = (ms: number) => new Date(ms + DHAKA).toISOString().slice(0, 10);
const fmt = (d?: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "");

function presets(): { label: string; from: string; to: string }[] {
  const now = Date.now();
  const today = dayKey(now);
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  const thisMonth = `${y}-${pad(m)}-01`;
  const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
  const lastMonthStart = `${py}-${pad(pm)}-01`;
  const lastMonthEnd = dayKey(new Date(`${thisMonth}T00:00:00+06:00`).getTime() - 3600000);
  return [
    { label: "Yesterday", from: dayKey(now - 86400000), to: dayKey(now - 86400000) },
    { label: "This month", from: thisMonth, to: today },
    { label: "Last month", from: lastMonthStart, to: lastMonthEnd },
    { label: "Last 90 days", from: dayKey(now - 89 * 86400000), to: today },
  ];
}

export function RangeTabs({ active, from, to, basePath = "/admin", tabs = ["1", "7", "30"] }: {
  active: string; from?: string; to?: string; basePath?: string; tabs?: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(from ?? "");
  const [t, setT] = useState(to ?? "");
  useEffect(() => { setF(from ?? ""); setT(to ?? ""); }, [from, to]);

  const today = dayKey(Date.now());
  const go = (a: string, b: string) => {
    const [x, y] = a <= b ? [a, b] : [b, a];
    setOpen(false);
    router.push(`${basePath}?from=${x}&to=${y}`);
  };
  const LABEL: Record<string, string> = { "1": "Today", "7": "7 Days", "30": "30 Days", "90": "90 Days" };

  const pill = (on: boolean) =>
    on ? { background: "var(--a-violet)", borderColor: "var(--a-violet)", color: "#fff" } : { background: "var(--a-surface)", borderColor: "var(--a-border)" };

  return (
    <div className="relative mb-4">
      <div className="dc-scroll-x flex items-center gap-2 overflow-x-auto pb-1">
        {tabs.map((v) => (
          <a key={v} href={`${basePath}?range=${v}`} className={"flex-none inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold border transition " + (active === v ? "" : "dc-muted")} style={pill(active === v)}>
            {v === "1" && <Icon name="clock" className="h-3.5 w-3.5" />}
            {LABEL[v] ?? `${v} Days`}
          </a>
        ))}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={"flex-none inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold border transition " + (active === "custom" ? "" : "dc-muted")}
          style={pill(active === "custom")}
        >
          <Icon name="clock" className="h-3.5 w-3.5" />
          {active === "custom" && from && to ? (from === to ? fmt(from) : `${fmt(from)} – ${fmt(to)}`) : "Custom"}
          <Icon name="chevronDown" className="h-3 w-3 opacity-70" />
        </button>
      </div>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full mt-1 z-40 w-[min(20rem,calc(100vw-2rem))] dc-card p-3" style={{ boxShadow: "var(--a-shadow-lg)" }}>
            <p className="text-[11px] font-semibold dc-muted mb-2 uppercase tracking-wide">Quick ranges</p>
            <div className="grid grid-cols-2 gap-1.5 mb-3">
              {presets().map((p) => (
                <button key={p.label} type="button" onClick={() => go(p.from, p.to)} className="rounded-lg border px-2 py-1.5 text-xs font-semibold text-left" style={{ borderColor: "var(--a-border)", background: "var(--a-surface-2)" }}>
                  {p.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] font-semibold dc-muted mb-2 uppercase tracking-wide">Custom range</p>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <label className="text-[11px] dc-muted">From<input type="date" value={f} max={today} onChange={(e) => setF(e.target.value)} className="dc-input mt-0.5 !py-1.5 !px-2 text-xs" /></label>
              <label className="text-[11px] dc-muted">To<input type="date" value={t} max={today} onChange={(e) => setT(e.target.value)} className="dc-input mt-0.5 !py-1.5 !px-2 text-xs" /></label>
            </div>
            <button
              type="button"
              onClick={() => { if (f && t) go(f, t); }}
              disabled={!f || !t}
              className="dc-btn w-full justify-center disabled:opacity-50"
              style={{ background: "var(--a-violet)", borderColor: "var(--a-violet)", color: "#fff" }}
            >
              Apply
            </button>
          </div>
        </>
      )}
    </div>
  );
}
