// lib/order-risk.ts — "will this order come back?" — a return-risk estimate for the order card,
// the call popup, the high-risk SMS and the Meta/TikTok Purchase gate.
//
// A logistic model fitted on our own finished orders. Each sign adds to the log-odds of a
// return; the result is the chance the parcel comes back. The fitted model is kept in the
// settings table (key "order_risk_model") and re-fitted every month by the order-risk cron
// (lib/order-risk-train.ts); DEFAULT_MODEL below is the first fit (3,182 orders, Aug–Dec 2026),
// used until then. Tested on later orders it never saw: AUC 0.69–0.77 by month; tiers held
// (Safe ≈ 7% actual · Normal ≈ 13% · Caution ≈ 27% · Risky ≈ 42%).
//
// Pure and client-safe: callers pass the model they loaded (getRiskModel in lib/settings.ts).
import type { CourierRatio } from "@/lib/bdcourier";

export interface RiskModel {
  v: 1;
  b: number;                         // baseline log-odds (courier 95–100%, address fine, website order, daytime)
  w: Record<string, number>;         // weight per sign (FEATURES)
  hiProducts: string[];              // product ids whose own return rate is clearly above average
  hiProductRx?: string | null;       // first model only: product names (before ids were learned)
  avgCourier: number;                // courier part at its average, for numbers not checked yet
  fittedAt?: string;
  n?: number;
}

/** Every sign the model knows, with the words the card shows. */
export const FEATURES: Record<string, string> = {
  noHist: "নতুন নম্বর — কুরিয়ারে কোনো রেকর্ড নেই",
  r_lt50: "কুরিয়ার সাকসেস ৫০%-এর নিচে",
  r_50_69: "কুরিয়ার সাকসেস ৫০–৬৯%",
  r_70_84: "কুরিয়ার সাকসেস ৭০–৮৪%",
  r_85_94: "কুরিয়ার সাকসেস ৮৫–৯৪%",
  pathaoLow: "Pathao-তে ৬০%-এর নিচে",
  steadLow: "Steadfast-এ ৬০%-এর নিচে",
  addrBad: "ঠিকানা অসম্পূর্ণ",
  addrWeak: "ঠিকানা দুর্বল",
  addrShort: "ঠিকানা খুব ছোট",
  dup3d: "৩ দিনের মধ্যে আরেকটা অর্ডার",
  calls3: "৩+ বার কল · ধরেনি",
  chat: "চ্যাট/ফোনে নেওয়া অর্ডার",
  night: "রাত ১২–৬টায় অর্ডার",
  hiDistrict: "রিটার্ন বেশি এমন জেলা",
  hiProduct: "এই পণ্যে রিটার্ন বেশি",
  iphone: "iPhone থেকে অর্ডার",
};

export const DEFAULT_MODEL: RiskModel = {
  v: 1,
  b: -2.726,
  w: {
    noHist: 1.168, r_lt50: 2.111, r_50_69: 1.374, r_70_84: 0.882, r_85_94: 0.224,
    pathaoLow: 0.109, steadLow: 0.29, addrBad: 1.243, addrWeak: 0.258, addrShort: 0.213,
    dup3d: 0.644, calls3: 0.572, chat: -0.846, night: 0.13, hiDistrict: 0.284,
    hiProduct: 0.318, iphone: -0.335,
  },
  hiProducts: [],
  hiProductRx: "white|coral",
  avgCourier: 0.5,
  fittedAt: "2026-12-31",
  n: 2948,
};

export type RiskTier = "safe" | "normal" | "caution" | "risky";
export interface OrderRisk {
  p: number;              // 0–1 chance of a return
  tier: RiskTier;
  reasons: string[];      // the signs that raise it, biggest first (Bangla, short)
  good: string[];         // the signs that lower it
  advice: string;         // what to do before confirming
  noCourierCheck: boolean;
}

export interface RiskInput {
  courierRatio?: CourierRatio | null;
  addressLevel?: "ok" | "weak" | "bad" | null;
  addressText?: string;
  dupCount?: number;
  callAttempts?: number;
  source?: string | null;
  isManual?: boolean;
  createdAt?: string;
  productId?: string | null;
  productName?: string | null;
  userAgent?: string | null;
}

const HI_DISTRICT = /noakhali|নোয়াখালী|নোয়াখালী|chatt?ogram|chittagong|চট্টগ্রাম|cox'?s?\s*bazar|কক্সবাজার|sylhet|সিলেট/i;

