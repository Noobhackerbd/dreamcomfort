"use client";

// Settings → Courier: the CarryBee / Pathao switch and the Pathao merchant API details.
// The Pathao secret and password are never sent to the browser: the boxes stay empty and
// an empty box keeps what is saved.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveCourierChoice, savePathaoSettings, findPathaoStores } from "./actions";
import type { CourierName } from "@/lib/courier-names";

export type PathaoForm = {
  env: string; clientId: string; username: string; storeId: string; defaultWeight: number;
  hasSecret: boolean; hasPassword: boolean;
};

const cls = "dc-input";
const lbl = "block text-[13px] font-medium dc-muted mb-1";

export function CourierSettings({ active: initialActive, ready, pathao }: {
  active: CourierName; ready: Record<CourierName, boolean>; pathao: PathaoForm;
}) {
  const router = useRouter();
  const [active, setActive] = useState<CourierName>(initialActive);
  const [swBusy, setSwBusy] = useState(false);
  const [swMsg, setSwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [pt, setPt] = useState(pathao);
  const [secret, setSecret] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [stores, setStores] = useState<{ id: string; name: string; address: string; active: boolean; isDefault: boolean }[] | null>(null);
  const [finding, setFinding] = useState(false);

  async function choose(c: CourierName) {
    if (c === active) return;
    if (!ready[c]) { setSwMsg({ ok: false, text: `${c} এখনো সেটআপ করা হয়নি। নিচে তথ্য দিয়ে সেভ করুন, তারপর সুইচ করুন।` }); return; }
    setSwBusy(true); setSwMsg(null);
    const r = await saveCourierChoice(c);
    setSwBusy(false);
    if (!r.ok) { setSwMsg({ ok: false, text: r.error || "সেভ হয়নি।" }); return; }
    setActive(c);
    setSwMsg({ ok: true, text: `এখন থেকে নতুন পার্সেল যাবে ${c}-এ। আগে পাঠানো অর্ডার যার যার কুরিয়ারেই থাকবে।` });
    router.refresh();
  }

  async function save() {
    setBusy(true); setMsg(null);
    const r = await savePathaoSettings({ ...pt, clientSecret: secret, password });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error || "সেভ হয়নি।" }); return; }
    setPt({ ...pt, hasSecret: pt.hasSecret || !!secret, hasPassword: pt.hasPassword || !!password });
    setSecret(""); setPassword("");
    setMsg({ ok: true, text: "সেভ হয়েছে ✓" });
    router.refresh();
  }

  async function find() {
    setFinding(true); setMsg(null);
    const r = await findPathaoStores();
    setFinding(false);
    if (!r.ok) { setMsg({ ok: false, text: `Pathao: ${r.error}` }); return; }
    setStores(r.stores || []);
    if (!pt.storeId) {
      const def = (r.stores || []).find((s) => s.isDefault && s.active) || (r.stores || []).find((s) => s.active);
      if (def) setPt({ ...pt, storeId: def.id });
    }
  }

  const ptReady = !!(pt.clientId && pt.username && pt.hasSecret && pt.hasPassword);

  return (
    <div className="max-w-2xl mb-5 space-y-5">
      <section className="dc-card p-5">
        <div className="flex items-center gap-2.5 mb-1">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-base shrink-0" style={{ background: "#eef2ff", color: "#4f46e5" }}>🚚</span>
          <h2 className="font-bold text-[15.5px]">কুরিয়ার সুইচ</h2>
        </div>
        <p className="text-xs dc-muted mb-4 leading-relaxed">
          নতুন অর্ডার কোন কুরিয়ারে যাবে। কনফার্মে অটো-পাঠানো, &ldquo;Direct Send&rdquo; বাটন আর লেবেল এটা মেনে চলে। আগে পাঠানো পার্সেলের স্ট্যাটাস, রিসেন্ড আর লেবেল তার নিজের কুরিয়ার থেকেই আসে। অর্ডার কার্ডে চাইলে একটা অর্ডার অন্য কুরিয়ারেও পাঠাতে পারবেন।
        </p>
        <div role="radiogroup" aria-label="Active courier" className="grid grid-cols-2 gap-2">
          {(["CarryBee", "Pathao"] as CourierName[]).map((c) => {
            const on = active === c;
            return (
              <button key={c} type="button" role="radio" aria-checked={on} disabled={swBusy} onClick={() => choose(c)}
                className="rounded-xl border-2 px-4 py-3 text-left transition disabled:opacity-60"
                style={{ borderColor: on ? "var(--a-violet)" : "var(--a-border, #e5e7eb)", background: on ? "rgba(124,58,237,.06)" : "transparent" }}>
                <span className="flex items-center justify-between gap-2">
                  <span className="font-bold">{c === "CarryBee" ? "🐝" : "🛵"} {c}</span>
                  {on && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 text-white" style={{ background: "var(--a-violet)" }}>চালু</span>}
                </span>
                <span className="mt-1 block text-[11.5px]" style={{ color: ready[c] ? "var(--a-ok)" : "var(--a-warn)" }}>
                  {ready[c] ? "✓ সেটআপ করা" : "✗ সেটআপ বাকি"}
                </span>
              </button>
            );
          })}
        </div>
        {swMsg && <p className="mt-3 text-sm" style={{ color: swMsg.ok ? "var(--a-ok)" : "#dc2626" }}>{swMsg.text}</p>}
      </section>

      <section className="dc-card p-5">
        <div className="flex items-center gap-2.5 mb-1">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-base shrink-0" style={{ background: "#fdecec", color: "#e11d48" }}>🛵</span>
          <h2 className="font-bold text-[15.5px]">Pathao courier</h2>
        </div>
        <p className="text-xs dc-muted mb-4 leading-relaxed">
          Pathao Merchant → Developers API থেকে Client ID / Secret। ইমেইল আর পাসওয়ার্ড হলো আপনার Pathao মার্চেন্ট লগইন। Secret আর পাসওয়ার্ড সেভ হওয়ার পর আর দেখানো হয় না, বক্স খালি রাখলে আগেরটাই থাকে।
        </p>
        <div className="space-y-3">
          <div>
            <label className={lbl} htmlFor="pt-env">Environment</label>
            <select id="pt-env" value={pt.env === "sandbox" ? "sandbox" : "production"} onChange={(e) => setPt({ ...pt, env: e.target.value })} className={cls}>
              <option value="production">Production (live)</option>
              <option value="sandbox">Sandbox (test)</option>
            </select>
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            <div><label className={lbl} htmlFor="pt-id">Client ID</label><input id="pt-id" value={pt.clientId} onChange={(e) => setPt({ ...pt, clientId: e.target.value })} className={cls} autoComplete="off" /></div>
            <div>
              <label className={lbl} htmlFor="pt-secret">Client Secret</label>
              <input id="pt-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} className={cls} autoComplete="new-password"
                placeholder={pt.hasSecret ? "সেভ করা আছে ••••" : "Client Secret"} />
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            <div><label className={lbl} htmlFor="pt-user">মার্চেন্ট লগইন ইমেইল</label><input id="pt-user" type="email" value={pt.username} onChange={(e) => setPt({ ...pt, username: e.target.value })} className={cls} autoComplete="off" /></div>
            <div>
              <label className={lbl} htmlFor="pt-pass">মার্চেন্ট পাসওয়ার্ড</label>
              <input id="pt-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={cls} autoComplete="new-password"
                placeholder={pt.hasPassword ? "সেভ করা আছে ••••" : "পাসওয়ার্ড"} />
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className={lbl} htmlFor="pt-store">Store ID (পিকআপ স্টোর)</label>
              <div className="flex gap-2">
                <input id="pt-store" inputMode="numeric" value={pt.storeId} onChange={(e) => setPt({ ...pt, storeId: e.target.value })} className={cls} />
                <button type="button" onClick={find} disabled={finding || !ptReady} className="dc-btn shrink-0 disabled:opacity-50" title={ptReady ? "" : "আগে লগইন তথ্য সেভ করুন"}>
                  {finding ? "খুঁজছি…" : "স্টোর খুঁজুন"}
                </button>
              </div>
            </div>
            <div>
              <label className={lbl} htmlFor="pt-w">পার্সেল ওজন (kg)</label>
              <input id="pt-w" type="number" step="0.1" min="0.5" max="10" value={pt.defaultWeight}
                onChange={(e) => setPt({ ...pt, defaultWeight: Number(e.target.value) })} className={cls} inputMode="decimal" />
            </div>
          </div>
          {stores && (
            <div className="rounded-xl border p-2 text-sm space-y-1" style={{ borderColor: "var(--a-border, #e5e7eb)" }}>
              {stores.length === 0 && <p className="dc-muted px-2 py-1">কোনো স্টোর নেই। Pathao মার্চেন্ট প্যানেলে একটা স্টোর বানান (অনুমোদনে প্রায় ১ ঘণ্টা লাগে)।</p>}
              {stores.map((s) => (
                <label key={s.id} className="flex items-start gap-2 rounded-lg px-2 py-1.5 cursor-pointer" style={{ background: pt.storeId === s.id ? "rgba(124,58,237,.06)" : undefined }}>
                  <input type="radio" name="pt-store-pick" checked={pt.storeId === s.id} onChange={() => setPt({ ...pt, storeId: s.id })} className="mt-1" />
                  <span>
                    <b>{s.name}</b> <span className="font-mono text-xs dc-muted">#{s.id}</span>
                    {s.isDefault && <span className="ml-1 text-[11px]" style={{ color: "var(--a-ok)" }}>ডিফল্ট</span>}
                    {!s.active && <span className="ml-1 text-[11px]" style={{ color: "var(--a-warn)" }}>বন্ধ</span>}
                    <span className="block text-xs dc-muted">{s.address}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button onClick={save} disabled={busy} className="dc-btn dc-btn-solid disabled:opacity-60" style={{ background: "var(--a-violet)", borderColor: "var(--a-violet)" }}>
            {busy ? "Saving…" : "Save"}
          </button>
          {msg && <span className="text-sm" style={{ color: msg.ok ? "var(--a-ok)" : "#dc2626" }}>{msg.text}</span>}
        </div>
        <p className="mt-3 text-xs dc-muted">
          Status:{" "}
          {ptReady && pt.storeId
            ? <span className="font-semibold" style={{ color: "var(--a-ok)" }}>✓ Configured</span>
            : <span className="font-semibold" style={{ color: "var(--a-warn)" }}>✗ {ptReady ? "Store ID বাকি" : "Incomplete"}</span>}
        </p>
      </section>
    </div>
  );
}
