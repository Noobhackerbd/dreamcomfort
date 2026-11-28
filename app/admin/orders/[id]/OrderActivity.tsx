"use client";

// Who did what to this order (from order_activity), newest first.
import { useEffect, useState } from "react";
import { getOrderActivity } from "@/app/admin/team/actions";
import { describeActivity } from "@/lib/order-activity-labels";

type Row = Awaited<ReturnType<typeof getOrderActivity>>[number];
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });

export function OrderActivity({ orderId }: { orderId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    let alive = true;
    getOrderActivity(orderId).then((r) => { if (alive) setRows(r); }).catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [orderId]);
  if (!rows || rows.length === 0) return null;
  return (
    <section className="mt-4 rounded-2xl border bg-white p-4">
      <h3 className="mb-2 text-sm font-bold">কে কী করেছে</h3>
      <ol className="grid gap-1.5">
        {rows.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold">{a.who}</span>
            <span>{describeActivity(a.action, a.detail)}</span>
            <span className="ml-auto text-xs text-gray-500">{when(a.at)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
