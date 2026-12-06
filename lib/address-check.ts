// lib/address-check.ts — AI checks a delivery address before it goes to the courier.
//
// For every new order (and on demand from the order card) the AI reads the address and says:
//   • ok   — a rider can find it: district + thana/upazila + a local part (house/road/
//            village/para/bazar/landmark);
//   • weak — thana and district are there but nothing local (the rider will have to call);
//   • bad  — no thana or no district, or too vague to deliver.
// It also returns the address ALIGNED: the customer's whole address cleaned up and put in order
// (local part, thana, district) on ONE line — CarryBee only reads the address line. The first
// check of an order writes that line into the order by itself (once; only when no detail was
// dropped), keeps the old line for "undo" and logs the change as "AI" in the order activity.
// People fix "weak"/"bad" orders by hand. Saved on orders.address_check
// (supabase-migration-address-check.sql).
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import { getAiSettings } from "@/lib/settings";

import { addressText, keepsAllDetails, type AddressCheck, type AddressFields, type AddressLevel } from "@/lib/address-text";
export { addressText };
export type { AddressCheck, AddressFields, AddressLevel };

const PROMPT = `You check delivery addresses for a Bangladeshi cash-on-delivery shop before the parcel is booked with the courier (CarryBee, Pathao, Steadfast).
Text may be Bangla, English or Banglish. A rider must be able to find the customer.

Decide the level:
- "ok": the district AND the thana/upazila (or a known city area such as Mirpur, Uttara, Agrabad) are clear, AND there is a local part a rider can use: house/holding, road, village (gram), para/mohalla, union, bazar, school/mosque/landmark.
- "weak": district and thana are clear but there is no local part (only "Mirpur, Dhaka", "Savar", "Sadar upazila, Bogura").
- "bad": the district or the thana cannot be known (only a village or only a district/city name, or a thana name that exists in several districts with nothing to tell which), or the text is not an address.
You may infer the district from a well-known thana/area only when there is exactly one district it can be (Mirpur → Dhaka, Savar → Dhaka, Agrabad → Chattogram). "Sadar" alone never tells the district.

Then ALIGN the address using ONLY the customer's own words (keep their script and spelling; fix only an obvious typo in a place name; translate nothing; invent nothing — no house numbers, roads or landmarks that are not written):
- local: house/road/village/para/landmark part, "" if none
- thana: thana/upazila/area, "" if unknown
- district: district, "" if unknown
- aligned: the WHOLE address on one line in this order: local part, thana, district — separated by ", ". It must keep EVERY detail the customer wrote (house, road, block, village, para, post office, union, bazar, landmark, directions like "er pashe"/"er samne"); only remove exact repeats and junk such as a phone number. Add the district at the end only when you inferred it with certainty. Write thana/upazila words as the customer did.

issues: up to 3 very short Bangla reasons for a person fixing it, e.g. "থানা/উপজেলা নেই", "জেলা বোঝা যাচ্ছে না", "গ্রাম/রোড/বাসা নম্বর নেই", "ল্যান্ডমার্ক দিলে ভালো". Empty when ok.

Return ONLY this JSON, nothing else:
{"level":"ok|weak|bad","issues":[],"local":"","thana":"","district":"","aligned":""}`;

