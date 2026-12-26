// lib/invoice-parse.ts — read a courier's payment invoice (CSV) into plain rows.
//
// Works with Pathao's "paid invoice" export (Consignment_ID, Created_Date, Invoice type,
// Collected_Amount, …, Payout, Merchant_Order_ID) and CarryBee's invoice export. Columns are
// found by name (many spellings), so a re-ordered or slightly renamed export still reads.

export type InvoiceRow = {
  courier: "pathao" | "carrybee" | "other";
  consignment: string;
  lineType: string;          // delivery | return | insta_fee | exchange | … (lower-case, as the courier writes it)
  lineDate: string | null;   // ISO
  orderNumber: string | null;
  phone: string | null;      // digits only
  collectable: number;
  collected: number;
  deliveryFee: number;
  codFee: number;
  discount: number;
  promo: number;
  additional: number;
  compensation: number;
  finalFee: number;
  payout: number;
  adjustment: number;
  weight: number | null;
  invoiceId: string | null;
  paymentStatus: string | null;
};

/** RFC-4180-ish CSV → rows of cells (handles quotes, "" escapes, CRLF, a BOM). */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) out.push(row);
  return out;
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// For each field: header spellings we accept (after norm()).
const ALIASES: Record<string, string[]> = {
  consignment: ["consignment id", "consignment", "consignment no", "tracking id", "tracking", "parcel id"],
  lineType: ["invoice type", "delivery status", "type", "transfer type", "transaction type", "charge type", "delivery type"],
  lineDate: ["delivered date", "delivery date", "delivered at", "created date", "date", "created at", "payment date", "invoice date"],
  orderNumber: ["merchant order id", "merchant order", "order id", "order no"],
  phone: ["recipient phone", "customer phone", "phone", "recipient number", "receiver phone"],
  collectable: ["collectable amount", "cod amount", "amount to collect", "collectable"],
  collected: ["collected amount", "cash collected", "amount collected", "collected"],
  deliveryFee: ["delivery fee", "delivery charge", "shipping charge"],
  codFee: ["cod fee", "cod charge", "cash collection charge"],
  discount: ["discount"],
  promo: ["promo discount", "promo"],
  additional: ["additional charge", "extra charge", "weight charge"],
  compensation: ["compensation cost", "compensation"],
  finalFee: ["final fee", "total fee", "total charge", "net charge"],
  payout: ["payout", "billing amount", "net payable", "merchant payable", "payable amount", "amount paid"],
  adjustment: ["adjustment"],
  weight: ["weight"],
  invoiceId: ["invoice id", "invoice number", "invoice no"],
  paymentStatus: ["payment status"],
};

const num = (v: string | undefined) => {
  if (v == null) return 0;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function isoOf(v: string | undefined): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  // "2026-12-24 11:00:02" (Bangladesh time) → ISO with +06:00
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}+06:00`;
  const d2 = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); // 10-12-2026 (day-month-year)
  if (d2) return `${d2[3]}-${d2[2].padStart(2, "0")}-${d2[1].padStart(2, "0")}T00:00:00+06:00`;
  const d = Date.parse(t);
  return Number.isFinite(d) ? new Date(d).toISOString() : null;
}

export function courierOf(consignment: string): InvoiceRow["courier"] {
  if (/^D[A-Z]\d{6}/i.test(consignment)) return "pathao";        // DD231226ATXKYB
  if (/^[FRE]\d{3,}/i.test(consignment)) return "carrybee";      // F0919SG3K3N, R…, E…
  return "other";
}

/** CSV text → invoice rows, or an error saying which column is missing. */
export function parseInvoice(text: string): { rows: InvoiceRow[]; error?: string; columns?: string[] } {
  const grid = parseCsv(text);
  if (grid.length < 2) return { rows: [], error: "ফাইলে কোনো লাইন নেই।" };
  const head = grid[0].map(norm);
  const col: Record<string, number> = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    // Exact names first, in order of preference; then "contains".
    let idx = -1;
    for (const n of names) { idx = head.indexOf(n); if (idx >= 0) break; }
    if (idx < 0) for (const n of names) { idx = head.findIndex((h) => h.includes(n)); if (idx >= 0) break; }
    if (idx >= 0 && !Object.values(col).includes(idx)) col[field] = idx;
  }
  if (col.consignment == null) return { rows: [], error: "Consignment ID কলাম পাওয়া যায়নি — কুরিয়ারের invoice CSV দিন।", columns: grid[0] };
  const get = (r: string[], f: string) => (col[f] == null ? undefined : r[col[f]]);
  const rows: InvoiceRow[] = [];
  for (const r of grid.slice(1)) {
    const consignment = String(get(r, "consignment") ?? "").replace(/["']/g, "").trim();
    if (!consignment) continue;
    let t = String(get(r, "lineType") ?? "").trim().toLowerCase().replace(/\s+/g, "_") || "delivery";
    if (t === "delivered" || t === "partial_delivered" || t === "partial_delivery") t = "delivery";
    else if (t === "returned" || t === "return_delivered") t = "return";
    const phone = String(get(r, "phone") ?? "").replace(/\D/g, "") || null;
    const order = String(get(r, "orderNumber") ?? "").replace(/["']/g, "").trim();
    rows.push({
      courier: courierOf(consignment),
      consignment,
      lineType: t,
      lineDate: isoOf(get(r, "lineDate")),
      orderNumber: /^dc[-\s]?\d+/i.test(order) ? order.toUpperCase().replace(/^DC[-\s]?/, "DC-") : order || null,
      phone,
      collectable: num(get(r, "collectable")),
      collected: num(get(r, "collected")),
      deliveryFee: num(get(r, "deliveryFee")),
      codFee: num(get(r, "codFee")),
      discount: num(get(r, "discount")),
      promo: num(get(r, "promo")),
      additional: num(get(r, "additional")),
      compensation: num(get(r, "compensation")),
      finalFee: num(get(r, "finalFee")),
      payout: num(get(r, "payout")),
      adjustment: num(get(r, "adjustment")),
      weight: get(r, "weight") ? num(get(r, "weight")) : null,
      invoiceId: String(get(r, "invoiceId") ?? "").trim() || null,
      paymentStatus: String(get(r, "paymentStatus") ?? "").trim().toLowerCase() || null,
    });
  }
  return { rows };
}
