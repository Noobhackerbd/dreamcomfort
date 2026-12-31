// lib/settings.ts — server-side settings loader (shipping fees, store info, SMS templates).
// Reads the `settings` table via the service-role client, with safe fallbacks to
// lib/config defaults so the app works even before Migration 2 is run.

import { unstable_cache } from "next/cache";
import { getServerSupabase } from "@/lib/supabase/server";
import { SHIPPING, STORE, DeliveryArea } from "@/lib/config";
import { DEFAULT_SMS_TEMPLATES, SmsTemplates } from "@/lib/sms/templates";
import { DEFAULT_MODEL, DEFAULT_RISK_SETTINGS, type RiskModel, type RiskSettings } from "@/lib/order-risk";

export interface ShippingSettings {
  insideDhaka: number;
  outsideDhaka: number;
}

export interface StoreSettings {
  name: string;
  phone: string;
  email: string;
  facebook: string;
  address: string;
}

export interface CarryBeeSettings {
  env: string; // "production" | "sandbox"
  clientId: string;
  clientSecret: string;
  clientContext: string;
  storeId: string;
  autoOnConfirm: boolean; // auto-create consignment when an order is confirmed
  defaultWeight: number; // default parcel weight (kg) sent to CarryBee
}

export interface PathaoSettings {
  env: string; // "production" | "sandbox"
  clientId: string;
  clientSecret: string;
  username: string; // Pathao merchant login email
  password: string;
  storeId: string;
  defaultWeight: number; // kg, 0.5–10
}

/** Which courier new parcels go to (orders keep the courier they were sent with). */
export interface CourierChoice {
  active: "CarryBee" | "Pathao";
}

export interface AiSettings {
  apiKey: string;
  model: string;
}

export interface GeminiSettings {
  apiKey: string; // Google Gemini API key for image (visual) product search
  model: string;  // e.g. gemini-2.0-flash
}

export interface MetaSettings {
  pixelId: string;
  capiToken: string;
  testEventCode: string;
}

export interface TikTokSettings {
  pixelId: string;
  accessToken: string;
  testEventCode: string;
}

export interface MobileSettings {
  apiKey: string; // access token the Android app uses (Bearer). Empty = mobile API disabled.
}

export interface NavIconsSettings {
  category: string; // raw SVG markup for the bottom-nav "category" tab. "" = default box icon.
}

export interface FlashSaleSettings {
  title: string;        // heading shown above the flash-sale row
  productIds: string[]; // product ids (order preserved) shown in the homepage flash-sale strip
  endsAt: string;       // ISO end time for the countdown. "" = no timer / never ends
}

export interface HomeStripSettings {
  gif: string;   // URL of a slim GIF/image strip shown right under the hero banner. "" = hidden
  link: string;  // optional destination when the strip is tapped
}

export interface PromoPopupSettings {
  enabled: boolean; // master on/off for the first-visit promo popup
  image: string;    // banner image URL (uploaded from admin). "" = nothing to show
  link: string;     // optional destination when the banner is tapped
  rev: number;      // bumped on every save — visitors who dismissed an older banner see the new one
}

export interface FeaturedSettings {
  productIds: string[]; // admin hand-picked "featured" products (order preserved). Best-sellers fill the rest.
}

export interface BdCourierSettings {
  apiToken: string; // bdcourier.com API token for the customer courier-ratio (fraud) check
  suppressBelowRatio: number; // 0 = off. Orders from customers whose courier success rate
                              // is below this % don't fire the Meta/TikTok Purchase event.
}

export interface HomeBanner {
  image: string;
  link?: string; // optional destination when the banner is tapped
}
export interface HomeBannersSettings {
  hero: HomeBanner[];   // top auto-slider
  offers: HomeBanner[]; // "special offer" slider lower down
}

// Settings change rarely (admin edits), but the storefront reads ~13 of them on
// every render. Fetching each from Supabase per request is the main cause of slow
// TTFB. So we cache each key's raw value across requests (60s) under the "settings"
// tag, and bust that tag whenever admin saves (see saveSetting). This works even on
// force-dynamic pages because it uses the Next data cache, not the full-route cache.
const readSettingValue = unstable_cache(
  async (key: string): Promise<unknown | null> => {
    try {
      const supabase = getServerSupabase();
      const { data } = await supabase.from("settings").select("value").eq("key", key).single();
      return data?.value ?? null;
    } catch {
      return null; // table not present yet, or env missing
    }
  },
  ["dc-settings"],
  { revalidate: 60, tags: ["settings"] }
);

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const value = await readSettingValue(key);
  if (value) return { ...fallback, ...(value as object) } as T;
  return fallback;
}

