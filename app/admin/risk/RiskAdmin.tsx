"use client";
// app/admin/risk/RiskAdmin.tsx — see page.tsx.
import { useState, useTransition } from "react";
import { saveRiskSettings, retrainRiskNow } from "./actions";
import type { RiskSettings } from "@/lib/order-risk";

const TIER: Record<string, { label: string; fg: string; bg: string }> = {
  safe: { label: "নিরাপদ", fg: "#067647", bg: "#ecfdf3" },
  normal: { label: "সাধারণ", fg: "#344054", bg: "#f2f4f7" },
  caution: { label: "সতর্ক", fg: "#b54708", bg: "#fffaeb" },
  risky: { label: "ঝুঁকি বেশি", fg: "#b42318", bg: "#fef3f2" },
};
const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
const day = (s?: string) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }) : "—");

export function RiskAdmin({ stats, signs, settings, smsOn, hiProducts }: {
  stats: any; signs: { key: string; label: string; w: number }[]; settings: RiskSettings; smsOn: boolean; hiProducts: number;
}) {
  const [s, setS] = useState<RiskSettings>(settings);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [trainMsg, setTrainMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [training, startTrain] = useTransition();
  const set = <K extends keyof RiskSettings>(k: K, v: RiskSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const total = (stats.tiers ?? []).reduce((n: number, t: any) => n + (t.n || 0), 0) || 1;

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1>রিটার্ন ঝুঁকি</h1>
        <p className="mt-1 text-[13.5px] dc-muted">প্রতিটা পেন্ডিং অর্ডারে "রিটার্নের সম্ভাবনা" এই হিসাব থেকে আসে। আমাদের নিজেদের ডেলিভারি আর রিটার্ন থেকে শেখা; প্রতি মাসে নিজে আবার শেখে।</p>
      </div>

      <section className="dc-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-semibold">শেষ ৩০ দিনে কতটা মিলেছে</p>
            <p className="text-[12.5px] dc-muted mt-0.5">
              শেখা {day(stats.fittedAt)} · {Number(stats.n || 0).toLocaleString("en-US")}টা অর্ডার থেকে · পরীক্ষা {day(stats.testFrom)}–{day(stats.testTo)}-এর {Number(stats.testN || 0).toLocaleString("en-US")}টা অর্ডারে, যেগুলো মডেল আগে দেখেনি
              {stats.kept ? " · নতুন হিসাব আগেরটার চেয়ে ভালো হয়নি, তাই আগেরটাই চলছে" : ""}
            </p>
          </div>
          <button type="button" disabled={training} onClick={() => startTrain(async () => { const r: any = await retrainRiskNow(); setTrainMsg(r?.message || "Done."); })}
            className="dc-btn shrink-0 disabled:opacity-60">{training ? "শিখছে… (৩০ সেকেন্ড)" : "এখনই আবার শেখাও"}</button>
        </div>
        {trainMsg && <p className="mt-2 text-[12.5px] rounded-lg px-3 py-2" style={{ background: "var(--a-surface-2)" }}>{trainMsg}</p>}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left dc-muted text-[12px]"><th className="py-1.5 font-medium">স্তর</th><th className="font-medium text-right">অর্ডার</th><th className="font-medium text-right">হিসাব বলেছিল</th><th className="font-medium text-right">আসলে ফেরত</th></tr></thead>
            <tbody>
              {(stats.tiers ?? []).map((t: any) => (
                <tr key={t.tier} className="border-t" style={{ borderColor: "var(--a-border-2)" }}>
                  <td className="py-2"><span className="rounded-full px-2 py-0.5 text-[12px] font-semibold" style={{ background: TIER[t.tier]?.bg, color: TIER[t.tier]?.fg }}>{TIER[t.tier]?.label ?? t.tier}</span></td>
                  <td className="text-right tabular-nums">{t.n} <span className="dc-muted">({Math.round((t.n / total) * 100)}%)</span></td>
                  <td className="text-right tabular-nums">{pct(t.predicted)}</td>
                  <td className="text-right tabular-nums font-semibold">{pct(t.actual)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12px] dc-muted">ঝুঁকি আলাদা করার ক্ষমতা (AUC): <b>{Number(stats.auc || 0).toFixed(2)}</b> — 0.50 মানে আন্দাজ, 1.00 মানে নিখুঁত; 0.70+ কাজের।</p>
      </section>

      <section className="dc-card p-4">
        <p className="font-semibold">কোন লক্ষণ কতটা ধরে</p>
        <p className="text-[12.5px] dc-muted mt-0.5">“×২” মানে ওই লক্ষণ থাকলে ফেরত আসার সম্ভাবনা (odds) প্রায় দ্বিগুণ।{hiProducts ? ` রিটার্ন বেশি এমন পণ্য: ${hiProducts}টা।` : ""}</p>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
          {signs.map((g) => {
            const m = Math.exp(g.w);
            const up = g.w >= 0;
            return (
              <li key={g.key} className="flex items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-[13px]" style={{ background: "var(--a-surface-2)" }}>
                <span className="min-w-0 truncate">{g.label}</span>
                <span className="shrink-0 font-semibold tabular-nums" style={{ color: up ? "#b42318" : "#067647" }}>{up ? `×${m.toFixed(1)}` : `×${m.toFixed(2)}`}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="dc-card p-4 space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={s.smsOn} onChange={(e) => set("smsOn", e.target.checked)} className="mt-1 h-4 w-4 accent-blue-600" />
          <span>
            <span className="font-semibold block">ঝুঁকিপূর্ণ অর্ডারে bKash অগ্রিম চেয়ে SMS</span>
            <span className="text-[12.5px] dc-muted">অর্ডারের ১৫ মিনিট পর একবারই যায় (কুরিয়ার আর ঠিকানা চেক হয়ে যাওয়ার পর)। অর্ডার কার্ডে দেখাবে “অগ্রিম চেয়ে SMS গেছে” — টাকা পেলে কনফার্ম করুন।</span>
            {!smsOn && <span className="mt-1 block text-[12.5px] font-semibold" style={{ color: "#b42318" }}>Admin → SMS বন্ধ আছে — ওটা চালু না করলে SMS যাবে না।</span>}
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="কত % ঝুঁকি থেকে">
            <select className="dc-input" value={String(s.smsAbove)} onChange={(e) => set("smsAbove", Number(e.target.value))}>
              {[0.2, 0.25, 0.3, 0.35, 0.4, 0.5].map((v) => <option key={v} value={v}>{Math.round(v * 100)}% বা বেশি</option>)}
            </select>
          </Field>
          <Field label="bKash নম্বর"><input className="dc-input" inputMode="numeric" value={s.bkash} onChange={(e) => set("bkash", e.target.value)} placeholder="01XXXXXXXXX" /></Field>
          <Field label="অগ্রিম (৳)"><input className="dc-input" inputMode="numeric" value={String(s.advance)} onChange={(e) => set("advance", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
        </div>
        <Field label="SMS-এর লেখা — {order} {amount} {bkash} {name} নিজে বসে যাবে">
          <textarea className="dc-input" rows={3} value={s.smsText} onChange={(e) => set("smsText", e.target.value)} />
        </Field>
      </section>

      <section className="dc-card p-4 space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={s.suppressOn} onChange={(e) => set("suppressOn", e.target.checked)} className="mt-1 h-4 w-4 accent-blue-600" />
          <span>
            <span className="font-semibold block">ঝুঁকিপূর্ণ অর্ডারের Purchase Meta/TikTok-এ পাঠাবে না</span>
            <span className="text-[12.5px] dc-muted">অ্যাড তখন শুধু সেই ধরনের কাস্টমার খোঁজা শিখবে যারা পার্সেল রিসিভ করে। এখনকার কুরিয়ার-রেট সীমা (Settings) আগের মতোই কাজ করবে। Tracking Health-এ কারণ দেখাবে “return-risk-xx%”।</span>
          </span>
        </label>
        <Field label="কত % ঝুঁকি থেকে">
          <select className="dc-input max-w-[14rem]" value={String(s.suppressAbove)} onChange={(e) => set("suppressAbove", Number(e.target.value))}>
            {[0.2, 0.25, 0.3, 0.35, 0.4, 0.5].map((v) => <option key={v} value={v}>{Math.round(v * 100)}% বা বেশি</option>)}
          </select>
        </Field>
      </section>

      {msg && <p className="rounded-lg px-3 py-2 text-[13px]" style={{ background: msg.ok ? "var(--a-ok-soft)" : "#fef3f2", color: msg.ok ? "var(--a-ok)" : "#b42318" }}>{msg.text}</p>}
      <button type="button" disabled={pending} onClick={() => start(async () => { const r = await saveRiskSettings(s); setMsg(r.ok ? { ok: true, text: "সেভ হয়েছে ✓" } : { ok: false, text: r.error }); })}
        className="h-11 rounded-xl px-6 font-semibold text-white disabled:opacity-60" style={{ background: "var(--a-primary)" }}>{pending ? "সেভ হচ্ছে…" : "সেভ করুন"}</button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="block text-[12px] font-medium dc-muted mb-1">{label}</span>{children}</label>;
}
