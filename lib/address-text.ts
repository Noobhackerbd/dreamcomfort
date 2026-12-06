// lib/address-text.ts — an order's address as one line (what the courier receives). Pure,
// client-safe; the AI address check compares against it to know when a check is outdated.
export interface AddressFields {
  address_line?: string | null;
  area?: string | null;
  city?: string | null;
  district?: string | null;
}

export function addressText(o: AddressFields): string {
  const parts: string[] = [];
  for (const p of [o.address_line, o.area, o.city, o.district]) {
    const t = String(p ?? "").trim();
    if (t && !parts.some((x) => x.toLowerCase() === t.toLowerCase())) parts.push(t);
  }
  return parts.join(", ");
}

export type AddressLevel = "ok" | "weak" | "bad";
export interface AddressCheck {
  level: AddressLevel;
  issues: string[];   // short Bangla reasons, empty when ok
  local: string;      // house / road / village / para / landmark
  thana: string;      // thana / upazila / city area
  district: string;
  input: string;      // the address text that was checked (a later edit makes the check stale)
  checkedAt: string;
}
