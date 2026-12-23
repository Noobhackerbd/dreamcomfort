// lib/pathao.ts — Pathao Courier merchant API (Aladdin).
//
// Auth: OAuth2 password grant → access token (5 days) + refresh token. The pair is kept in
// the settings table (key "pathao_token", server-side only) and refreshed before it expires.
// Endpoints:
//   POST aladdin/api/v1/issue-token            → token (password or refresh_token grant)
//   POST aladdin/api/v1/orders                 → create a parcel → consignment_id
//   GET  aladdin/api/v1/orders/{id}/info       → order_status_slug
//   GET  aladdin/api/v1/stores                 → merchant stores (store_id)
//   POST aladdin/api/v1/merchant/price-plan    → price
// Recipient city / zone / area are optional: Pathao fills them from the address text.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import { getPathaoSettings } from "@/lib/settings";
import { toLocalBdPhone, type CarryBeeParcelInput, type CarryBeeResult } from "@/lib/carrybee";

const TOKEN_KEY = "pathao_token";

interface PtConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
  storeId: string;
  defaultWeight: number;
  canLogin: boolean;   // API + merchant login saved
  configured: boolean; // … and a pickup store chosen
}

async function getConfig(): Promise<PtConfig> {
  const s = await getPathaoSettings();
  const sandbox = (s.env || "").toLowerCase() === "sandbox";
  return {
    baseUrl: sandbox ? "https://courier-api-sandbox.pathao.com/" : "https://api-hermes.pathao.com/",
    clientId: s.clientId || "",
    clientSecret: s.clientSecret || "",
    username: s.username || "",
    password: s.password || "",
    storeId: String(s.storeId || ""),
    defaultWeight: Number(s.defaultWeight) || 1,
    canLogin: !!(s.clientId && s.clientSecret && s.username && s.password),
    configured: !!(s.clientId && s.clientSecret && s.username && s.password && s.storeId),
  };
}

export async function pathaoConfigured(): Promise<boolean> {
  return (await getConfig()).configured;
}

type Token = { access: string; refresh: string; expiresAt: number; base: string; client: string };

async function readToken(): Promise<Token | null> {
  try {
    const { data } = await getServerSupabase().from("settings").select("value").eq("key", TOKEN_KEY).maybeSingle();
    const v = data?.value as Token | undefined;
    return v?.access ? v : null;
  } catch {
    return null;
  }
}

async function writeToken(t: Token | null) {
  try {
    await getServerSupabase().from("settings").upsert({ key: TOKEN_KEY, value: t ?? {}, updated_at: new Date().toISOString() });
  } catch { /* next call issues a new one */ }
}

/** Forget the saved token (after the login details change). */
export async function clearPathaoToken() {
  await writeToken(null);
}

function errorOf(data: any, fallback: string): string {
  if (!data) return fallback;
  const bag = data.errors;
  if (bag && typeof bag === "object") {
    const msgs: string[] = [];
    for (const v of Object.values(bag)) {
      if (Array.isArray(v)) msgs.push(...v.map(String));
      else if (typeof v === "string") msgs.push(v);
    }
    if (msgs.length) return msgs.join(" · ");
  }
  if (typeof data.message === "string" && data.message) return data.message;
  if (typeof data.error === "string") return data.error;
  return fallback;
}

