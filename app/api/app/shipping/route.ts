// GET /api/app/shipping?d=YYYY-MM-DD — shipped that day (+ 7-day strip) and confirmed-not-shipped.
import { NextRequest } from "next/server";
import { shippedOn, confirmedNotShipped, bdToday } from "@/app/admin/shipping/data";
import { appMe, deny, json } from "@/lib/app-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await appMe();
  if (!me) return deny();
  const d0 = req.nextUrl.searchParams.get("d") || "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(d0) && d0 <= bdToday() ? d0 : bdToday();
  const [shipped, pending] = await Promise.all([shippedOn(d, 7), confirmedNotShipped()]);
  const row = (o: any) => ({
    id: o.id, no: o.order_number, name: o.customer_name, phone: o.customer_phone, status: o.status,
    courier: o.courier ?? "", tracking: o.tracking_id ?? "", courierStatus: o.courier_status ?? null, courierLast: o.courier_last_raw ?? null,
    labelPrinted: !!o.label_printed, total: o.total, items: o.items, pieces: o.pieces, at: o.at, how: o.how ?? null, by: o.by ?? null,
  });
  return json({
    ok: true, date: d, today: bdToday(),
    days: shipped.days,
    shipped: shipped.rows.map(row),
    pending: pending.rows.map(row),
  });
}
