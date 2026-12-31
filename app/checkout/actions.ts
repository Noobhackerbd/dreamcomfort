"use server";

import { phoneVariantsOf } from "@/lib/phone";
import { getServerSupabase } from "@/lib/supabase/server";
import { getCustomerSession } from "@/lib/customer-auth";
import { grantOrderView } from "@/lib/order-access";
import { getServerMatchSignals, getExternalId } from "@/lib/meta/fb-cookies";
import { headers, cookies } from "next/headers";
import { geoFromHeaders } from "@/lib/geo";
import { newEventId } from "@/lib/meta/event-id";
import { sendServerEvent } from "@/lib/meta/capi";
import { recentOrderFor } from "@/lib/order-duplicates";
import { sendTikTokEvent, toTikTokProps } from "@/lib/tiktok/events";
import { getTikTokSignals } from "@/lib/tiktok/signals";
import { logEvent } from "@/lib/meta/log";
import { resolveShippingFee, getShippingSettings, getSmsTemplates, getMetaSettings, getBdCourierSettings, getRiskSettings, getRiskModel } from "@/lib/settings";
import { orderRisk } from "@/lib/order-risk";
import { getLandingVariant } from "@/lib/landing";
import { pickShippingFee, toAreaFees, type Area } from "@/lib/shipping-rules";
import { sendSmsAsync } from "@/lib/sms";
import { fillTemplate } from "@/lib/sms/templates";
import { trackUrl } from "@/lib/track-link";
import { markLeadConverted } from "./lead-actions";
import { refreshAndCacheCourierRatio, getCachedRatios, getRatioForDecision } from "@/lib/bdcourier";
import { sendOrderPush } from "@/lib/push";
import { checkOrderAddressById } from "@/lib/address-check";
import { validateCoupon, redeemCoupon, type CouponResult } from "@/lib/coupons";
import type { DeliveryArea } from "@/lib/config";

/**
 * Keep a background task alive until it finishes, WITHOUT delaying the response.
 * On Vercel a plain `void promise` after a Server Action returns can be killed
 * before it completes — which is why the server Purchase used to be missing.
 *
 * We read Vercel's request-context `waitUntil` directly from the global symbol
 * (the same thing `@vercel/functions` exposes) so there's NO extra dependency to
 * install; if it isn't present (local dev / other host) we fall back to a
 * best-effort fire-and-forget.
 */
function keepAlive(p: Promise<unknown>) {
  try {
    const ctx = (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.();
    const waitUntil = ctx?.waitUntil as ((pr: Promise<unknown>) => void) | undefined;
    if (typeof waitUntil === "function") { waitUntil(Promise.resolve(p).catch(() => {})); return; }
  } catch { /* fall through to best-effort */ }
  void Promise.resolve(p).catch(() => {});
}

export interface PlaceOrderInput {
  name: string;
  phone: string;
  email?: string;
  address: string;
  area?: string;
  city?: string;
  deliveryArea?: DeliveryArea; // inside | outside Dhaka
  notes?: string;
  items: { id: string; qty: number; variantId?: string }[];
  fbclid?: string;
  leadId?: string; // abandoned-cart lead to mark converted
  couponCode?: string; // store checkout only — never on the landing funnel
  /**
   * URL key of the landing page the order came from (e.g. "baby-pillow"). Used to
   * look up THAT landing's delivery charge server-side. Only the key travels from
   * the browser — never the amount — so the fee can't be tampered with.
   */
  landingKey?: string;
}

/**
 * What delivery will cost for these products, per area. The checkout page calls this
 * so the customer is shown exactly what placeOrder will charge — both go through
 * pickShippingFee, so the figure on screen and the figure saved can never disagree.
 */
export async function quoteShipping(
  productIds: string[]
): Promise<{ inside: number; outside: number }> {
  const globalP = getShippingSettings().catch(() => null);
  let fees: { inside: number | null; outside: number | null }[] = [];
  const ids = [...new Set((productIds || []).filter(Boolean))];
  if (ids.length) {
    try {
      const { data } = await getServerSupabase()
        .from("products").select("shipping_inside, shipping_outside").in("id", ids);
      fees = (data ?? []).map((p: any) => toAreaFees(p.shipping_inside, p.shipping_outside));
    } catch {
      /* column not migrated yet → globals apply */
    }
  }
  const g = await globalP;
  const global = { inside: g?.insideDhaka ?? 0, outside: g?.outsideDhaka ?? 0 };
  return {
    inside: pickShippingFee("inside", { products: fees, global }),
    outside: pickShippingFee("outside", { products: fees, global }),
  };
}

/** Server action: check a coupon against a subtotal (used by the checkout page). */
export async function checkCoupon(code: string, subtotal: number): Promise<CouponResult> {
  return validateCoupon(code, subtotal);
}

export interface PlaceOrderResult {
  ok: boolean;
  orderNumber?: string;
  error?: string;
}

/**
 * Turn whatever the customer typed into the local BD mobile 01XXXXXXXXX, or null if
 * it isn't a valid BD mobile. Tolerates +880 / 880 / 0088 country code, Bengali
 * digits (০১…), and any spaces / dashes / brackets.
 */
function toLocalBdPhone(raw: string): string | null {
  const en = String(raw || "").replace(/[০-৯]/g, (ch) => "০১২৩৪৫৬৭৮৯".indexOf(ch).toString());
  let d = en.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);                       // 0088… → 88…
  if (d.startsWith("880")) d = d.slice(3);                      // strip country code
  else if (d.startsWith("88") && d.length > 11) d = d.slice(2); // stray 88 prefix
  if (d.length === 10 && d.startsWith("1")) d = "0" + d;        // 1XXXXXXXXX → 01XXXXXXXXX
  return /^01\d{9}$/.test(d) ? d : null;
}

