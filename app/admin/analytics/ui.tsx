// app/admin/analytics/ui.tsx — small presentational pieces shared by the Analytics sections.
import { taka } from "@/lib/format";

export const WD_BN = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
export const WD_MINI = ["র", "সো", "ম", "বু", "বৃ", "শু", "শ"];
export const WD_ORDER = [6, 0, 1, 2, 3, 4, 5]; // Bangladesh week: Sat → Fri
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (mk: string) => `${MONTHS[Number(mk.slice(5, 7)) - 1]} ${mk.slice(2, 4)}`;
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
export const delta = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
export const h12 = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
export const ago = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} মিনিট আগে` : m < 1440 ? `${Math.floor(m / 60)} ঘণ্টা ${m % 60} মিনিট আগে` : `${Math.floor(m / 1440)} দিন আগে`; };
export const num = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-US"));

/** Placeholder while a section streams in. */
export function Skeleton({ h = 220, title }: { h?: number; title?: string }) {
  return (
    <section className="dc-card p-4 sm:p-5" aria-busy="true">
      {title && <p className="font-display text-[15px] font-bold mb-3">{title}</p>}
      <div className="dc-skeleton w-full" style={{ height: h }} />
    </section>
  );
}

export function Section({ title, hint, right, children, className = "" }: { title: string; hint?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={"dc-card min-w-0 p-4 sm:p-5 " + className}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-3">
        <h2 className="font-display text-[15px] font-bold">{title}</h2>
        {right}
      </div>
      {hint && <p className="text-[12px] dc-muted -mt-2 mb-3">{hint}</p>}
      {children}
    </section>
  );
}

export function Delta({ v, invert = false, unit = "%" }: { v: number | null; invert?: boolean; unit?: string }) {
  if (v == null) return <span className="text-[11px] dc-muted">—</span>;
  const good = invert ? v <= 0 : v >= 0;
  return <span className="text-[11px] font-bold tabular-nums" style={{ color: good ? "#15803d" : "#dc2626" }}>{v >= 0 ? "▲" : "▼"} {Math.abs(v)}{unit}</span>;
}

export function Kpi({ label, value, d, invert, sub, unit = "%" }: { label: string; value: string; d?: number | null; invert?: boolean; sub?: string; unit?: string }) {
  return (
    <div className="rounded-2xl border p-3" style={{ borderColor: "var(--a-border)", background: "var(--a-surface)" }}>
      <p className="text-[11px] dc-muted font-semibold uppercase tracking-wide">{label}</p>
      <p className="text-[22px] font-extrabold tabular-nums leading-tight mt-1">{value}</p>
      <div className="mt-0.5 flex items-center gap-1.5">{d !== undefined && <Delta v={d} invert={invert} unit={unit} />}{sub && <span className="text-[11px] dc-muted truncate">{sub}</span>}</div>
    </div>
  );
}

export const LEVEL = {
  ok: { dot: "#16a34a", bg: "var(--a-ok-soft)", label: "ঠিক আছে" },
  warn: { dot: "#d97706", bg: "var(--a-warn-soft)", label: "নজর দিন" },
  bad: { dot: "#dc2626", bg: "#fdeaea", label: "সমস্যা" },
  info: { dot: "#6b7280", bg: "var(--a-surface-2)", label: "" },
} as const;

export function rateColor(r: number, good: number, bad: number) {
  // good < bad means "lower is better" (return / cancel rates)
  if (good < bad) return r <= good ? "#15803d" : r >= bad ? "#dc2626" : "#b45309";
  return r >= good ? "#15803d" : r <= bad ? "#dc2626" : "#b45309";
}

export function Table({ rows, nameLabel, showUnits }: { rows: { name: string; orders: number; live: number; delivered: number; returned: number; cancelled: number; revenue: number; units?: number }[]; nameLabel: string; showUnits?: boolean }) {
  if (!rows.length) return <p className="text-sm dc-muted">এই সময়ে ডাটা নেই।</p>;
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] tabular-nums">
        <thead className="dc-muted text-[11px] uppercase tracking-wide">
          <tr className="text-left">
            <th className="px-1 py-1.5 font-semibold">{nameLabel}</th>
            <th className="px-1 py-1.5 font-semibold text-right">Orders</th>
            {showUnits && <th className="px-1 py-1.5 font-semibold text-right">Pcs</th>}
            <th className="px-1 py-1.5 font-semibold text-right">Confirm</th>
            <th className="px-1 py-1.5 font-semibold text-right">Return</th>
            <th className="px-1 py-1.5 font-semibold text-right">Sales</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const conf = pct(r.live, r.orders), ret = pct(r.returned, r.delivered + r.returned);
            return (
              <tr key={r.name} className="border-t" style={{ borderColor: "var(--a-border-2)" }}>
                <td className="px-1 py-1.5 max-w-[11rem] truncate" title={r.name}>{r.name}</td>
                <td className="px-1 py-1.5 text-right font-semibold">{r.orders}</td>
                {showUnits && <td className="px-1 py-1.5 text-right">{r.units ?? 0}</td>}
                <td className="px-1 py-1.5 text-right font-semibold" style={{ color: rateColor(conf, 75, 55) }}>{conf}%</td>
                <td className="px-1 py-1.5 text-right font-semibold" style={{ color: r.delivered + r.returned < 3 ? "var(--a-muted)" : rateColor(ret, 12, 22) }}>{r.delivered + r.returned ? `${ret}%` : "—"}</td>
                <td className="px-1 py-1.5 text-right">{taka(r.revenue)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

