"use client";

// Admin → Landing page: pick a landing's products and their order (১ম, ২য়, ৩য়…) in one place.
// Tap a product → it gets the next number. In the list above, change a number straight from
// the "নম্বর" menu (works on a phone), or drag / ▲▼. The 1st product is shown first on the
// page and is pre-selected.
import { useMemo, useState } from "react";

export interface PickProduct { slug: string; name: string; price?: number; image?: string | null }

const BN = "০১২৩৪৫৬৭৮৯";
const bn = (n: number) => String(n).replace(/\d/g, (d) => BN[Number(d)]);
const ordinal = (n: number) => (n === 1 ? "১ম" : n === 2 ? "২য়" : n === 3 ? "৩য়" : n === 4 ? "৪র্থ" : `${bn(n)}তম`);

export function ProductOrderPicker({ value, onChange, products }: { value: string[]; onChange: (next: string[]) => void; products: PickProduct[] }) {
  const [q, setQ] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const bySlug = useMemo(() => new Map(products.map((p) => [p.slug, p])), [products]);
  const slugs = value.filter((s) => bySlug.has(s));
  const missing = value.filter((s) => !bySlug.has(s)); // inactive / deleted products stay saved but aren't listed

  const set = (next: string[]) => onChange([...next, ...missing]);
  const moveTo = (from: number, to: number) => {
    if (to < 0 || to >= slugs.length || from === to) return;
    const next = slugs.slice();
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    set(next);
  };
  const toggle = (slug: string) => set(slugs.includes(slug) ? slugs.filter((s) => s !== slug) : [...slugs, slug]);

  const needle = q.trim().toLowerCase();
  const shown = needle ? products.filter((p) => p.name.toLowerCase().includes(needle) || p.slug.toLowerCase().includes(needle)) : products;

  return (
    <div>
      {/* Chosen products, in page order */}
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label className="text-xs font-semibold">পেজে পণ্যের ক্রম ({bn(slugs.length)}টা)</label>
        {slugs.length > 1 && (
          <button type="button" onClick={() => set([])} className="text-[11px]" style={{ color: "#dc2626" }}>সব বাদ দিন</button>
        )}
      </div>
      <p className="mb-2 text-[11px] dc-muted">১ম পণ্যটা পেজে সবার উপরে থাকে আর শুরুতেই সিলেক্ট করা থাকে। ক্রম বদলাতে “নম্বর” থেকে বেছে নিন, বা টেনে আনুন।</p>
      {slugs.length === 0 ? (
        <p className="mb-3 rounded-xl p-3 text-sm dc-muted" style={{ border: "1px dashed var(--a-border)" }}>এখনো কোনো পণ্য বাছা হয়নি — নিচ থেকে চাপুন। যেটা আগে চাপবেন সেটা ১ম হবে।</p>
      ) : (
        <div className="mb-3 space-y-1.5">
          {slugs.map((slug, i) => {
            const p = bySlug.get(slug)!;
            const first = i === 0;
            return (
              <div
                key={slug}
                draggable
                onDragStart={() => setDrag(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (drag !== null) moveTo(drag, i); setDrag(null); }}
                onDragEnd={() => setDrag(null)}
                className={"flex items-center gap-2 rounded-xl p-1.5 pr-2 transition " + (drag === i ? "opacity-40" : "")}
                style={first
                  ? { border: "1.5px solid var(--a-violet)", background: "var(--a-violet-soft)" }
                  : { border: "1px solid var(--a-border)", background: "var(--a-surface)" }}
              >
                <span className="hidden cursor-grab select-none px-0.5 text-sm sm:inline" style={{ color: "var(--a-faint)" }} title="টেনে ক্রম বদলান">⠿</span>
                <span
                  className="grid h-8 min-w-[2.6rem] place-items-center rounded-lg px-1 text-[13px] font-bold"
                  style={first ? { background: "var(--a-violet)", color: "#fff" } : { background: "var(--a-surface-2)", color: "var(--a-text, #101828)" }}
                >{ordinal(i + 1)}</span>
                <span className="h-11 w-11 shrink-0 overflow-hidden rounded-lg" style={{ background: "var(--a-surface-2)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.image ? <img src={p.image} alt="" className="h-full w-full object-cover" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium leading-tight line-clamp-2">{p.name}</span>
                  <span className="block text-[11px] dc-muted">
                    {p.price ? `৳${p.price}` : ""}{first ? (p.price ? " · " : "") + "শুরুতেই সিলেক্ট থাকবে" : ""}
                  </span>
                </span>
                <select
                  value={i}
                  onChange={(e) => moveTo(i, Number(e.target.value))}
                  className="dc-input w-auto py-1 pl-2 pr-6 text-xs"
                  title="এই পণ্যটা কত নম্বরে থাকবে"
                  aria-label="নম্বর"
                >
                  {slugs.map((_, k) => <option key={k} value={k}>নম্বর {bn(k + 1)}</option>)}
                </select>
                <button type="button" onClick={() => moveTo(i, i - 1)} disabled={first} className="hidden h-7 w-7 rounded-lg border text-xs disabled:opacity-30 sm:block" style={{ borderColor: "var(--a-border)" }} aria-label="উপরে">▲</button>
                <button type="button" onClick={() => moveTo(i, i + 1)} disabled={i === slugs.length - 1} className="hidden h-7 w-7 rounded-lg border text-xs disabled:opacity-30 sm:block" style={{ borderColor: "var(--a-border)" }} aria-label="নিচে">▼</button>
                <button type="button" onClick={() => toggle(slug)} className="h-7 w-7 rounded-lg border text-sm" style={{ borderColor: "#f0c9c9", color: "#dc2626" }} aria-label="বাদ দিন" title="বাদ দিন">×</button>
              </div>
            );
          })}
        </div>
      )}

      {/* All products */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <label className="text-xs font-semibold">পণ্য বাছুন</label>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="নাম দিয়ে খুঁজুন…" className="dc-input min-w-[160px] flex-1 py-1.5 text-sm" />
      </div>
      <div className="grid max-h-[340px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
        {shown.map((p) => {
          const n = slugs.indexOf(p.slug);
          const on = n >= 0;
          return (
            <button
              key={p.slug}
              type="button"
              onClick={() => toggle(p.slug)}
              className="relative flex items-center gap-2 rounded-xl border p-1.5 text-left transition"
              style={on
                ? { borderColor: "var(--a-violet)", background: "var(--a-violet-soft)", boxShadow: "0 0 0 2px var(--a-violet-soft)" }
                : { borderColor: "var(--a-border)" }}
              title={on ? "আবার চাপলে বাদ যাবে" : "চাপলে পরের নম্বরে যোগ হবে"}
            >
              <span className="h-11 w-11 shrink-0 overflow-hidden rounded-lg" style={{ background: "var(--a-surface-2)" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.image ? <img src={p.image} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium leading-tight line-clamp-2">{p.name}</span>
                {p.price ? <span className="block text-[11px] dc-muted">৳{p.price}</span> : null}
              </span>
              <span
                className="grid h-6 min-w-[1.5rem] shrink-0 place-items-center rounded-full border px-1 text-[11px] font-bold"
                style={on ? { background: "var(--a-violet)", color: "#fff", borderColor: "var(--a-violet)" } : { borderColor: "var(--a-border)", color: "var(--a-faint)" }}
              >{on ? bn(n + 1) : "+"}</span>
            </button>
          );
        })}
        {shown.length === 0 && <p className="col-span-full p-3 text-center text-sm dc-muted">“{q}” নামে কোনো পণ্য নেই।</p>}
      </div>
    </div>
  );
}