/** Ask the AI. Never throws. */
export async function aiCheckAddress(o: AddressFields): Promise<{ ok: true; check: AddressCheck } | { ok: false; error: string }> {
  const input = addressText(o);
  const now = new Date().toISOString();
  if (!input) {
    return { ok: true, check: { level: "bad", issues: ["ঠিকানা খালি"], local: "", thana: "", district: "", input, checkedAt: now } };
  }
  const s = await getAiSettings();
  if (!s.apiKey) return { ok: false, error: "AI API key নেই (Settings → AI)।" };
  const model = process.env.ADDRESS_CHECK_MODEL || "claude-haiku-5-5";
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": s.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 2000, // the model may think first; leave room for the JSON
        system: PROMPT,
        messages: [{ role: "user", content: `Address: ${input}` }],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: data?.error?.message || `AI ব্যর্থ (${res.status})` };
    const raw: string = (data?.content ?? []).filter((c: any) => c?.type === "text").map((c: any) => c.text).join("");
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { ok: false, error: `AI উত্তর পড়া যায়নি${data?.stop_reason ? ` (${data.stop_reason})` : ""}` };
    const p = JSON.parse(m[0]);
    const level: AddressLevel = p.level === "ok" || p.level === "weak" ? p.level : "bad";
    const str = (v: unknown) => String(v ?? "").trim().slice(0, 300);
    return {
      ok: true,
      check: {
        level,
        issues: Array.isArray(p.issues) ? p.issues.map(str).filter(Boolean).slice(0, 3) : [],
        local: str(p.local), thana: str(p.thana), district: str(p.district),
        aligned: str(p.aligned) || [str(p.local), str(p.thana), str(p.district)].filter(Boolean).join(", "),
        input, checkedAt: now,
      },
    };
  } catch (e: any) {
    return { ok: false, error: e?.message || "AI নেটওয়ার্ক সমস্যা" };
  }
}

/** Check one order and save the result on it. Skips when its current address was already
 *  checked (unless `force`). The FIRST check of an order also writes the aligned address into
 *  the address line (see top). Never throws. */
export async function checkOrderAddressById(orderId: string, force = false): Promise<{ ok: boolean; check?: AddressCheck; error?: string }> {
  try {
    const db = getServerSupabase();
    const { data: o, error } = await db.from("orders").select("address_line, area, city, district, address_check").eq("id", orderId).maybeSingle();
    if (error || !o) return { ok: false, error: error?.message || "অর্ডার পাওয়া যায়নি" };
    const prev = (o as any).address_check as AddressCheck | null;
    if (!force && prev && prev.input === addressText(o as AddressFields)) return { ok: true, check: prev };
    const r = await aiCheckAddress(o as AddressFields);
    if (!r.ok) return { ok: false, error: r.error };
    let check: AddressCheck = { ...r.check, autoApplied: prev?.autoApplied ?? false, beforeLine: prev?.beforeLine ?? null, revertedAt: prev?.revertedAt ?? null };

    // First check of this order: write the aligned line in, once.
    const line = String((o as any).address_line ?? "").trim();
    const aligned = (check.aligned || "").trim();
    if (!check.autoApplied && aligned && aligned !== line && keepsAllDetails(check.input, aligned)) {
      const upd = await db.from("orders").update({ address_line: aligned }).eq("id", orderId);
      if (!upd.error) {
        check = { ...check, autoApplied: true, beforeLine: line, input: addressText({ ...(o as AddressFields), address_line: aligned }) };
        await logAiAddressChange(orderId, line, aligned);
      }
    }
    await db.from("orders").update({ address_check: check }).eq("id", orderId);
    return { ok: true, check };
  } catch (e: any) {
    return { ok: false, error: e?.message || "ব্যর্থ" };
  }
}

/** "AI changed the address" in the order's activity (who = AI). Best-effort. */
export async function logAiAddressChange(orderId: string, before: string, after: string) {
  try {
    await getServerSupabase().from("order_activity").insert({
      order_id: orderId, action: "edit_info", actor_name: "AI", actor_role: "ai", actor_email: null,
      detail: { via: "ai_align", changed: { address_line: [before, after] } },
    });
  } catch { /* ignore */ }
}

/** Check in the background after the response is sent (Vercel waitUntil). */
export function queueAddressCheck(orderId: string): void {
  const p = checkOrderAddressById(orderId).catch(() => null);
  try {
    const ctx = (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.();
    if (typeof ctx?.waitUntil === "function") ctx.waitUntil(p);
  } catch { /* best-effort */ }
}
