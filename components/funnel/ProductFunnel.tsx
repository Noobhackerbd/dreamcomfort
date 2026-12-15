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
          <HeroSlider images={heroP.images} alt={heroP.name} />
        </div>

        {/* Product picker — directly below the hero photo (all screens) */}
        {list.length > 1 && (
          <div id="product-picker" className="mt-4 scroll-mt-24">
            <label className="block text-center text-lg font-bold text-brand-dark mb-3">একটি কালার বেছে নিন 👇</label>
            {/* One option per line: a square-cornered box with a radio dot. */}
            <div role="radiogroup" aria-label="কালার" className="grid gap-2">
              {list.map((x) => (
                <ProductChip key={x.id} p={x} on={x.id === selectedId} onSelect={() => { setSelectedId(x.id); setHasPicked(true); playSelect(); }} />
              ))}
            </div>
            <button
              type="button"
              onClick={() => document.getElementById("order-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-accent to-accent-dark px-6 py-3.5 text-base font-bold text-white shadow-lg transition hover:scale-[1.02]"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0" aria-hidden><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6" /></svg>
              <span className="inline-flex flex-wrap items-center justify-center gap-x-2">
                অর্ডার কনফার্ম করুন · {taka(p.price)}
                {hasDiscount && <span className="text-sm font-normal line-through opacity-75">{taka(p.compare_at_price as number)}</span>}
                {hasDiscount && <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs font-bold">{off}% ছাড়</span>}
              </span>
              <span aria-hidden>→</span>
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
          />
        </div>
      </div>
    </section>
    <StickyOrderButton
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
  const hasDiscount = p.compare_at_price != null && p.compare_at_price > p.price;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onSelect}
      className={
        "flex w-full min-w-0 items-center gap-3 overflow-hidden rounded-md border-2 p-2.5 text-left transition " +
        (on ? "border-accent-dark bg-accent-soft" : "border-black/10 bg-white hover:border-accent/60")
      }
    >
      {/* radio dot */}
      <span
        aria-hidden
        className={
          "grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 bg-white transition-colors " +
          (on ? "border-accent-dark" : "border-black/25")
        }
      >
        <span className={"h-2.5 w-2.5 rounded-full bg-accent-dark transition-transform " + (on ? "scale-100" : "scale-0")} />
      </span>
      {p.images[0] ? (
        <Image src={p.images[0]} alt={p.name} width={56} height={56} sizes="56px" className="h-14 w-14 shrink-0 rounded object-cover" />
      ) : (
        <span className="h-14 w-14 shrink-0 rounded bg-gradient-to-br from-brand-light to-accent-light" />
      )}
      <span className="min-w-0 flex-1 text-[15px] font-medium leading-snug line-clamp-2">{p.name}</span>
      <span className="shrink-0 text-right">
        <span className="block text-base font-bold text-accent-dark">{taka(p.price)}</span>
        {hasDiscount && <span className="block text-xs text-black/40 line-through">{taka(p.compare_at_price as number)}</span>}
      </span>
    </button>
  );
}