/** The return-risk model (re-fitted monthly by the order-risk cron), or the first fit. */
export async function getRiskModel(): Promise<RiskModel> {
  const v = (await readSettingValue("order_risk_model")) as any;
  const m = v?.model;
  return m && typeof m.b === "number" && m.w ? { ...DEFAULT_MODEL, ...m } : DEFAULT_MODEL;
}
/** The model's accuracy check and when it was fitted (Admin → রিটার্ন ঝুঁকি). */
export async function getRiskModelStats(): Promise<any | null> {
  const v = (await readSettingValue("order_risk_model")) as any;
  return v?.stats ?? null;
}
export function getRiskSettings(): Promise<RiskSettings> {
  return readSetting<RiskSettings>("order_risk", DEFAULT_RISK_SETTINGS);
}

export function getShippingSettings(): Promise<ShippingSettings> {
  return readSetting<ShippingSettings>("shipping", {
    insideDhaka: SHIPPING.insideDhaka,
    outsideDhaka: SHIPPING.outsideDhaka,
  });
}

export function getStoreSettings(): Promise<StoreSettings> {
  return readSetting<StoreSettings>("store", {
    name: STORE.name,
    phone: STORE.phone,
    email: STORE.email,
    facebook: STORE.facebook,
    address: STORE.address,
  });
}

export function getSmsTemplates(): Promise<SmsTemplates> {
  return readSetting<SmsTemplates>("sms_templates", DEFAULT_SMS_TEMPLATES);
}

/**
 * CarryBee courier credentials. Stored in the `settings` table (key "carrybee")
 * and editable from the admin Settings page. Falls back to CARRYBEE_* env vars
 * for any field the admin hasn't set, so an .env-only setup keeps working too.
 */
export function getCarryBeeSettings(): Promise<CarryBeeSettings> {
  return readSetting<CarryBeeSettings>("carrybee", {
    env: process.env.CARRYBEE_ENV || "production",
    clientId: process.env.CARRYBEE_CLIENT_ID || "",
    clientSecret: process.env.CARRYBEE_CLIENT_SECRET || "",
    clientContext: process.env.CARRYBEE_CLIENT_CONTEXT || "",
    storeId: process.env.CARRYBEE_STORE_ID || "",
    autoOnConfirm: process.env.CARRYBEE_AUTO_CONFIRM === "1",
    defaultWeight: Number(process.env.CARRYBEE_DEFAULT_WEIGHT) || 1.5,
  });
}

/** Pathao courier merchant API (settings key "pathao", PATHAO_* env fallback). */
export function getPathaoSettings(): Promise<PathaoSettings> {
  return readSetting<PathaoSettings>("pathao", {
    env: process.env.PATHAO_ENV || "production",
    clientId: process.env.PATHAO_CLIENT_ID || "",
    clientSecret: process.env.PATHAO_CLIENT_SECRET || "",
    username: process.env.PATHAO_USERNAME || "",
    password: process.env.PATHAO_PASSWORD || "",
    storeId: process.env.PATHAO_STORE_ID || "",
    defaultWeight: Number(process.env.PATHAO_DEFAULT_WEIGHT) || 1,
  });
}

/** The courier switch in Settings. Default CarryBee. */
export async function getCourierChoice(): Promise<CourierChoice> {
  const c = await readSetting<CourierChoice>("courier", { active: "CarryBee" });
  return { active: c.active === "Pathao" ? "Pathao" : "CarryBee" };
}

/** Meta Pixel + Conversions API settings (editable from admin, env fallback). */
export function getMetaSettings(): Promise<MetaSettings> {
  return readSetting<MetaSettings>("meta", {
    pixelId: process.env.NEXT_PUBLIC_META_PIXEL_ID || "",
    capiToken: process.env.META_CAPI_ACCESS_TOKEN || "",
    testEventCode: process.env.META_TEST_EVENT_CODE || "",
  });
}

/** Android/mobile app API access token (editable from admin, env fallback). */
export function getMobileSettings(): Promise<MobileSettings> {
  return readSetting<MobileSettings>("mobile", {
    apiKey: process.env.MOBILE_API_KEY || "",
  });
}

/** TikTok Pixel + Events API settings (editable from admin, env fallback). */
export function getTikTokSettings(): Promise<TikTokSettings> {
  return readSetting<TikTokSettings>("tiktok", {
    pixelId: process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || "DA6Q9UBC77UES9741GT0",
    accessToken: process.env.TIKTOK_ACCESS_TOKEN || "",
    testEventCode: process.env.TIKTOK_TEST_EVENT_CODE || "",
  });
}

