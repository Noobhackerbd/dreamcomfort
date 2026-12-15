"use client";

import Image from "next/image";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { HeroSlider } from "@/components/funnel/HeroSlider";
import { OrderForm } from "@/components/funnel/OrderForm";
import { StickyOrderButton } from "@/components/funnel/StickyOrderButton";
import { fireEvent } from "@/components/track";
import { taka } from "@/lib/format";
import { playSelect } from "@/lib/sound";
import type { Product } from "@/lib/types";
import { pickShippingFee, toAreaFees, type AreaFees } from "@/lib/shipping-rules";

interface FunnelProduct {
  id: string;
  slug: string;
  name: string;
  price: number;
  compare_at_price: number | null;
  images: string[];
  /** This product's own delivery charge, if the admin set one. */
  fees: AreaFees;
}

function toFunnel(p: Product): FunnelProduct {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name_bn || p.name_en,
    price: Number(p.price),
    compare_at_price: p.compare_at_price != null ? Number(p.compare_at_price) : null,
    images: p.images ?? [],
    fees: toAreaFees(p.shipping_inside, p.shipping_outside),
  };
}

export function ProductFunnel({
  products,
  shipping,
  ctaText,
  initialProductId,
  landingKey,
  theme = "pillow",
  shippingOverride = null,
  fresh = false,
}: {
  products: Product[];
  shipping: { inside: number; outside: number };
  headline: string;
  subheadline: string;
  urgencyText: string;
  statText: string;
  badges: string[];
  ctaText: string;
  /** Pre-selected product id (resolved server-side from the ?color= URL param). */
  initialProductId?: string;
  /** Landing page key — lets checkout charge THIS page's delivery fee. */
  landingKey?: string;
  /** "bee" switches the picker + order form to the honey/bee colour scheme. */
  theme?: "pillow" | "bee";
  /**
   * This landing's own delivery charge, when it sets one. It wins over the product's
   * own charge; without it the selected product's charge (then the global value) applies.
   */
  shippingOverride?: AreaFees | null;
  /** The NEW landing design (white/green, one-per-line picker). false = the original design, unchanged. */
  fresh?: boolean;
}) {
  const list = products.map(toFunnel);
  // Seed the selection from the URL (?color=) when it matches a featured
  // product; otherwise fall back to the first product.
  const initialId =
    initialProductId && list.some((x) => x.id === initialProductId)
      ? initialProductId
      : list[0]?.id ?? "";
  const [selectedId, setSelectedId] = useState<string>(initialId);
  // Show the price on the sticky bar only after the customer actively picks a colour.
  const [hasPicked, setHasPicked] = useState(false);
  const viewed = useRef<Set<string>>(new Set());

  const p = list.find((x) => x.id === selectedId) ?? list[0];
  // Defer only the heavy hero image-swap so a product tap feels instant
  // (chip highlight, price, and the order form update immediately).
  const deferredId = useDeferredValue(selectedId);
  const heroP = list.find((x) => x.id === deferredId) ?? p;
  const switching = deferredId !== selectedId;

  // Fire ViewContent when a product becomes selected (once per product).
  useEffect(() => {
    if (!p || viewed.current.has(p.id)) return;
    viewed.current.add(p.id);
    fireEvent("ViewContent", {
      currency: "BDT",
      value: p.price,
      content_ids: [p.id],
      content_type: "product",
      content_name: p.name,
    });
  }, [p]);

  // "আমাদের পণ্যসমূহ" cards dispatch this event → select that product + go to form.
  useEffect(() => {
    function onPick(e: Event) {
      const id = (e as CustomEvent).detail as string;
      if (products.some((x) => x.id === id)) {
        setSelectedId(id);
        setHasPicked(true);
        setTimeout(() => {
          document.getElementById("order-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
      }
    }
    window.addEventListener("dc-pick-product", onPick);
    return () => window.removeEventListener("dc-pick-product", onPick);
  }, [products]);

  if (!p) return null;

  // Same rule the server applies when the order is placed (lib/shipping-rules.ts),
  // so what the customer sees here is what they are charged.
  const effShipping = {
    inside: pickShippingFee("inside", { landing: shippingOverride, products: [p.fees], global: shipping }),
    outside: pickShippingFee("outside", { landing: shippingOverride, products: [p.fees], global: shipping }),
  };

  const hasDiscount = p.compare_at_price && p.compare_at_price > p.price;
  const off = hasDiscount ? Math.round((1 - p.price / (p.compare_at_price as number)) * 100) : 0;

  return (
    <>
    <section className="grid lg:grid-cols-2 gap-6 pt-1 pb-8 lg:pb-12 items-start max-w-full">
      <div className="lg:sticky lg:top-8 min-w-0">
        <div className={"w-full max-w-full " + (switching ? "opacity-80 transition-opacity duration-200" : "transition-opacity duration-200")}>
          <HeroSlider images={heroP.images} alt={heroP.name} priority={!fresh} />
        </div>

        {/* Product picker — directly below the hero photo (all screens) */}
        {list.length > 1 && (
          <div id="product-picker" className="mt-4 scroll-mt-24">
            <label className="block text-center text-lg font-bold text-brand-dark mb-3">একটি কালার বেছে নিন 👇</label>
            {fresh ? (
              /* New design: one option per line — round check, photo, name, price, free-delivery tag. */
              <div role="radiogroup" aria-label="কালার" className="grid gap-3.5 pt-2">
                {list.map((x) => (
                  <ProductChipFresh
                    key={x.id}
                    p={x}
                    on={x.id === selectedId}
                    freeDelivery={
                      pickShippingFee("inside", { landing: shippingOverride, products: [x.fees], global: shipping }) === 0 &&
                      pickShippingFee("outside", { landing: shippingOverride, products: [x.fees], global: shipping }) === 0
                    }
                    onSelect={() => { setSelectedId(x.id); setHasPicked(true); playSelect(); }}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {list.map((x) => (
                  <ProductChip key={x.id} p={x} on={x.id === selectedId} onSelect={() => { setSelectedId(x.id); setHasPicked(true); playSelect(); }} />
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => document.getElementById("order-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}
              className={fresh ? "dc-cta mt-4 flex w-full items-center justify-center gap-2 px-6 py-3.5 text-base font-bold" : "mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-accent to-accent-dark px-6 py-3.5 text-base font-bold text-white shadow-lg transition hover:scale-[1.02]"}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0" aria-hidden><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6" /></svg>
              <span className="inline-flex flex-wrap items-center justify-center gap-x-2">
                অর্ডার কনফার্ম করুন · {taka(p.price)}
                {hasDiscount && <span className="text-sm font-normal line-through opacity-75">{taka(p.compare_at_price as number)}</span>}
                {hasDiscount && <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs font-bold">{off}% ছাড়</span>}
              </span>
              <span aria-hidden className={fresh ? "dc-cta-arrow" : undefined}>→</span>
            </button>
          </div>
        )}
      </div>

      <div className="min-w-0">



        <div className="mt-6">
          <OrderForm
            productId={p.id}
            productName={p.name}
            basePrice={p.price}
            baseCompare={p.compare_at_price}
            baseImage={p.images[0]}
            images={p.images}
            variants={[]}
            hasOptions={list.length > 1}
            shipping={effShipping}
            ctaText={ctaText}
            landingKey={landingKey}
            theme={theme}
            fresh={fresh}
          />
        </div>
      </div>
    </section>
    <StickyOrderButton
      fresh={fresh}
      product={
        hasPicked
          ? {
              priceText: taka(p.price),
              compareText: hasDiscount ? taka(p.compare_at_price as number) : null,
              offText: hasDiscount ? `${off}% ছাড়` : null,
            }
          : undefined
      }
    />
    </>
  );
}

function ProductChip({ p, on, onSelect }: { p: FunnelProduct; on: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={
        "flex w-full min-w-0 items-center gap-2 overflow-hidden rounded-2xl border p-2 text-left transition " +
        (on ? "border-accent ring-4 ring-accent/15 bg-accent-soft" : "border-brand/15 hover:border-brand/40 bg-white")
      }
    >
      {p.images[0] ? (
        <Image src={p.images[0]} alt={p.name} width={44} height={44} sizes="44px" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
      ) : (
        <span className="h-11 w-11 shrink-0 rounded-xl bg-gradient-to-br from-brand-light to-accent-light" />
      )}
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium leading-tight line-clamp-2">{p.name}</span>
        <span className="block text-xs text-accent-dark font-bold">{taka(p.price)}</span>
      </span>
    </button>
  );
}

/** New-design picker row (used when `fresh`). */
function ProductChipFresh({ p, on, freeDelivery, onSelect }: { p: FunnelProduct; on: boolean; freeDelivery: boolean; onSelect: () => void }) {
  const hasDiscount = p.compare_at_price != null && p.compare_at_price > p.price;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onSelect}
      className={
        "relative flex w-full min-w-0 items-center gap-3 rounded-[14px] border-[1.5px] px-3 py-2.5 text-left transition " +
        (on ? "border-brand-dark bg-brand-soft ring-[3px] ring-brand/20" : "border-slate-200 bg-white hover:border-brand/50")
      }
    >
      {freeDelivery && (
        <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1 rounded-full bg-brand-dark px-2 py-0.5 text-[11px] font-bold leading-4 text-white shadow-sm">
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-3 w-3" aria-hidden><path d="M3 5h11v10H3zM14 9h4l3 3.5V15h-7zM7 19a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm10 0a2 2 0 1 1 0-4 2 2 0 0 1 0 4z" /></svg>
          ফ্রি ডেলিভারি
        </span>
      )}
      {/* round check: empty when off, filled green with a tick when chosen */}
      <span
        aria-hidden
        className={
          "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors " +
          (on ? "border-brand-dark bg-brand-dark text-white" : "border-slate-300 bg-white text-transparent")
        }
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="M20 6 9 17l-5-5" /></svg>
      </span>
      {p.images[0] ? (
        <Image src={p.images[0]} alt={p.name} width={56} height={56} sizes="56px" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="h-14 w-14 shrink-0 rounded-lg bg-gradient-to-br from-brand-light to-accent-light" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug text-slate-800 line-clamp-2">{p.name}</span>
        <span className="mt-0.5 flex items-baseline gap-1.5">
          <span className="text-[15px] font-bold text-slate-900">{taka(p.price)}</span>
          {hasDiscount && <span className="text-xs text-slate-400 line-through">{taka(p.compare_at_price as number)}</span>}
        </span>
      </span>
    </button>
  );
}
