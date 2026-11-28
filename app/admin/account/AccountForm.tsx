"use client";

import { useState } from "react";
import { changeMyPassword } from "./actions";

export function AccountForm({ first }: { first: boolean }) {
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setNote(null);
    const r = await changeMyPassword(p1, p2);
    setBusy(false);
    if (r.ok) {
      setNote({ ok: true, text: "পাসওয়ার্ড বদলানো হয়েছে ✓" });
      setP1(""); setP2("");
      if (first) window.location.href = "/admin";
    } else setNote({ ok: false, text: r.error || "বদলানো যায়নি" });
  }

  return (
    <form onSubmit={submit} className="dc-card grid max-w-sm gap-3 p-5">
      {first && <p className="rounded-xl p-3 text-sm" style={{ background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>প্রথমবার ঢুকেছেন — শুরু করার আগে নিজের একটা পাসওয়ার্ড দিন।</p>}
      <label className="grid gap-1 text-sm">
        নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)
        <input type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} className="dc-input" required minLength={8} />
      </label>
      <label className="grid gap-1 text-sm">
        আবার লিখুন
        <input type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} className="dc-input" required minLength={8} />
      </label>
      {note && <p className="text-sm" style={{ color: note.ok ? "#15803d" : "#dc2626" }}>{note.text}</p>}
      <button type="submit" disabled={busy} className="dc-btn dc-btn-solid disabled:opacity-50">{busy ? "বদলানো হচ্ছে…" : "পাসওয়ার্ড সেভ করুন"}</button>
    </form>
  );
}