/** BD Courier (bdcourier.com) API token for the customer courier-ratio / fraud check. */
export function getBdCourierSettings(): Promise<BdCourierSettings> {
  return readSetting<BdCourierSettings>("bdcourier", {
    apiToken: process.env.BDCOURIER_API_TOKEN || "",
    suppressBelowRatio: Number(process.env.BDCOURIER_SUPPRESS_BELOW) || 0,
  });
}

/** Store-homepage banner images (hero slider + offer slider). Editable from admin. */
export function getHomeBanners(): Promise<HomeBannersSettings> {
  return readSetting<HomeBannersSettings>("home_banners", { hero: [], offers: [] });
}

/** Custom bottom-nav icons uploaded from the admin panel (SVG). Empty = built-in default. */
export function getNavIcons(): Promise<NavIconsSettings> {
  return readSetting<NavIconsSettings>("nav_icons", { category: "" });
}

/** Homepage flash-sale strip — title + the products chosen from the admin panel. */
export function getFlashSale(): Promise<FlashSaleSettings> {
  return readSetting<FlashSaleSettings>("flash_sale", { title: "ফ্ল্যাশ সেল", productIds: [], endsAt: "" });
}

/** Slim GIF/image strip shown right under the hero banner. Uploaded from admin. */
export function getHomeStrip(): Promise<HomeStripSettings> {
  return readSetting<HomeStripSettings>("home_strip", { gif: "", link: "" });
}

/** First-visit promotional popup (banner image). Uploaded & toggled from admin. */
export function getPromoPopup(): Promise<PromoPopupSettings> {
  return readSetting<PromoPopupSettings>("promo_popup", { enabled: false, image: "", link: "", rev: 0 });
}

/** Admin hand-picked featured products (order preserved). Best-sellers fill remaining slots. */
export function getFeatured(): Promise<FeaturedSettings> {
  return readSetting<FeaturedSettings>("featured", { productIds: [] });
}

/** Per-category image URLs (uploaded from admin), keyed by category id. */
export function getCategoryImages(): Promise<Record<string, string>> {
  return readSetting<Record<string, string>>("category_images", {});
}

/** Anthropic API settings for the AI order-screenshot reader. */
export function getAiSettings(): Promise<AiSettings> {
  return readSetting<AiSettings>("ai", {
    apiKey: process.env.ANTHROPIC_API_KEY || "",
    model: process.env.AI_MODEL || "claude-sonnet-5",
  });
}

/** Google Gemini API settings for image (visual) product search. Admin-editable, env fallback. */
export function getGeminiSettings(): Promise<GeminiSettings> {
  return readSetting<GeminiSettings>("gemini", {
    apiKey: process.env.GEMINI_API_KEY || "",
    model: process.env.GEMINI_MODEL || "gemini-3.6-flash",
  });
}

export async function resolveShippingFee(area: DeliveryArea): Promise<number> {
  const s = await getShippingSettings();
  return area === "outside" ? s.outsideDhaka : s.insideDhaka;
}

/** Persist a settings key (server action use). Throws on failure. */
export async function saveSetting(key: string, value: unknown): Promise<void> {
  const supabase = getServerSupabase();
  const { error } = await supabase
    .from("settings")
    .upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  // Bust the settings cache so admin edits show up immediately on the storefront.
  try { const { revalidateTag, revalidatePath } = await import("next/cache"); revalidateTag("settings"); revalidatePath("/", "layout"); } catch { /* not in a request scope */ }
}

/** Worker-panel PIN (public /worker access gate). Empty = open (no PIN). */
export async function getWorkerPin(): Promise<string> {
  const s = await readSetting<{ pin: string }>("worker_panel", { pin: process.env.WORKER_PANEL_PIN || "" });
  return (s.pin || "").trim();
}

/** Landing design switch (Admin → Landing → Design): "new" = LandingScreenFresh, "old" = the
 *  original LandingScreen. Default "new". `history` = when it was switched (for comparing
 *  the two periods in Analytics). */
export type LandingDesign = "new" | "old";
export interface LandingDesignSetting { design: LandingDesign; history: { design: LandingDesign; at: string }[] }
export async function getLandingDesign(): Promise<LandingDesignSetting> {
  const s = await readSetting<{ design?: string; history?: unknown }>("landing_design", { design: "new", history: [] });
  const history = Array.isArray(s.history)
    ? (s.history as any[]).filter((h) => h && (h.design === "new" || h.design === "old") && typeof h.at === "string").map((h) => ({ design: h.design as LandingDesign, at: h.at as string }))
    : [];
  return { design: s.design === "old" ? "old" : "new", history };
}
