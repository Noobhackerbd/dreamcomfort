"use client";

// Admin → Landing → Design: switch the pillow landing pages between the new design and the
// original one, and see when each period started (with a link to compare it in Analytics).
import { useState, useTransition } from "react";
import { saveLandingDesign } from "./actions";

type D = "new" | "old";
const DHAKA = 6 * 3600 * 1000;
const day = (iso: string) => new Date(new Date(iso).getTime() + DHAKA).toISOString().slice(0, 10);
const when = (iso: string) => {
  const s = new Date(new Date(iso).getTime() + DHAKA).toISOString();
  return `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`;
};
const NAME: Record<D, string> = { new: "নতুন ডিজাইন", old: "পুরনো ডিজাইন" };

export function DesignSwitch({ initial, history }: { initial: D; history: { design: D; at: string }[] }) {
  const [design, setDesign] = useState<D>(initial);
  const [hist, setHist] = useState(history);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const pick = (d: D) => {
    if (d === design || pending) return;
    const prev = design;
    setDesign(d);
    setMsg(null);
    start(async () => {
      const r = await saveLandingDesign(d);
      if (!r.ok) { setDesign(prev); setMsg(r.error ?? "সেভ হয়নি।"); return; }
      setHist((h) => [...h, { design: d, at: new Date().toISOString() }].slice(-20));
      setMsg(`${NAME[d]} চালু হয়েছে — ১ মিনিটের মধ্যে সব ল্যান্ডিং পেজে দেখাবে।`);
    });
  };

  // Periods for comparison: each switch → the next switch (or today).
  const today = day(new Date().toISOString());
  const periods = hist.map((h, i) => ({ design: h.design, from: day(h.at), to: hist[i + 1] ? day(hist[i + 1].at) : today, at: h.at })).reverse().slice(0, 6);

  const opt = (d: D, sub: string) => {
    const on = design === d;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => pick(d)}
        disabled={pending}
        className="flex-1 rounded-xl border-2 p-3 text-left transition disabled:opacity-60"
        style={on ? { borderColor: "var(--a-violet)", background: "var(--a-violet-soft)" } : { borderColor: "var(--a-border)", background: "var(--a-surface)" }}
      >
        <span className="flex items-center gap-2">
          <span className="grid h-5 w-5 place-items-center rounded-full border-2" style={{ borderColor: on ? "var(--a-violet)" : "var(--a-faint)" }}>
            {on && <span className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--a-violet)" }} />}
          </span>
          <span className="text-sm font-bold">{NAME[d]}</span>
          {on && <span className="ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold text-white" style={{ background: "var(--a-violet)" }}>চালু</span>}
        </span>
        <span className="mt-1 block text-[12px] dc-muted">{sub}</span>
      </button>
    );
  };

  return (
    <section className="dc-card p-4 mb-6 max-w-3xl">
      <h2 className="text-base font-bold">ল্যান্ডিং ডিজাইন (টেস্টের জন্য)</h2>
      <p className="text-[12px] dc-muted mt-0.5 mb-3">প্রেগনেন্সি পিলোর সব ল্যান্ডিং পেজে (/landing, /landing2 …) একসাথে বদলাবে। প্রোডাক্ট, দাম, অর্ডার ফর্ম আর পিক্সেল দুটোতেই একই।</p>
      <div role="radiogroup" aria-label="Landing design" className="flex flex-col sm:flex-row gap-2">
        {opt("new", "সাদা ব্যাকগ্রাউন্ড, সবুজ বাটন, এক লাইনে একটা কালার")}
        {opt("old", "আগের গোলাপি ডিজাইন — হুবহু আগের মতো")}
      </div>
      {msg && <p className="mt-2 text-[12px] font-semibold" style={{ color: msg.includes("হয়নি") || msg.includes("ব্যর্থ") ? "#dc2626" : "#15803d" }}>{msg}</p>}
      {periods.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] font-semibold dc-muted uppercase tracking-wide mb-1.5">কোন সময়ে কোন ডিজাইন — তুলনা করুন</p>
          <ul className="space-y-1 text-[12px]">
            {periods.map((p) => (
              <li key={p.at} className="flex flex-wrap items-center gap-x-2">
                <b>{NAME[p.design]}</b>
                <span className="dc-muted">{when(p.at)} থেকে</span>
                <a href={`/admin/analytics?from=${p.from}&to=${p.to}`} className="font-semibold hover:underline" style={{ color: "var(--a-violet)" }}>Analytics-এ দেখুন →</a>
              </li>
            ))}
          </ul>
          <p className="text-[11px] dc-muted mt-1.5">ঠিকমতো তুলনার জন্য প্রতিটা ডিজাইন অন্তত ৫–৭ দিন চালান, আর অ্যাড বাজেট একই রাখুন।</p>
        </div>
      )}
    </section>
  );
}
