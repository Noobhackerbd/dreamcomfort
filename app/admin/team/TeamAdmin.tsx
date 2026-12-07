"use client";

import { useEffect, useRef, useState } from "react";
import { getTeam, addManager, setManagerActive, resetManagerPassword, setManagerPhoto } from "./actions";
import { describeActivity } from "@/lib/order-activity-labels";

type Data = Awaited<ReturnType<typeof getTeam>>;
type Member = Data["members"][number];

const bn = (n: number | string) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });

/** Read an image file, crop it square and shrink it to 320 px (JPEG) in the browser. */
function fileToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height), size = 320;
      const c = document.createElement("canvas");
      c.width = size; c.height = size;
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("canvas"));
      // Faces sit in the upper part of a portrait: crop from near the top.
      const sx = (img.width - side) / 2, sy = Math.max(0, (img.height - side) * 0.2);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      resolve(c.toDataURL("image/jpeg", 0.86));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error("ছবি পড়া যায়নি"));
    img.src = URL.createObjectURL(file);
  });
}

function Avatar({ url, name, size = 48 }: { url: string | null; name: string; size?: number }) {
  return url
    ? <img src={url} alt={name} className="shrink-0 rounded-2xl object-cover" style={{ width: size, height: size }} />
    : <span className="flex shrink-0 items-center justify-center rounded-2xl font-bold" style={{ width: size, height: size, background: "var(--a-coral-soft)", color: "var(--a-coral)" }}>{name.trim().charAt(0) || "?"}</span>;
}

