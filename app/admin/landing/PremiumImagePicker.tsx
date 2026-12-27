"use client";

// Admin → Landing page: the photo with the "PREMIUM QUALITY" tag on the landing page
// ("কেন ড্রিম কমফোর্ট…" section). Upload a photo or tap one of the chosen products' photos.
import { useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/ssr-browser";

export async function uploadLandingImage(file: File): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `landing/${Date.now()}-${Math.floor(Math.random() * 1e6)}.${ext}`;
  const { error } = await supabase.storage.from("product-images").upload(path, file, { cacheControl: "3600" });
  if (error) return null;
  return supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

export function PremiumImagePicker({
  value, onChange, fallback, fallbackLabel, suggestions,
}: {
  value: string;
  onChange: (url: string) => void;
  /** What the page shows when nothing is set. */
  fallback: string;
  fallbackLabel: string;
  /** Photos of the products on this page — one tap to use. */
  suggestions: string[];
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shown = value || fallback;
  const picks = Array.from(new Set(suggestions.filter((u) => u && /^https:\/\/[a-z0-9-]+\.supabase\.co\//i.test(u)))).slice(0, 8);

  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl" style={{ background: "var(--a-surface-2)", border: "1px solid var(--a-border)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {shown ? <img src={shown} alt="" className="h-full w-full object-cover" /> : null}
        <span className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full text-center text-[6px] font-extrabold leading-tight text-white" style={{ background: "#2F90CC" }}>PREMIUM<br />QUALITY</span>
        {!value && <span className="absolute inset-x-0 bottom-0 bg-black/55 px-1 py-0.5 text-center text-[10px] text-white">{fallbackLabel}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <label className="dc-btn cursor-pointer text-xs py-1.5">
            {busy ? "আপলোড হচ্ছে…" : value ? "অন্য ছবি আপলোড" : "ছবি আপলোড"}
            <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setBusy(true); setErr(null);
              const url = await uploadLandingImage(f);
              setBusy(false);
              if (url) onChange(url); else setErr("আপলোড হয়নি — আবার চেষ্টা করুন।");
            }} />
          </label>
          {value && <button type="button" onClick={() => onChange("")} className="text-xs" style={{ color: "#dc2626" }}>আগের ছবিতে ফেরত</button>}
        </div>
        {picks.length > 0 && (
          <>
            <p className="mt-2 mb-1 text-[11px] dc-muted">অথবা পণ্যের ছবি থেকে একটা চাপুন:</p>
            <div className="flex flex-wrap gap-1.5">
              {picks.map((u) => (
                <button key={u} type="button" onClick={() => onChange(u)} className="h-12 w-12 overflow-hidden rounded-lg"
                  style={value === u ? { outline: "2px solid var(--a-violet)", outlineOffset: 1 } : { border: "1px solid var(--a-border)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </>
        )}
        {err && <p className="mt-1 text-xs" style={{ color: "#dc2626" }}>{err}</p>}
        <p className="mt-2 text-[11px] dc-muted">বর্গাকার (১:১) ছবি সবচেয়ে ভালো দেখায়। সেভ চাপলে পেজে বসবে।</p>
      </div>
    </div>
  );
}
