"use client";

// Asked whenever an order is set to "Cancelled": why? (Admin → Team shows the reasons.)
import { useState } from "react";

const QUICK = [
  "কাস্টমার নিবে না",
  "ফোন ধরে না / বন্ধ",
  "দাম বেশি বলছে",
  "ভুল / ডুপ্লিকেট অর্ডার",
  "অন্য জায়গা থেকে কিনেছে",
  "ডেলিভারি দেরি হবে বলে",
  "ফেক অর্ডার",
];

export function CancelReasonModal({ orderLabel, busy, error, onCancel, onConfirm }: {
  orderLabel?: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const reason = [picked, text.trim()].filter(Boolean).join(" — ");

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4" onClick={() => !busy && onCancel()}>
      <div className="dc-card w-full max-w-sm p-5" style={{ background: "var(--a-surface, #fff)" }} onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 text-lg font-bold">{orderLabel ? `${orderLabel} ক্যান্সেল করবেন?` : "অর্ডার ক্যান্সেল করবেন?"}</h3>
        <p className="mb-3 text-sm dc-muted">কেন ক্যান্সেল হচ্ছে লিখুন — কারণ ছাড়া ক্যান্সেল হবে না।</p>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {QUICK.map((q) => (
            <button key={q} type="button" onClick={() => setPicked(picked === q ? null : q)}
              className="rounded-full border px-2.5 py-1 text-xs"
              style={picked === q ? { background: "#fdeaea", borderColor: "#f0b4b4", color: "#b91c1c", fontWeight: 600 } : { borderColor: "var(--a-border, #e5e7eb)" }}>
              {q}
            </button>
          ))}
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={300}
          placeholder={picked ? "আরও কিছু বলার থাকলে (ঐচ্ছিক)" : "কারণ লিখুন…"} className="dc-input mb-3 w-full" />
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="dc-btn">ফিরে যান</button>
          <button type="button" onClick={() => onConfirm(reason)} disabled={busy || reason.length < 3}
            className="dc-btn disabled:opacity-50" style={{ background: "#dc2626", borderColor: "#dc2626", color: "#fff" }}>
            {busy ? "…" : "হ্যাঁ, ক্যান্সেল করুন"}
          </button>
        </div>
      </div>
    </div>
  );
}