export function TeamAdmin() {
  const [d, setD] = useState<Data | null>(null);
  const load = async () => setD(await getTeam());
  useEffect(() => { load(); }, []);

  if (!d) return <div className="dc-card p-5 text-sm dc-muted">লোড হচ্ছে…</div>;

  return (
    <div className="grid gap-4">
      {!d.ownersConfigured && (
        <div className="rounded-xl p-4 text-sm" style={{ background: "#fdeaea", color: "#991b1b" }}>
          <b>আগে একটা জিনিস ঠিক করতে হবে:</b> Vercel → Project → Settings → Environment Variables-এ <code>ADMIN_ALLOWED_EMAILS</code> নেই।
          এটা না থাকলে ওয়েবসাইটে যে কেউ (কাস্টমার অ্যাকাউন্টসহ) লগইন করলেই অ্যাডমিনে ঢুকতে পারে, আর ম্যানেজার আলাদা করা যায় না।
          আপনার নিজের লগইন ইমেইল দিয়ে এটা সেট করে Redeploy করুন, তারপর ম্যানেজার যোগ করুন।
        </div>
      )}
      {!d.ready && (
        <div className="rounded-xl p-4 text-sm" style={{ background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>
          Team চালু করতে Supabase → SQL Editor-এ <code>supabase-migration-staff.sql</code> একবার চালান, তারপর পেজটা রিফ্রেশ করুন।
        </div>
      )}

      <AddManager disabled={!d.ready || !d.ownersConfigured} onDone={load} />

      {d.members.map((m) => <MemberCard key={m.id} m={m} onChange={load} />)}

      {d.ready && (
        <div className="dc-card p-4">
          <h2 className="mb-2 font-bold">সর্বশেষ কাজ (৭ দিন)</h2>
          {d.feed.length === 0 ? <p className="text-sm dc-muted">এখনো কিছু নেই।</p> : (
            <div className="grid">
              {d.feed.map((a, i) => (
                <a key={a.id} href={`/admin/orders/${a.orderId}`} className="flex flex-wrap items-baseline gap-x-2 py-2 text-sm hover:bg-[var(--a-surface-2)]" style={{ borderTop: i ? "1px solid var(--a-border)" : undefined }}>
                  <span className="font-semibold">{a.who}</span>
                  {a.role === "owner" && <span className="text-[11px] dc-muted">মালিক</span>}
                  <span className="font-bold" style={{ color: "var(--a-brand)" }}>{a.orderNumber}</span>
                  <span>{describeActivity(a.action, a.detail)}</span>
                  <span className="ml-auto text-xs dc-muted">{when(a.at)}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AddManager({ disabled, onDone }: { disabled: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setNote(null);
    const r = await addManager({ name, email, password, photo });
    setBusy(false);
    if (r.ok) {
      setNote({ ok: true, text: `যোগ হয়েছে ✓ ${name}-কে ইমেইল আর এই অস্থায়ী পাসওয়ার্ড দিন; প্রথমবার ঢুকে নিজের পাসওয়ার্ড দেবে।` });
      setName(""); setEmail(""); setPassword(""); setPhoto(null); onDone();
    } else setNote({ ok: false, text: r.error || "যোগ করা যায়নি" });
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setOpen(true)} disabled={disabled} className="dc-btn dc-btn-solid disabled:opacity-50">+ ম্যানেজার যোগ করুন</button>
        {note && <span className="text-sm" style={{ color: note.ok ? "#15803d" : "#dc2626" }}>{note.text}</span>}
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="dc-card grid gap-3 p-4">
      <h2 className="font-bold">নতুন ম্যানেজার</h2>
      <div className="flex items-center gap-3">
        <Avatar url={photo} name={name || "?"} size={64} />
        <label className="dc-btn cursor-pointer text-sm">
          ছবি বাছুন
          <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhoto(await fileToAvatar(f)); }} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">নাম<input value={name} onChange={(e) => setName(e.target.value)} className="dc-input" required /></label>
        <label className="grid gap-1 text-sm">লগইন ইমেইল<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="dc-input" required autoComplete="off" /></label>
        <label className="grid gap-1 text-sm">অস্থায়ী পাসওয়ার্ড<input type="text" value={password} onChange={(e) => setPassword(e.target.value)} className="dc-input" required minLength={8} autoComplete="off" /></label>
      </div>
      <p className="text-xs dc-muted">ম্যানেজার শুধু Orders, Abandoned Carts আর “আজকের কাজ” দেখবে। টাকার হিসাব, সেটিংস, ওয়েবসাইট বদলানো আর কাস্টমার ডাউনলোড পাবে না। প্রথমবার ঢুকলে নিজের পাসওয়ার্ড দিতে বলবে।</p>
      {note && <p className="text-sm" style={{ color: note.ok ? "#15803d" : "#dc2626" }}>{note.text}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="dc-btn">বাতিল</button>
        <button type="submit" disabled={busy} className="dc-btn dc-btn-solid disabled:opacity-50">{busy ? "যোগ হচ্ছে…" : "যোগ করুন"}</button>
      </div>
    </form>
  );
}

function MemberCard({ m, onChange }: { m: Member; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pw, setPw] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = async (f: () => Promise<{ ok: boolean; error?: string }>, okText: string) => {
    setBusy(true); setNote(null);
    const r = await f();
    setBusy(false);
    setNote(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error || "হয়নি" });
    if (r.ok) onChange();
  };

  const stats: [string, number, number][] = [
    ["কল", m.today.calls, m.week.calls],
    ["কনফার্ম", m.today.confirmed, m.week.confirmed],
    ["ক্যান্সেল", m.today.cancelled, m.week.cancelled],
    ["কুরিয়ারে", m.today.couriered, m.week.couriered],
    ["নতুন অর্ডার", m.today.created, m.week.created],
    ["এডিট (অর্ডার)", m.today.edits, m.week.edits],
  ];

  return (
    <div className="dc-card p-4" style={{ opacity: m.active ? 1 : 0.7 }}>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => fileRef.current?.click()} title="ছবি বদলান" className="relative">
          <Avatar url={m.avatarUrl} name={m.name} size={56} />
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden"
          onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const p = await fileToAvatar(f); run(() => setManagerPhoto(m.id, p), "ছবি বদলানো হয়েছে ✓"); } }} />
        <div className="min-w-0 flex-1">
          <p className="font-bold leading-tight">{m.name}</p>
          <p className="truncate text-xs dc-muted">{m.email} · ম্যানেজার{m.lastAt ? ` · শেষ কাজ ${when(m.lastAt)}` : ""}</p>
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] font-semibold">
            <span className="rounded-full px-2 py-0.5" style={m.active ? { background: "#e7f6ec", color: "#15803d" } : { background: "#fdeaea", color: "#dc2626" }}>{m.active ? "চালু" : "বন্ধ"}</span>
            {m.mustChangePassword && <span className="rounded-full px-2 py-0.5" style={{ background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>এখনো নিজের পাসওয়ার্ড দেয়নি</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => setPw(pw === null ? "" : null)} className="dc-btn text-sm">পাসওয়ার্ড রিসেট</button>
          <button type="button" disabled={busy}
            onClick={() => { if (m.active ? confirm(`${m.name}-এর অ্যাকাউন্ট বন্ধ করবেন? সাথে সাথে আর ঢুকতে পারবে না।`) : true) run(() => setManagerActive(m.id, !m.active), m.active ? "বন্ধ করা হয়েছে" : "চালু করা হয়েছে"); }}
            className="dc-btn text-sm" style={m.active ? { color: "#b91c1c", borderColor: "#f0c9c9" } : undefined}>{m.active ? "বন্ধ করুন" : "আবার চালু"}</button>
        </div>
      </div>

      {pw !== null && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input value={pw} onChange={(e) => setPw(e.target.value)} placeholder="নতুন অস্থায়ী পাসওয়ার্ড (৮+ অক্ষর)" className="dc-input" style={{ maxWidth: 280 }} autoComplete="off" />
          <button type="button" disabled={busy || (pw?.length ?? 0) < 8} onClick={() => run(() => resetManagerPassword(m.id, pw || ""), "নতুন পাসওয়ার্ড সেট হয়েছে — প্রথমবার ঢুকে নিজেরটা দেবে").then(() => setPw(null))} className="dc-btn dc-btn-solid text-sm disabled:opacity-50">সেভ</button>
        </div>
      )}
      {note && <p className="mt-2 text-sm" style={{ color: note.ok ? "#15803d" : "#dc2626" }}>{note.text}</p>}

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm" style={{ fontVariantNumeric: "tabular-nums" }}>
          <thead>
            <tr className="text-xs dc-muted">
              <th className="py-1 text-left font-medium"></th>
              {stats.map(([k]) => <th key={k} className="px-2 py-1 text-right font-medium">{k}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderTop: "1px solid var(--a-border)" }}>
              <td className="py-1.5 text-xs dc-muted">আজ</td>
              {stats.map(([k, t]) => <td key={k} className="px-2 py-1.5 text-right font-semibold">{bn(t)}</td>)}
            </tr>
            <tr style={{ borderTop: "1px solid var(--a-border)" }}>
              <td className="py-1.5 text-xs dc-muted">৭ দিন</td>
              {stats.map(([k, , w]) => <td key={k} className="px-2 py-1.5 text-right">{bn(w)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>

      {m.cancels.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold">ক্যান্সেলের কারণ (৭ দিন · {bn(m.cancels.length)})</summary>
          <div className="mt-2 grid">
            {m.cancels.map((c, i) => (
              <a key={`${c.orderId}-${c.at}`} href={`/admin/orders/${c.orderId}`} className="flex flex-wrap items-baseline gap-x-2 py-1.5 text-sm hover:bg-[var(--a-surface-2)]" style={{ borderTop: i ? "1px solid var(--a-border)" : undefined }}>
                <span className="font-bold" style={{ color: "var(--a-brand)" }}>{c.orderNumber}</span>
                <span style={c.reason ? undefined : { color: "#b45309" }}>{c.reason || "কারণ লেখা নেই (আগের)"}</span>
                <span className="ml-auto text-xs dc-muted">{when(c.at)}</span>
              </a>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