/** Prefill data for a logged-in customer: their profile + saved addresses. */
export async function getCheckoutPrefill() {
  const session = await getCustomerSession();
  if (!session) return { loggedIn: false as const };
  let addresses: any[] = [];
  try {
    const svc = getServerSupabase();
    const { data } = await svc.from("customer_addresses")
      .select("id, label, name, phone, address_line, area, city, is_default")
      .eq("user_id", session.userId).order("is_default", { ascending: false }).order("created_at", { ascending: false });
    addresses = (data ?? []).map((a: any) => ({ ...a, phone: (a.phone || "").replace(/^88/, "") }));
  } catch { /* table not migrated */ }
  return {
    loggedIn: true as const,
    name: session.profile?.name || "",
    phone: (session.profile?.phone || "").replace(/^88/, ""),
    addresses,
  };
}

function normalizePhone(raw: string): string {
  const local = toLocalBdPhone(raw);
  if (local) return local; // stored as 01XXXXXXXXX (lib/phone.ts)
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "88" + d;
  else if (d.startsWith("1")) d = "880" + d;
  else if (!d.startsWith("880")) d = "880" + d;
  return d;
}

function splitName(full: string): { first: string; last?: string } {
  const parts = full.trim().split(/\s+/);
  return { first: parts[0], last: parts.length > 1 ? parts.slice(1).join(" ") : undefined };
}