/** The model's signs for one order (1 = present) + the courier rate, for labels. */
export function riskFeatures(i: RiskInput, model: RiskModel = DEFAULT_MODEL): { f: Record<string, number>; rate: number | null; checked: boolean } {
  const f: Record<string, number> = {};
  const r = i.courierRatio ?? null;
  const total = Number(r?.total) || 0;
  const rate = total ? Math.round(((Number(r?.success) || 0) / total) * 100) : null;
  if (r) {
    if (total === 0) f.noHist = 1;
    else if (rate! < 50) f.r_lt50 = 1;
    else if (rate! < 70) f.r_50_69 = 1;
    else if (rate! < 85) f.r_70_84 = 1;
    else if (rate! < 95) f.r_85_94 = 1;
    const per = (name: string) => {
      const c = (r.couriers ?? []).find((x) => String(x.name).toLowerCase() === name);
      return c && Number(c.total) > 0 ? (Number(c.success) / Number(c.total)) * 100 : null;
    };
    const pa = per("pathao"), st = per("steadfast");
    if (pa !== null && pa < 60) f.pathaoLow = 1;
    if (st !== null && st < 60) f.steadLow = 1;
  }
  if (i.addressLevel === "bad") f.addrBad = 1;
  else if (i.addressLevel === "weak") f.addrWeak = 1;
  const addr = String(i.addressText || "");
  if (addr.trim().length < 25) f.addrShort = 1;
  if ((i.dupCount ?? 0) > 0) f.dup3d = 1;
  if ((i.callAttempts ?? 0) >= 3) f.calls3 = 1;
  if (i.isManual || ["messenger", "whatsapp", "phone"].includes(String(i.source || "").toLowerCase())) f.chat = 1;
  if (i.createdAt) {
    const h = new Date(Date.parse(i.createdAt) + 6 * 3600e3).getUTCHours();
    if (h < 6) f.night = 1;
  }
  if (HI_DISTRICT.test(addr)) f.hiDistrict = 1;
  if ((i.productId && model.hiProducts.includes(i.productId)) ||
      (model.hiProductRx && i.productName && new RegExp(model.hiProductRx, "i").test(i.productName))) f.hiProduct = 1;
  if (/iPhone|iPad/.test(String(i.userAgent || ""))) f.iphone = 1;
  return { f, rate, checked: !!r };
}

export function orderRisk(i: RiskInput, model: RiskModel = DEFAULT_MODEL): OrderRisk {
  const { f, rate, checked } = riskFeatures(i, model);
  const on = Object.keys(f).filter((k) => f[k] && model.w[k] != null);
  // Not checked yet: count the courier signs at their average weight across our orders.
  const z = model.b + on.reduce((s, k) => s + model.w[k], 0) + (checked ? 0 : model.avgCourier);
  const p = 1 / (1 + Math.exp(-z));
  const tier: RiskTier = p < 0.08 ? "safe" : p < 0.15 ? "normal" : p < 0.25 ? "caution" : "risky";

  const label = (k: string) => {
    if (k.startsWith("r_") && rate !== null) return `কুরিয়ার সাকসেস ${rate}%`;
    if (k === "calls3" && i.callAttempts) return `${i.callAttempts} বার কল · ধরেনি`;
    return FEATURES[k] ?? k;
  };
  const sorted = [...on].sort((a, b) => model.w[b] - model.w[a]);
  const reasons = sorted.filter((k) => model.w[k] > 0.2).map(label);
  const good = sorted.filter((k) => model.w[k] < 0).map(label);
  if (checked && rate !== null && rate >= 95) good.unshift(`কুরিয়ার সাকসেস ${rate}%`);

  let advice: string;
  if (tier === "risky") advice = f.r_lt50 || f.noHist
    ? "ডেলিভারি চার্জ bKash-এ অগ্রিম নিন, নয়তো কল ছাড়া পাঠাবেন না"
    : "কল দিয়ে নিশ্চিত না হয়ে পাঠাবেন না";
  else if (tier === "caution") advice = "কল দিয়ে ঠিকানা ও রং নিশ্চিত করুন, WhatsApp-এ ছবি পাঠান";
  else if (tier === "normal") advice = "একবার কল দিয়ে কনফার্ম করুন";
  else advice = "নিরাপদ — সরাসরি কনফার্ম করা যায়";
  // The one fix that matters most, ahead of the general advice.
  if (f.addrBad || f.addrWeak) advice = "ঠিকানায় বাসা/রোড/গ্রাম আর ল্যান্ডমার্ক নিন · " + advice;
  else if (f.dup3d) advice = "একই নম্বরের একটা অর্ডারই রাখুন · " + advice;
  else if (f.calls3) advice = "কাস্টমার কল ব্যাক না করা পর্যন্ত পাঠাবেন না";

  return { p, tier, reasons, good, advice, noCourierCheck: !checked };
}

/** The phone-side and ad-side switches (Admin → রিটার্ন ঝুঁকি). */
export interface RiskSettings {
  smsOn: boolean;        // ask risky customers for an advance by SMS
  smsAbove: number;      // 0–1: from this chance of a return
  bkash: string;         // bKash number for the advance
  advance: number;       // ৳ asked in advance (the delivery charge)
  smsText: string;       // {order} {amount} {bkash} {name}
  suppressOn: boolean;   // no Meta/TikTok Purchase for risky orders
  suppressAbove: number; // 0–1
}
export const DEFAULT_RISK_SETTINGS: RiskSettings = {
  smsOn: false,
  smsAbove: 0.3,
  bkash: "",
  advance: 130,
  smsText: "Dream Comfort: আপনার অর্ডার {order} কনফার্ম করতে ডেলিভারি চার্জ ৳{amount} bKash (Send Money) করুন {bkash} নম্বরে। টাকা পেলেই অর্ডার পাঠিয়ে দেব। ধন্যবাদ।",
  suppressOn: false,
  suppressAbove: 0.3,
};
