"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase/ssr-browser";
import { saveLanding } from "./actions";
import { ProductOrderPicker } from "./ProductOrderPicker";
import { PremiumImagePicker } from "./PremiumImagePicker";
import type { LandingConfig } from "@/lib/landing";

interface ProductOpt { slug: string; name: string; price?: number; image?: string | null; images?: string[] }

const cls = "dc-input py-2";

async function uploadImage(file: File): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  const ext = file.name.split(".").pop();
  const path = `landing/${Date.now()}-${Math.floor(Math.random() * 1e6)}.${ext}`;
  const { error } = await supabase.storage.from("product-images").upload(path, file, { cacheControl: "3600" });
  if (error) return null;
  return supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

export function LandingEditor({
  initial,
  products,
  defaultWhy = "/dc-why.jpg",
}: {
  initial: LandingConfig;
  products: ProductOpt[];
  defaultWhy?: string;
}) {
  const router = useRouter();
  const [c, setC] = useState<LandingConfig>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const slugs = c.productSlugs ?? [];
  const bySlug = new Map(products.map((p) => [p.slug, p]));

  function setSlugs(next: string[]) {
    setC((prev) => ({ ...prev, productSlugs: next, productSlug: next[0] ?? "" }));
    setSaved(false);
  }
  function set<K extends keyof LandingConfig>(key: K, value: LandingConfig[K]) {
    setC((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const res = await saveLanding(c);
      if (!res?.ok) { setSaveError(res?.error || "Save failed."); return; }
      setSaved(true);
      router.refresh();
    } catch (e: any) {
      setSaveError(e?.message || "Save failed.");
    } finally {
      setSaving(false);
    }
  }


  return (
    <div className="space-y-5 max-w-3xl">
      {/* Hero product + logo */}
      <section className="dc-card p-5 space-y-3">
        <h2 className="font-bold text-[15px]">Main products &amp; logo</h2>
        <div>
          <p className="text-xs dc-muted mb-2">কোনো পণ্য না বাছলে সব চালু পণ্য দেখাবে।</p>
          <ProductOrderPicker value={slugs} onChange={setSlugs} products={products} />
          {products.length === 0 && <p className="mt-2 text-sm dc-muted">No products — <a href="/admin/products" className="underline" style={{ color: "var(--a-brand)" }}>add a product</a> first.</p>}
          
        </div>
        <div>
          <label className="block text-sm font-medium dc-muted mb-1">Logo</label>
          <div className="flex items-center gap-3">
            {c.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.logoUrl} alt="logo" className="h-10 w-auto object-contain rounded p-1" style={{ border: "1px solid var(--a-border)" }} />
            )}
            <label className="text-sm cursor-pointer" style={{ color: "var(--a-brand)" }}>
              {c.logoUrl ? "Change" : "Upload"} {busy && "…"}
              <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                const f = e.target.files?.[0]; if (!f) return; setBusy(true);
                const url = await uploadImage(f); setBusy(false); if (url) set("logoUrl", url);
              }} />
            </label>
            {c.logoUrl && <button onClick={() => set("logoUrl", "")} className="text-sm" style={{ color: "#dc2626" }}>Remove</button>}
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium dc-muted mb-1">“PREMIUM QUALITY” ট্যাগের ছবি (মেইন ল্যান্ডিং)</label>
          <PremiumImagePicker
            value={c.whyImage || ""}
            onChange={(url) => set("whyImage", url)}
            fallback={defaultWhy}
            fallbackLabel="এখনকার ছবি"
            suggestions={slugs.flatMap((sl) => bySlug.get(sl)?.images ?? [])}
          />
          <p className="mt-1 text-[11px] dc-muted">অন্য ল্যান্ডিং পেজে আলাদা ছবি না দিলে এটাই দেখাবে।</p>
        </div>
      </section>

      {/* Headline / copy */}
      <section className="dc-card p-5 space-y-3">
        <h2 className="font-bold text-[15px]">Headline &amp; text</h2>
        <div><label className="block text-sm font-medium dc-muted mb-1">Headline</label><input value={c.headline} onChange={(e) => set("headline", e.target.value)} className={cls} /></div>
        <div><label className="block text-sm font-medium dc-muted mb-1">Sub-headline</label><textarea value={c.subheadline} onChange={(e) => set("subheadline", e.target.value)} rows={2} className={cls} /></div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="block text-sm font-medium dc-muted mb-1">Urgency text</label><input value={c.urgencyText} onChange={(e) => set("urgencyText", e.target.value)} className={cls} /></div>
          <div><label className="block text-sm font-medium dc-muted mb-1">Stat (e.g. 5000+ happy moms)</label><input value={c.statText} onChange={(e) => set("statText", e.target.value)} className={cls} /></div>
          <div><label className="block text-sm font-medium dc-muted mb-1">Button text (CTA)</label><input value={c.ctaText} onChange={(e) => set("ctaText", e.target.value)} className={cls} /></div>
        </div>
      </section>

      {/* Hero images note */}
      <section className="dc-card p-5">
        <h2 className="font-bold text-[15px] mb-1">Hero images (slider)</h2>
        <p className="text-sm dc-muted">The hero slider is built from each <b>product&apos;s own images</b>. For a multi-image slideshow, <a href="/admin/products" className="underline" style={{ color: "var(--a-brand)" }}>edit the product</a> and upload multiple images — they show as a slideshow when the customer picks that product.</p>
      </section>

      {/* Badges */}
      <section className="dc-card p-5">
        <h2 className="font-bold text-[15px] mb-2">Badges / promises</h2>
        {c.badges.map((b, idx) => (
          <div key={idx} className="flex gap-2 mb-2">
            <input value={b} onChange={(e) => set("badges", c.badges.map((x, i) => i === idx ? e.target.value : x))} className={cls} />
            <button onClick={() => set("badges", c.badges.filter((_, i) => i !== idx))} className="text-sm px-2" style={{ color: "#dc2626" }}>✕</button>
          </div>
        ))}
        <button onClick={() => set("badges", [...c.badges, ""])} className="text-sm" style={{ color: "var(--a-violet)" }}>+ Add badge</button>
      </section>

      {/* Benefits */}
      <section className="dc-card p-5">
        <h2 className="font-bold text-[15px] mb-2">Benefits</h2>
        {c.benefits.map((b, idx) => (
          <div key={idx} className="grid grid-cols-[60px_1fr_1fr_auto] gap-2 mb-2 items-center">
            <input value={b.icon} onChange={(e) => set("benefits", c.benefits.map((x, i) => i === idx ? { ...x, icon: e.target.value } : x))} placeholder="🛌" className={cls} />
            <input value={b.title} onChange={(e) => set("benefits", c.benefits.map((x, i) => i === idx ? { ...x, title: e.target.value } : x))} placeholder="Title" className={cls} />
            <input value={b.text} onChange={(e) => set("benefits", c.benefits.map((x, i) => i === idx ? { ...x, text: e.target.value } : x))} placeholder="Description" className={cls} />
            <button onClick={() => set("benefits", c.benefits.filter((_, i) => i !== idx))} className="text-sm" style={{ color: "#dc2626" }}>✕</button>
          </div>
        ))}
        <button onClick={() => set("benefits", [...c.benefits, { icon: "✅", title: "", text: "" }])} className="text-sm" style={{ color: "var(--a-violet)" }}>+ Add benefit</button>
      </section>

      {/* Guarantee */}
      <section className="dc-card p-5 space-y-3">
        <h2 className="font-bold text-[15px]">Guarantee</h2>
        <input value={c.guaranteeTitle} onChange={(e) => set("guaranteeTitle", e.target.value)} placeholder="Guarantee title" className={cls} />
        <textarea value={c.guaranteeText} onChange={(e) => set("guaranteeText", e.target.value)} rows={2} placeholder="Guarantee description" className={cls} />
      </section>

      {/* Reviews */}
      <section className="dc-card p-5">
        <h2 className="font-bold text-[15px] mb-2">Reviews</h2>
        {c.reviews.map((r, idx) => (
          <div key={idx} className="rounded-lg p-3 mb-2 space-y-2" style={{ border: "1px solid var(--a-border)" }}>
            <div className="grid grid-cols-[1fr_80px_auto] gap-2 items-center">
              <input value={r.name} onChange={(e) => set("reviews", c.reviews.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))} placeholder="Name" className={cls} />
              <select value={r.stars} onChange={(e) => set("reviews", c.reviews.map((x, i) => i === idx ? { ...x, stars: Number(e.target.value) } : x))} className={cls}>
                {[5, 4, 3, 2, 1].map((s) => <option key={s} value={s}>{s} ★</option>)}
              </select>
              <button onClick={() => set("reviews", c.reviews.filter((_, i) => i !== idx))} className="text-sm px-2" style={{ color: "#dc2626" }}>✕</button>
            </div>
            <textarea value={r.text} onChange={(e) => set("reviews", c.reviews.map((x, i) => i === idx ? { ...x, text: e.target.value } : x))} rows={2} placeholder="Review text" className={cls} />
            <div className="flex items-center gap-2">
              {r.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.image} alt="" className="h-8 w-8 rounded-full object-cover" />
              )}
              <label className="text-xs cursor-pointer" style={{ color: "var(--a-brand)" }}>
                {r.image ? "Change photo" : "Add photo (optional)"}
                <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                  const f = e.target.files?.[0]; if (!f) return; setBusy(true);
                  const u = await uploadImage(f); setBusy(false);
                  if (u) set("reviews", c.reviews.map((x, i) => i === idx ? { ...x, image: u } : x));
                }} />
              </label>
            </div>
          </div>
        ))}
        <button onClick={() => set("reviews", [...c.reviews, { name: "", text: "", stars: 5 }])} className="text-sm" style={{ color: "var(--a-violet)" }}>+ Add review</button>
      </section>

      {/* Save bar */}
      <div className="sticky bottom-3 dc-card p-3" style={{ boxShadow: "var(--a-shadow-lg)" }}>
        <div className="flex items-center gap-3">
          <button onClick={save} disabled={saving} className="dc-btn dc-btn-solid disabled:opacity-60" style={{ background: "var(--a-violet)", borderColor: "var(--a-violet)" }}>
            {saving ? "Saving…" : "Save landing page"}
          </button>
          {saved && <span className="text-sm" style={{ color: "var(--a-ok)" }}>Saved ✓</span>}
          <a href="/" target="_blank" className="text-sm hover:underline ml-auto" style={{ color: "var(--a-brand)" }}>View landing page →</a>
        </div>
        {saveError && (
          <p className="mt-2 rounded-lg px-3 py-2 text-sm" style={{ background: "#fdeaea", border: "1px solid #f0c9c9", color: "#b91c1c" }}>
            ⚠️ {saveError} — the <code>settings</code> table may not exist yet. Run <b>supabase-migration-2.sql</b> in the Supabase SQL editor.
          </p>
        )}
      </div>
    </div>
  );
}
