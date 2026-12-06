// lib/address-text.ts — an order's address as one line (what the courier receives). Pure,
// client-safe; the AI address check compares against it to know when a check is outdated.
export interface AddressFields {
  address_line?: string | null;
  area?: string | null;
  city?: string | null;
  district?: string | null;
}

export function addressText(o: AddressFields): string {
  // The address line first; area / city / district only when the line doesn't already say them
  // (an AI-aligned line carries thana and district itself).
  let line = String(o.address_line ?? "").trim();
  for (const p of [o.area, o.city, o.district]) {
    const t = String(p ?? "").trim();
    if (t && !line.toLowerCase().includes(t.toLowerCase())) line = line ? `${line}, ${t}` : t;
  }
  return line;
}

/** Does the aligned line keep (almost) every word the customer wrote? Guards the automatic
 *  rewrite: if the AI dropped details, it is only offered, never applied by itself. */
export function keepsAllDetails(original: string, aligned: string): boolean {
  const a = aligned.toLowerCase();
  const words = original.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 3 || /\d/.test(w));
  if (!words.length) return !!aligned.trim();
  const kept = words.filter((w) => a.includes(w)).length;
  return kept / words.length >= 0.8 && aligned.trim().length >= original.trim().length * 0.6;
}

export type AddressLevel = "ok" | "weak" | "bad";
export interface AddressCheck {
  level: AddressLevel;
  issues: string[];   // short Bangla reasons, empty when ok
  local: string;      // house / road / village / para / landmark
  thana: string;      // thana / upazila / city area
  district: string;
  aligned?: string;   // the whole address on one line: local, thana, district (all the customer's details)
  input: string;      // the address text that was checked (a later edit makes the check stale)
  checkedAt: string;
  autoApplied?: boolean;     // the AI wrote `aligned` into the address line itself (once per order)
  beforeLine?: string | null; // the address line before the AI changed it (for "undo")
  revertedAt?: string | null; // someone put the old line back
}