async function issue(cfg: PtConfig, body: Record<string, string>): Promise<Token | { error: string }> {
  try {
    const res = await fetch(cfg.baseUrl + "aladdin/api/v1/issue-token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...body }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok || !d?.access_token) return { error: errorOf(d, `Pathao লগইন ব্যর্থ (${res.status})।`) };
    return {
      access: String(d.access_token),
      refresh: String(d.refresh_token || ""),
      expiresAt: Date.now() + (Number(d.expires_in) || 432000) * 1000,
      base: cfg.baseUrl,
      client: cfg.clientId,
    };
  } catch (e: any) {
    return { error: e?.message || "Pathao নেটওয়ার্ক সমস্যা।" };
  }
}

/** A valid access token: the saved one, a refreshed one, or a new login. */
async function accessToken(cfg: PtConfig, force = false): Promise<string | { error: string }> {
  const saved = await readToken();
  const sameAccount = saved && saved.base === cfg.baseUrl && saved.client === cfg.clientId;
  if (!force && sameAccount && saved!.expiresAt - Date.now() > 3600_000) return saved!.access;
  let t: Token | { error: string } | null = null;
  if (sameAccount && saved!.refresh) {
    t = await issue(cfg, { grant_type: "refresh_token", refresh_token: saved!.refresh });
    if ("error" in t) t = null;
  }
  if (!t) t = await issue(cfg, { grant_type: "password", username: cfg.username, password: cfg.password });
  if ("error" in t) return t;
  await writeToken(t);
  return t.access;
}

async function call(cfg: PtConfig, path: string, init?: { method?: string; body?: unknown }): Promise<{ ok: boolean; status: number; data: any; error?: string }> {
  let tok = await accessToken(cfg);
  if (typeof tok !== "string") return { ok: false, status: 0, data: null, error: tok.error };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(cfg.baseUrl + path, {
        method: init?.method ?? "GET",
        headers: { "Content-Type": "application/json; charset=UTF-8", Accept: "application/json", Authorization: `Bearer ${tok}` },
        body: init?.body ? JSON.stringify(init.body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.status === 401 && attempt === 0) {
        const again = await accessToken(cfg, true);
        if (typeof again !== "string") return { ok: false, status: 401, data, error: again.error };
        tok = again;
        continue;
      }
      const ok = res.ok && (data?.type ? data.type === "success" : true);
      return { ok, status: res.status, data, error: ok ? undefined : errorOf(data, `Pathao error ${res.status}`) };
    } catch (e: any) {
      return { ok: false, status: 0, data: null, error: e?.message || "Pathao নেটওয়ার্ক সমস্যা।" };
    }
  }
  return { ok: false, status: 401, data: null, error: "Pathao লগইন ব্যর্থ।" };
}

/** Pathao limits: address 10–220 chars, name 3–100, weight 0.5–10 kg. */
export function pathaoOrderBody(input: CarryBeeParcelInput, storeId: string, defaultKg: number) {
  const kg = input.itemWeightGrams ? input.itemWeightGrams / 1000 : defaultKg;
  const weight = Math.min(10, Math.max(0.5, Math.round(kg * 10) / 10));
  let address = (input.recipientAddress || "").replace(/\s+/g, " ").trim();
  if (address.length < 10) address = (address + ", Bangladesh").trim();
  let name = (input.recipientName || "").trim();
  if (name.length < 3) name = (name + " Customer").trim();
  const body: Record<string, unknown> = {
    store_id: Number(storeId),
    recipient_name: name.slice(0, 100),
    recipient_phone: toLocalBdPhone(input.recipientPhone),
    recipient_address: address.slice(0, 220),
    delivery_type: 48, // normal delivery
    item_type: 2,      // parcel
    item_quantity: Math.max(1, Math.floor(input.itemQuantity || 1)),
    item_weight: String(weight),
    amount_to_collect: Math.max(0, Math.round(input.collectableAmount)),
  };
  if (input.merchantOrderId) body.merchant_order_id = input.merchantOrderId;
  if (input.specialInstruction) body.special_instruction = input.specialInstruction.slice(0, 250);
  if (input.productDescription) body.item_description = input.productDescription.slice(0, 250);
  const second = input.recipientSecondaryPhone ? toLocalBdPhone(input.recipientSecondaryPhone) : "";
  if (/^01\d{9}$/.test(second) && second !== body.recipient_phone) body.recipient_secondary_phone = second;
  return body;
}

/** Create a Pathao parcel. Same result shape as CarryBee's createParcel. */
export async function createPathaoParcel(input: CarryBeeParcelInput): Promise<CarryBeeResult> {
  const cfg = await getConfig();
  if (!cfg.configured) return { ok: false, error: "Pathao কনফিগার করা হয়নি (Settings → Pathao)।" };
  const storeId = input.storeId || cfg.storeId;
  if (!storeId) return { ok: false, error: "Pathao স্টোর আইডি সেট করা নেই (Settings → Pathao → স্টোর খুঁজুন)।" };
  const r = await call(cfg, "aladdin/api/v1/orders", { method: "POST", body: pathaoOrderBody(input, storeId, cfg.defaultWeight) });
  if (!r.ok) return { ok: false, error: r.error || "Pathao অর্ডার তৈরি ব্যর্থ।", raw: r.data };
  const d = r.data?.data ?? {};
  const consignmentId = String(d.consignment_id ?? "");
  if (!consignmentId) return { ok: false, error: "Pathao কনসাইনমেন্ট আইডি পাওয়া যায়নি।", raw: r.data };
  return {
    ok: true,
    consignmentId,
    deliveryFee: d.delivery_fee != null ? Number(d.delivery_fee) : undefined,
    status: d.order_status ? String(d.order_status) : "Pending",
    raw: r.data,
  };
}

/** Current status (order_status_slug, e.g. Pickup_Requested, In_Transit, Delivered, Return). */
export async function getPathaoStatus(consignmentId: string): Promise<{ ok: boolean; status?: string; error?: string; raw?: any }> {
  const cfg = await getConfig();
  if (!cfg.canLogin) return { ok: false, error: "Pathao কনফিগার করা হয়নি।" };
  const r = await call(cfg, `aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`);
  if (!r.ok) return { ok: false, error: r.error || "Pathao স্ট্যাটাস আনতে ব্যর্থ।", raw: r.data };
  const d = r.data?.data ?? {};
  const raw = d.order_status_slug ?? d.order_status;
  return { ok: true, status: raw ? String(raw).replace(/_/g, " ") : undefined, raw: r.data };
}

/** The merchant's stores, to pick the pickup store_id in Settings. */
export async function listPathaoStores(): Promise<{ ok: boolean; stores?: { id: string; name: string; address: string; active: boolean; isDefault: boolean }[]; error?: string }> {
  const cfg = await getConfig();
  if (!cfg.canLogin) return { ok: false, error: "আগে Client ID, Secret, ইমেইল আর পাসওয়ার্ড সেভ করুন।" };
  const r = await call(cfg, "aladdin/api/v1/stores");
  if (!r.ok) return { ok: false, error: r.error };
  const arr = r.data?.data?.data ?? r.data?.data ?? [];
  return {
    ok: true,
    stores: (Array.isArray(arr) ? arr : []).map((s: any) => ({
      id: String(s.store_id), name: String(s.store_name || ""), address: String(s.store_address || ""),
      active: Number(s.is_active) === 1 || s.is_active === true, isDefault: !!s.is_default_store,
    })),
  };
}