export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  // Started now, awaited just before the insert → runs in parallel with the product/price
  // lookups, so linking the order to the account adds ~0 ms to checkout.
  const sessionP = getCustomerSession().catch(() => null);
  try {
    const name = input.name?.trim();
    const address = input.address?.trim();
    const localPhone = toLocalBdPhone(input.phone || "");
    const deliveryArea: DeliveryArea = input.deliveryArea === "outside" ? "outside" : "inside";

    if (!name) return { ok: false, error: "নাম লিখুন।" };
    if (!localPhone)
      return { ok: false, error: "সঠিক মোবাইল নম্বর লিখুন (০১XXXXXXXXX)।" };
    if (!address || address.length < 5)
      return { ok: false, error: "সম্পূর্ণ ঠিকানা লিখুন।" };
    if (!input.items?.length) return { ok: false, error: "কার্ট খালি।" };

    const supabase = getServerSupabase();

    // Re-fetch prices from DB — never trust prices sent from the browser.
    // Kick off the shipping-fee lookup CONCURRENTLY (independent round-trip) so the
    // two DB reads overlap instead of running one-after-another → faster checkout.
    const ids = input.items.map((i) => i.id);
    // Delivery charge inputs, fetched concurrently with the product read below.
    // The amount itself is always computed HERE, never taken from the browser.
    const feeInputsP = Promise.all([
      input.landingKey ? getLandingVariant(input.landingKey).catch(() => null) : Promise.resolve(null),
      getShippingSettings().catch(() => null),
    ]);
    // `any` because the fallback below selects a narrower shape (TS can't widen a
    // destructured supabase result in place — same pattern as admin/products/actions.ts).
    let pRes: any = await supabase
      .from("products")
      .select("id, name_bn, name_en, price, shipping_inside, shipping_outside")
      .in("id", ids);
    let products = pRes.data as any[] | null;
    let pErr = pRes.error;
    if (pErr && ((pErr as any).code === "42703" || /shipping_inside|shipping_outside/i.test(pErr.message || ""))) {
      // supabase-migration-product-shipping.sql not run yet — fall back to the globals.
      pRes = await supabase.from("products").select("id, name_bn, name_en, price").in("id", ids);
      products = pRes.data as any[] | null;
      pErr = pRes.error;
    }
    if (pErr) return { ok: false, error: pErr.message };
    if (!products?.length) return { ok: false, error: "পণ্য খুঁজে পাওয়া যায়নি।" };

    const priceMap = new Map(products.map((p: any) => [p.id, p]));
    let subtotal = 0;
    const lineItems = input.items
      .map((i) => {
        const p: any = priceMap.get(i.id);
        if (!p) return null;
        const qty = Math.max(1, Math.floor(i.qty));

        const unitPrice = Number(p.price);
        const name: string = p.name_bn || p.name_en;

        const line = unitPrice * qty;
        subtotal += line;
        return {
          product_id: p.id,
          product_name: name,
          unit_price: unitPrice,
          quantity: qty,
          line_total: line,
        };
      })
      .filter(Boolean) as any[];

    // Landing charge wins; otherwise the highest per-product charge (each item
    // falling back to the global value); otherwise the global value. See lib/shipping-rules.ts.
    const [landingVariant, globalShipping] = await feeInputsP;
    const shippingFee = pickShippingFee(deliveryArea as Area, {
      landing: landingVariant
        ? { inside: landingVariant.shippingInside, outside: landingVariant.shippingOutside }
        : null,
      products: (products ?? []).map((p: any) => toAreaFees(p.shipping_inside, p.shipping_outside)),
      global: {
        inside: globalShipping?.insideDhaka ?? (await resolveShippingFee("inside")),
        outside: globalShipping?.outsideDhaka ?? (await resolveShippingFee("outside")),
      },
    });

    // Coupon (store checkout only) — re-validated server-side against the real subtotal.
    let discount = 0;
    let couponCode: string | null = null;
    if (input.couponCode && input.couponCode.trim()) {
      const c = await validateCoupon(input.couponCode, subtotal);
      if (c.ok) { discount = c.discount; couponCode = c.code; }
    }
    const total = Math.max(0, subtotal + shippingFee - discount);

    // Meta matching signals + shared event_id (used later for CAPI Purchase dedup).
    const eventId = newEventId();
    const signals = getServerMatchSignals(input.fbclid);
    const phone = normalizePhone(input.phone);
    const duplicateOfP = recentOrderFor(phone); // runs alongside the courier-ratio lookup below

    // Ad-quality gate: if this customer's courier success rate is below the configured
    // threshold, don't fire the Meta/TikTok Purchase (Pixel + CAPI) — so the ad
    // algorithms stop optimizing toward fraud-prone / high-return buyers. (0 = off.)
    //
    // IMPORTANT: this uses only the SAVED (cached) rate — a couple of fast DB reads,
    // NO external API call — so checkout is never slowed for the customer. A repeat
    // fraud-prone buyer is already cached (from a prior order or the cron), so they're
    // caught; a brand-new number simply isn't suppressed on its first order. The live
    // fetch that fills the cache always runs in the BACKGROUND below.
    let trackSuppressed = false;
    try {
      const bc = await getBdCourierSettings();
      const threshold = Number(bc.suppressBelowRatio) || 0;
      if (threshold > 0) {
        const local = toLocalBdPhone(input.phone) || "";
        const cached = await getCachedRatios([local]);
        const hit = cached.get(local);
        if (hit && hit.data.total > 0 && hit.data.ratio < threshold) trackSuppressed = true;
      }
    } catch {
      /* never block checkout on the courier lookup */
    }
    // Repeat order: this phone already has a live order in the last 3 days → no Purchase
    // to Meta / TikTok for this one (Pixel + CAPI), so ads aren't credited twice for one
    // customer. The order itself is saved as normal; confirming one cancels the others.
    const duplicateOf = await duplicateOfP;
    if (duplicateOf) trackSuppressed = true;
    // Fetch + save the rate in the background (never awaited) — for the admin list,
    // the cron, and to catch this customer on their NEXT order.
    void refreshAndCacheCourierRatio(phone);

    // Traffic source (from the dc_src cookie set on landing) → tiktok / facebook / etc.
    let source = "direct";
    try {
      const c = cookies().get("dc_src")?.value;
      if (c) source = decodeURIComponent(c).slice(0, 24);
      else if (input.fbclid) source = "facebook";
    } catch {
      if (input.fbclid) source = "facebook";
    }

    // Create the order.
    const orderRow: Record<string, unknown> = {
      status: "pending",
      customer_name: name,
      customer_phone: phone,
      customer_email: input.email?.trim() || null,
      address_line: address,
      area: input.area?.trim() || null,
      city: input.city?.trim() || null,
      district: input.city?.trim() || null,
      payment_method: "cod",
      subtotal,
      shipping_fee: shippingFee,
      discount,
      total,
      notes: input.notes?.trim() || null,
      coupon_code: couponCode,
      track_suppressed: trackSuppressed,
      source,
      event_id: eventId,
      fbp: signals.fbp ?? null,
      fbc: signals.fbc ?? null,
      client_ip: signals.client_ip_address ?? null,
      client_user_agent: signals.client_user_agent ?? null,
    };
    // Link the order to the logged-in customer's account (the ONLY way "My Orders"
    // shows an order without an SMS-verified phone). Guests: no link.
    try {
      const sess = await sessionP;
      if (sess?.userId) orderRow.user_id = sess.userId;
    } catch { /* never block checkout */ }
    let { data: order, error: oErr } = await supabase
      .from("orders").insert(orderRow).select("id, order_number, total, created_at").single();
    if (oErr && ((oErr as any).code === "42703" || /coupon_code|track_suppressed|source|user_id/i.test(oErr.message || ""))) {
      // Optional columns not migrated yet — save the order without them.
      delete orderRow.coupon_code;
      delete orderRow.track_suppressed;
      delete orderRow.source;
      delete orderRow.user_id;
      ({ data: order, error: oErr } = await supabase.from("orders").insert(orderRow).select("id, order_number, total, created_at").single());
    }

    if (oErr || !order) return { ok: false, error: oErr?.message ?? "অর্ডার তৈরি ব্যর্থ।" };
    // Signed cookie: only THIS browser may see the full thank-you page for this order.
    grantOrderView(order.order_number);

    // Where the order was placed from (IP + approximate city) → Admin → Visitor map / order card.
    // Own table, after the order exists: it can never block or fail the order.
    try {
      const g = geoFromHeaders(headers());
      const oid = order.id, onum = order.order_number, vid = getExternalId() ?? null;
      if (g.ip || g.city) keepAlive(Promise.resolve(supabase.from("order_geo").insert({ order_id: oid, order_number: onum, ...g, visitor_id: vid })));
    } catch { /* table not created yet */ }

    // Count the coupon use (best-effort, after the order exists).
    if (couponCode) void redeemCoupon(couponCode);

    // Insert items.
    const { error: iErr } = await supabase
      .from("order_items")
      .insert(lineItems.map((li) => ({ ...li, order_id: order.id })));
    if (iErr) return { ok: false, error: iErr.message };

    // Mark the abandoned-cart lead (if any) as converted. Best-effort.
    if (input.leadId) {
      void markLeadConverted(input.leadId, order.id, order.order_number);
    }

    // (Courier success rate was already fetched + cached above for the suppression gate.)

    // Upsert the customer (best-effort) — backgrounded so it never blocks checkout.
    const orderTotal = Number(order.total);
    keepAlive((async () => {
      try {
        const { data: found } = await supabase
          .from("customers")
          .select("id, total_orders, total_spent")
          .in("phone", phoneVariantsOf(phone))
          .limit(1);
        const existing = found?.[0];
        if (existing) {
          await supabase
            .from("customers")
            .update({
              name,
              phone,
              total_orders: (existing.total_orders ?? 0) + 1,
              total_spent: Number(existing.total_spent ?? 0) + orderTotal,
            })
            .eq("id", existing.id);
        } else {
          await supabase.from("customers").insert({ phone, name, total_orders: 1, total_spent: orderTotal });
        }
      } catch {
        /* ignore customer upsert errors */
      }
    })());

    // Order-placed SMS — backgrounded (template fetch + send off the critical path).
    const orderNumber = order.order_number;
    const orderId = order.id;
    keepAlive((async () => {
      try {
        const templates = await getSmsTemplates();
        const msg = fillTemplate(templates.order_placed, { name, order: orderNumber, total: orderTotal, link: trackUrl(orderNumber) });
        await sendSmsAsync({ phone, message: msg, orderId, event: "order_placed" });
      } catch {
        /* ignore */
      }
    })());

    // Tracking (Meta CAPI) + admin push — BOTH fully backgrounded, nothing awaited.
    // The customer's "Order confirmed" response returns the instant the order rows are
    // saved. The browser Pixel on the thank-you page is the Purchase safety net (deduped
    // by event_id) so CAPI loses nothing; the admin dashboard also polls for new orders,
    // so a slow push never stalls checkout.
    {
      // Read request-scoped values (headers/cookies) now, before any await.
      const host = headers().get("host");
      const origin = process.env.NEXT_PUBLIC_SITE_URL || (host ? `https://${host}` : "");
      const externalId = getExternalId() || undefined;
      const { first, last } = splitName(name);
      const snap = { order_number: order.order_number, created_at: order.created_at, total: Number(order.total) };
      const contents = lineItems.map((li) => ({ id: li.product_id, quantity: li.quantity, item_price: li.unit_price }));
      const numItems = lineItems.reduce((n, li) => n + li.quantity, 0);

      // Suppression decision for the SERVER events. Because these blocks run in the
      // BACKGROUND (after the response is sent), we can do a LIVE courier-ratio check
      // here without ever slowing the customer — so even a brand-new phone number that
      // wasn't cached at checkout time is correctly caught. Cache-first (instant when the
      // background refresh above already filled it), live fallback otherwise. Shared by
      // both server events; result persisted so the confirmation page agrees.
      const suppressServer: Promise<boolean> = (async () => {
        let decided = false, reason = "", ratioVal: number | null = null, thrVal = 0;
        try {
          const bc2 = await getBdCourierSettings();
          thrVal = Number(bc2.suppressBelowRatio) || 0;
          if (duplicateOf) { decided = true; reason = `duplicate-within-3-days:${duplicateOf}`; }
          else if (trackSuppressed) { decided = true; reason = "cache-hit-below"; }
          else if (thrVal <= 0) { reason = "threshold-off"; }
          else {
            const r = await getRatioForDecision(phone);
            ratioVal = r ? r.ratio : null;
            if (!r || r.total <= 0) reason = "no-courier-history";
            else if (r.ratio < thrVal) { decided = true; reason = "below-threshold"; }
            else reason = "above-threshold";
          }
          // Return-risk gate (Admin → রিটার্ন ঝুঁকি): Meta/TikTok learn only from buyers who
          // are likely to accept the parcel. The AI address check isn't in yet at this point.
          if (!decided) {
            const rs = await getRiskSettings();
            if (rs.suppressOn) {
              const [r2, model] = await Promise.all([getRatioForDecision(phone), getRiskModel()]);
              const risk = orderRisk({
                courierRatio: r2, addressText: [address, input.area, input.city].filter(Boolean).join(", "),
                dupCount: duplicateOf ? 1 : 0, source, createdAt: snap.created_at,
                productId: lineItems[0]?.product_id ?? null, productName: lineItems[0]?.product_name ?? null,
                userAgent: signals.client_user_agent ?? null,
              }, model);
              if (risk.p >= rs.suppressAbove) { decided = true; reason = `return-risk-${Math.round(risk.p * 100)}%`; }
            }
          }
          if (decided) { try { await supabase.from("orders").update({ track_suppressed: true }).eq("id", order.id); } catch {} }
        } catch (e: any) {
          reason = "error:" + (e?.message || "unknown"); decided = false;
        }
        // Record WHY, so "why did it fire / not fire" is visible on the Tracking Health page.
        try {
          await logEvent({
            event_name: "Purchase-SuppressCheck", event_id: eventId, source: "server",
            payload: { suppressed: decided, reason, ratio: ratioVal, threshold: thrVal, phone_tail: (phone || "").slice(-4) },
          });
        } catch {}
        return decided;
      })();
      keepAlive(suppressServer);

      // CAPI Purchase — runs in the background but is kept alive via waitUntil so it
      // ALWAYS completes after the response (a plain fire-and-forget was getting killed
      // by the serverless runtime, which is why the server Purchase was missing).
      keepAlive((async () => {
        if (await suppressServer) return; // low courier-ratio customer — don't train the algorithm
        const metaCfg = await getMetaSettings();
        if (!metaCfg.capiToken || !metaCfg.pixelId) return;
        const res = await sendServerEvent({
          eventName: "Purchase",
          eventId,
          eventTime: Math.floor(new Date(snap.created_at).getTime() / 1000) || undefined,
          eventSourceUrl: `${origin}/order/${snap.order_number}`,
          user: {
            email: input.email,
            phone: input.phone,
            firstName: first,
            lastName: last,
            city: input.city || (deliveryArea === "inside" ? "dhaka" : undefined),
            state: undefined,
            externalId,
          },
          signals,
          customData: {
            currency: "BDT",
            value: snap.total,
            num_items: numItems,
            content_ids: contents.map((i) => i.id),
            content_type: "product",
            contents,
          },
        });
        await logEvent({
          event_name: "Purchase",
          event_id: eventId,
          source: "server",
          fbtrace_id: res.fbtrace_id,
          payload: { order_number: snap.order_number },
        });
      })()); // waitUntil keeps it alive to completion

      // TikTok CompletePayment — same event_id as the browser copy (deduped). Kept alive
      // via waitUntil so the server copy reliably reaches TikTok after the response.
      // sendTikTokEvent no-ops if TikTok isn't configured in admin settings.
      keepAlive((async () => {
        if (await suppressServer) return; // low courier-ratio customer — suppressed
        await sendTikTokEvent({
          eventName: "CompletePayment",
          eventId,
          url: `${origin}/order/${snap.order_number}`,
          eventTime: Math.floor(new Date(snap.created_at).getTime() / 1000) || undefined,
          user: { email: input.email, phone: input.phone, firstName: first, lastName: last, externalId },
          signals: getTikTokSignals(),
          properties: toTikTokProps({
            currency: "BDT",
            value: snap.total,
            contents: contents.map((c) => ({ id: c.id, quantity: c.quantity, item_price: c.item_price })),
          }),
        });
      })());

      // Push — kept alive so the admin notification reliably sends.
      keepAlive(sendOrderPush({
        id: order.id,
        orderNumber: order.order_number,
        total: snap.total,
        customerName: name,
        area: input.area?.trim() || input.city?.trim() || null,
        phone,
      }));
      // AI checks the delivery address (shown on the order card in Admin → Orders).
      keepAlive(checkOrderAddressById(order.id));
    }

    return { ok: true, orderNumber: order.order_number };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "কিছু একটা সমস্যা হয়েছে।" };
  }
}
