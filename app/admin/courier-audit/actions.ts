"use server";

// Admin → কুরিয়ার হিসাব: upload a courier invoice (CSV) or remove one.
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { getServerSupabase } from "@/lib/supabase/server";
import { parseInvoice, type InvoiceRow } from "@/lib/invoice-parse";

export type UploadResult = {
  ok: boolean;
  error?: string;
  file?: string;
  lines?: number;
  added?: number;
  already?: number;
  couriers?: Record<string, number>;
  notFound?: number;
  collected?: number;
  payout?: number;
};

const keyOf = (r: InvoiceRow) => [r.courier, r.consignment, r.lineType, r.lineDate ?? "", r.payout.toFixed(2)].join("|");

export async function uploadInvoice(fileName: string, text: string): Promise<UploadResult> {
  const me = await requireAdmin();
  const file = String(fileName || "invoice.csv").slice(0, 160);
  if (!text || text.length > 9_000_000) return { ok: false, error: "ফাইলটা খালি বা অনেক বড়।", file };
  const { rows, error } = parseInvoice(text);
  if (error) return { ok: false, error, file };
  if (!rows.length) return { ok: false, error: "কোনো লাইন পড়া যায়নি।", file };

  const db = getServerSupabase();
  // Our order for each line: by order number, else by the consignment (tracking id).
  const numbers = Array.from(new Set(rows.map((r) => r.orderNumber).filter((x): x is string => !!x && /^DC-\d+$/.test(x))));
  const cons = Array.from(new Set(rows.map((r) => r.consignment)));
  const byNo = new Map<string, string>();
  const byCons = new Map<string, string>();
  for (let i = 0; i < numbers.length; i += 200) {
    const { data } = await db.from("orders").select("id, order_number").in("order_number", numbers.slice(i, i + 200));
    for (const o of (data ?? []) as any[]) byNo.set(o.order_number, o.id);
  }
  for (let i = 0; i < cons.length; i += 200) {
    const { data } = await db.from("orders").select("id, tracking_id").in("tracking_id", cons.slice(i, i + 200));
    for (const o of (data ?? []) as any[]) byCons.set(o.tracking_id, o.id);
  }

  const seen = new Set<string>();
  const payload = rows.flatMap((r) => {
    const k = keyOf(r);
    if (seen.has(k)) return [];
    seen.add(k);
    return [{
      line_key: k, courier: r.courier, consignment: r.consignment, line_type: r.lineType, line_date: r.lineDate,
      order_number: r.orderNumber, order_id: (r.orderNumber && byNo.get(r.orderNumber)) || byCons.get(r.consignment) || null,
      phone: r.phone, collectable: r.collectable, collected: r.collected, delivery_fee: r.deliveryFee, cod_fee: r.codFee,
      discount: r.discount, promo: r.promo, additional: r.additional, compensation: r.compensation, adjustment: r.adjustment,
      final_fee: r.finalFee, payout: r.payout, weight: r.weight, invoice_id: r.invoiceId, payment_status: r.paymentStatus,
      invoice_file: file, uploaded_by: me.email,
    }];
  });

  // ON CONFLICT DO NOTHING: an invoice uploaded twice adds nothing; only new lines come back.
  let added = 0;
  for (let i = 0; i < payload.length; i += 500) {
    const { data, error: e } = await db.from("courier_invoice_lines")
      .upsert(payload.slice(i, i + 500), { onConflict: "line_key", ignoreDuplicates: true }).select("line_key");
    if (e) return { ok: false, error: /relation|does not exist|schema cache/i.test(e.message || "") ? "আগে supabase-migration-courier-audit.sql রান করুন।" : e.message || "সেভ হয়নি (সার্ভার)", file };
    added += (data ?? []).length;
  }

  const couriers: Record<string, number> = {};
  for (const r of rows) couriers[r.courier] = (couriers[r.courier] || 0) + 1;
  revalidatePath("/admin/courier-audit");
  return {
    ok: true, file, lines: payload.length, added, already: payload.length - added, couriers,
    notFound: payload.filter((p) => !p.order_id && p.line_type !== "insta_fee").length,
    collected: Math.round(rows.reduce((s, r) => s + r.collected, 0)),
    payout: Math.round(rows.reduce((s, r) => s + r.payout, 0) * 100) / 100,
  };
}

/** Remove every line that came from one uploaded file. */
export async function removeInvoiceFile(file: string) {
  await requireAdmin();
  const { error } = await getServerSupabase().from("courier_invoice_lines").delete().eq("invoice_file", file);
  revalidatePath("/admin/courier-audit");
  return { ok: !error, error: error?.message };
}
