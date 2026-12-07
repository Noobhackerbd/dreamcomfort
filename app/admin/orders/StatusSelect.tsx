"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateOrderStatus } from "./actions";
import { CancelReasonModal } from "@/components/admin/CancelReasonModal";

const OPTIONS: { value: string; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "processing", label: "Processing" },
  { value: "shipped", label: "Shipped" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "returned", label: "Returned" },
];

export function StatusSelect({ id, value }: { id: string; value: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState(value);
  const [pending, startTransition] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [askReason, setAskReason] = useState(false);

  function change(next: string, reason?: string) {
    // Cancelling asks why first.
    if (next === "cancelled" && reason === undefined) { setErr(null); setAskReason(true); return; }
    const prev = current;
    setCurrent(next);
    setErr(null);
    startTransition(async () => {
      const r = await updateOrderStatus(id, next, reason);
      // Not confirmed (e.g. CarryBee refused the order) → old status back + the reason.
      if (!r.ok) { setCurrent(prev); setErr(r.error || "Status change failed."); }
      else setAskReason(false);
      router.refresh();
    });
  }

  return (
    <span className="inline-flex flex-col gap-1">
    <select
      value={current}
      disabled={pending}
      onChange={(e) => change(e.target.value)}
      className="dc-input !w-auto !py-1.5 !px-2.5 text-xs font-medium"
    >
      {OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
    {err && <span className="max-w-xs text-[11px] leading-snug" style={{ color: "#b91c1c" }}>{err}</span>}
    {askReason && <CancelReasonModal busy={pending} onCancel={() => setAskReason(false)} onConfirm={(r) => change("cancelled", r)} />}
    </span>
  );
}
