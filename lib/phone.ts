// lib/phone.ts — one place for Bangladeshi phone numbers.
//
// Orders store the local form 01XXXXXXXXX (no 88). Older rows may still hold
// 8801XXXXXXXXX / +8801XXXXXXXXX, so every lookup matches all forms (phoneVariants) or the
// 10-digit core (ilike). SMS, Meta CAPI and wa.me links add the country code themselves.

const BN = "০১২৩৪৫৬৭৮৯";
/** Bangla digits → English digits. */
export const enDigits = (v: string) => String(v || "").replace(/[০-৯]/g, (ch) => String(BN.indexOf(ch)));

/** 01XXXXXXXXX, or null when it isn't a BD mobile. Accepts +880 / 880 / 0088 / 88, Bangla
 *  digits, spaces, dashes and brackets. */
export function bdLocal(raw: string | null | undefined): string | null {
  let d = enDigits(String(raw || "")).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("880")) d = d.slice(3);
  else if (d.startsWith("88") && d.length > 11) d = d.slice(2);
  if (d.length === 10 && d.startsWith("1")) d = "0" + d;
  return /^01\d{9}$/.test(d) ? d : null;
}

/** What to store on an order: the local form when valid, else the digits as typed. */
export function phoneForStorage(raw: string | null | undefined): string {
  return bdLocal(raw) ?? enDigits(String(raw || "")).replace(/[^\d+]/g, "");
}

/** Every stored form of one number (for .in("customer_phone", …)). */
export function phoneVariantsOf(raw: string | null | undefined): string[] {
  const l = bdLocal(raw);
  if (!l) return raw ? [String(raw).trim()] : [];
  return [l, "88" + l, "+88" + l];
}

/** The last 10 digits (1XXXXXXXXX) — the same for every stored form. */
export const phoneCore = (raw: string | null | undefined) => enDigits(String(raw || "")).replace(/\D/g, "").slice(-10);

/**
 * A PostgREST or() filter for an order search box: phone in any form (Bangla digits, +880,
 * 880, 01…, part of a number), order number (DC-12345, dc12345, 12345) or customer name.
 */
export function orderSearchFilter(raw: string): string | null {
  const t = enDigits(String(raw || "")).replace(/[,()%*\\]/g, " ").trim();
  if (!t) return null;
  // "ip:1.2.3.4", a bare IP, or "device:fb.1…" (the browser id) → orders from it (lib/ip-risk.ts).
  const tag = t.match(/^(ip|device):\s*(\S+)$/i);
  const bareIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(t) || /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i.test(t);
  if (tag || bareIp) {
    const v = (tag ? tag[2] : t).replace(/["\\]/g, "");
    return tag && tag[1].toLowerCase() === "device" ? `fbp.eq."${v}"` : `client_ip.eq."${v}"`;
  }
  const parts: string[] = [];
  const digits = t.replace(/\D/g, "");
  const numberish = /^[\d\s+\-.]+$/.test(t);
  if (numberish && digits.length >= 3) {
    let core = digits;
    if (core.startsWith("00")) core = core.slice(2);
    if (core.startsWith("880")) core = core.slice(3);
    else if (core.startsWith("88") && core.length > 10) core = core.slice(2);
    if (core.startsWith("0")) core = core.slice(1);
    if (core.length >= 3) parts.push(`customer_phone.ilike.*${core}*`);
    parts.push(`order_number.ilike.*${digits}*`);
  } else {
    const dc = t.match(/^dc[\s-]*(\d{3,})$/i);
    if (dc) parts.push(`order_number.ilike.*${dc[1]}*`);
    parts.push(`customer_name.ilike.*${t}*`, `order_number.ilike.*${t}*`, `customer_phone.ilike.*${t}*`);
  }
  return parts.join(",");
}
