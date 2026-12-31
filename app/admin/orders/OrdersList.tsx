"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { taka, bdDateTime } from "@/lib/format";
import { Icon } from "@/components/admin/icons";
import { CarryBeeActions } from "./CarryBeeActions";
import { isOurCourier } from "@/lib/courier-names";
import { CourierRatioChip } from "./CourierRatio";
import { SourceIcon } from "@/components/admin/SourceIcon";
import { OrderEditModal } from "./OrderEditModal";
import { OrderChatButton } from "./OrderChat";
import { CancelReasonModal } from "@/components/admin/CancelReasonModal";
import { bulkTrashOrders, bulkRestoreOrders, bulkPurgeOrders, logCallAttempt, resetCallAttempts, refreshCarryBeeStatus, updateOrderStatus, resendToCarryBee, checkOrderAddress, checkAddressesBatch, applyAlignedAddress, revertAiAddress, logCallClick } from "./actions";
import { addressText, type AddressCheck } from "@/lib/address-text";
// The map (Leaflet) loads only when an IP chip is clicked.
const IpLocationPopup = dynamic(() => import("./IpLocationPopup"), { ssr: false });

// Soft pastel status pills (matches the storefront's gentle palette).
const STATUS_META: Record<string, { label: string; icon: string; bg: string; fg: string }> = {
  pending: { label: "Pending", icon: "clock", bg: "#fef3e2", fg: "#b45309" },
  confirmed: { label: "Confirmed", icon: "check", bg: "#e8eefc", fg: "#2563eb" },
  processing: { label: "Processing", icon: "refresh", bg: "#f0e9fc", fg: "#7c3aed" },
  shipped: { label: "Shipped", icon: "truck", bg: "#e2f3f7", fg: "#0e7490" },
  delivered: { label: "Delivered", icon: "check", bg: "#e7f6ec", fg: "#16a34a" },
  cancelled: { label: "Cancelled", icon: "close", bg: "#fdeaea", fg: "#dc2626" },
  returned: { label: "Returned", icon: "refresh", bg: "#fdeede", fg: "#ea580c" },
};
const STATUS_ORDER = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "returned"];

function StatusPill({ id, value, compact, orderNumber }: { id: string; value: string; compact?: boolean; orderNumber?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(value);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [askReason, setAskReason] = useState(false);
  const meta = STATUS_META[current] ?? { label: current, icon: "clock", bg: "var(--a-surface-2)", fg: "var(--a-text)" };

  function pick(next: string, reason?: string) {
    // Cancelling asks why first.
    if (next === "cancelled" && reason === undefined) { setOpen(false); setErr(null); setAskReason(true); return; }
    const prev = current;
    setCurrent(next);
    setOpen(false);
    setErr(null);
    start(async () => {
      const r = await updateOrderStatus(id, next, reason);
      // Not confirmed (e.g. CarryBee refused the order) → show why and put the old status back.
      if (!r.ok) { setCurrent(prev); setErr(r.error || "Status change failed."); }
      else setAskReason(false);
      router.refresh();
    });
  }

  return (
    <div className="relative inline-flex">
      {compact ? (
        <button onClick={() => setOpen((o) => !o)} disabled={pending} className="inline-flex items-center gap-1 text-[11px] font-bold disabled:opacity-60" style={{ color: meta.fg }}>
          <Icon name={meta.icon} className={"h-3 w-3 " + (pending ? "animate-spin" : "")} />
          {meta.label}
          <Icon name="chevronDown" className="h-3 w-3 opacity-60" />
        </button>
      ) : (
        <button onClick={() => setOpen((o) => !o)} disabled={pending} className="dc-softpill disabled:opacity-60" style={{ background: meta.bg, color: meta.fg }}>
          <Icon name={meta.icon} className={"h-3.5 w-3.5 " + (pending ? "animate-spin" : "")} />
          {meta.label}
          <Icon name="chevronDown" className="h-3 w-3 opacity-70" />
        </button>
      )}
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-9 z-30 w-44 dc-card p-1" style={{ boxShadow: "var(--a-shadow-lg)" }}>
            {STATUS_ORDER.map((s) => {
              const m = STATUS_META[s];
              const on = s === current;
              return (
                <button key={s} onClick={() => pick(s)} className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-[var(--a-surface-2)]">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ background: m.fg }} />
                  <span className={on ? "font-semibold" : ""}>{m.label}</span>
                  {on && <Icon name="check" className="h-3.5 w-3.5 ml-auto opacity-60" />}
                </button>
              );
            })}
          </div>
        </>
      )}
      {askReason && (
        <CancelReasonModal orderLabel={orderNumber} busy={pending} onCancel={() => setAskReason(false)} onConfirm={(r) => pick("cancelled", r)} />
      )}
      {err && (
        <div className="absolute left-0 top-9 z-30 w-72 rounded-lg p-2.5 text-xs" style={{ background: "#fdeaea", color: "#b91c1c", boxShadow: "var(--a-shadow-lg)" }}>
          <div className="flex items-start gap-2">
            <span className="flex-1">{err}</span>
            <button onClick={() => setErr(null)} aria-label="Close" className="shrink-0 font-bold">×</button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface OrderRow {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  address_line: string;
  area: string;
  city: string;
  district: string;
  courier: string;
  tracking_id: string;
  total: number;
  status: string;
  created_at: string;
  notes?: string;
  courier_note?: string;
  call_attempts?: number;
  is_booked?: boolean;
  booked_date?: string | null;
  source?: string | null;
  courier_status?: string | null;
  courier_pickup_at?: string | null;
  courier_last_raw?: string | null;
  address_check?: AddressCheck | null; // undefined = column not there yet
  cancel_reason?: string | null;
  ipRisk?: import("@/lib/ip-risk").IpRisk | null;
  ipGeo?: { ip: string | null; city: string | null; region: string | null; country: string | null; lat?: number | null; lng?: number | null } | null;
  items: { product_name: string; quantity: number; image?: string | null }[];
  courierRatio?: import("@/lib/bdcourier").CourierRatio | null;
  courierCheckedAt?: number | null;
  is_manual?: boolean;
  user_agent?: string | null;
  first_product_id?: string | null;
  risk?: import("@/lib/order-risk").OrderRisk;
  riskSms?: { at: string; ok: boolean; amount: number };
  // Repeat-customer info (computed from order history — admin display only).
  customerSeq?: number;   // this order is the customer's Nth order (1 = new)
  customerTotal?: number; // customer's all-time order count
  dupOrders?: string[];   // same phone, other live orders within ±3 days ("DC-123 (pending)")
}

/** 1→"1st", 2→"2nd", 3→"3rd", 4→"4th" … */
function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Small colored pill for the saved courier tracking status.
const COURIER_STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  pending: { label: "Courier: Pending", bg: "#f1f5f9", fg: "#475569" },
  pickup_requested: { label: "Pickup requested", bg: "#fef3e2", fg: "#b45309" },
  in_transit: { label: "In transit", bg: "#e2f3f7", fg: "#0e7490" },
  delivered: { label: "Delivered", bg: "#e7f6ec", fg: "#16a34a" },
  returned: { label: "Returned", bg: "#fdeede", fg: "#ea580c" },
  hold: { label: "On hold", bg: "#fef9c3", fg: "#a16207" },
  cancelled: { label: "Cancelled", bg: "#fdeaea", fg: "#dc2626" },
};

function CourierStatusPill({ status, pickupAt }: { status?: string | null; pickupAt?: string | null }) {
  if (!status) return null;
  const missed = status === "pickup_requested" && pickupAt && Date.now() - new Date(pickupAt).getTime() >= 20 * 3600000;
  const meta = missed
    ? { label: "⚠ Missed pickup", bg: "#fdeaea", fg: "#dc2626" }
    : COURIER_STATUS_META[status] ?? { label: status, bg: "#f1f5f9", fg: "#475569" };
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap" style={{ background: meta.bg, color: meta.fg }}>
      {meta.label}
    </span>
  );
}

const CALL_LIMIT = 3;
const LAST_CALLED_KEY = "dc:lastCalledOrderId";

function CallButton({ id, phone, attempts, onCalled }: { id: string; phone: string; attempts: number; onCalled: (id: string) => void }) {
  const router = useRouter();
  const [n, setN] = useState(attempts ?? 0);
  const [busy, setBusy] = useState(false);

  async function onClick() {
    if (busy) return;
    setBusy(true);
    onCalled(id);
    const res = await logCallAttempt(id);
    setBusy(false);
    if ((res as any)?.needsMigration) {
      alert("To enable call attempts, add the call_attempts column to the orders table (DB migration).");
    } else if (res.ok && typeof res.count === "number") {
      setN(res.count);
    }
    try { window.location.href = telLink(phone); } catch {}
    setTimeout(() => router.refresh(), 400);
  }

  const reached = n >= CALL_LIMIT;
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="dc-act dc-act-sm"
      style={reached ? { color: "#c23636" } : undefined}
      title={`Call${n > 0 ? ` — ${n}/${CALL_LIMIT} attempts` : ""}`}
    >
      <Icon name="phone" className="h-4 w-4" />
      {n > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center text-white" style={{ background: reached ? "#dc2626" : "var(--a-brand)" }}>{n}</span>
      )}
    </button>
  );
}

function ResetAttemptButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function onClick() {
    if (busy) return;
    setBusy(true);
    await resetCallAttempts(id);
    setBusy(false);
    router.refresh();
  }
  return (
    <button onClick={onClick} disabled={busy} className="dc-act dc-act-sm" title="Reset call attempts">
      <Icon name="refresh" className="h-4 w-4" />
    </button>
  );
}

// ---- CarryBee: auto status (cached + hourly re-check) ----
const CB_REFRESH_MS = 60 * 60 * 1000;
const cbCacheKey = (t: string) => `dc:cbstatus:${t}`;
function readCbCache(t: string): { status: string; ts: number } | null {
  try { const raw = localStorage.getItem(cbCacheKey(t)); if (raw) { const o = JSON.parse(raw); if (o && typeof o.status === "string" && typeof o.ts === "number") return o; } } catch {}
  return null;
}
function writeCbCache(t: string, status: string, ts: number) {
  try { localStorage.setItem(cbCacheKey(t), JSON.stringify({ status, ts })); } catch {}
}
function agoLabel(ts: number): string {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

function CarryBeeStatusChip({ orderId, tracking, orderNumber, courierStatus, orderStatus, courier }: { orderId: string; tracking: string; orderNumber: string; courierStatus?: string | null; orderStatus?: string; courier?: string | null }) {
  const [status, setStatus] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState(false);

  async function load(force?: boolean) {
    if (!force) {
      const c = readCbCache(tracking);
      if (c && Date.now() - c.ts < CB_REFRESH_MS) { setStatus(c.status); setCheckedAt(c.ts); setErr(false); setBusy(false); return; }
      if (c) { setStatus(c.status); setCheckedAt(c.ts); }
    }
    setBusy(true); setErr(false);
    try {
      const res = await refreshCarryBeeStatus(tracking);
      if ((res as any)?.ok) { const s = (res as any).status ?? "—"; const now = Date.now(); setStatus(s); setCheckedAt(now); writeCbCache(tracking, s, now); }
      else setErr(!readCbCache(tracking));
    } catch { setErr(!readCbCache(tracking)); }
    setBusy(false);
  }

  useEffect(() => {
    load();
    const iv = setInterval(() => load(true), CB_REFRESH_MS);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracking]);

  return (
    <span className="inline-flex items-center gap-1">
      <button
        onClick={() => load(true)}
        disabled={busy}
        className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5"
        title={`${courier || "Courier"}${checkedAt ? ` · checked ${agoLabel(checkedAt)}` : ""} · click to refresh`}
        style={{ color: "#1f7a4d" }}
      >
        <Icon name="truck" className={"h-3.5 w-3.5 " + (busy ? "animate-spin" : "")} />
        {courier === "Pathao" && <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#fdecec", color: "#e11d48" }}>Pathao</span>}
        <span className="truncate max-w-[120px]">{status ? status : busy ? "Loading…" : err ? "No status" : "—"}</span>
        {checkedAt && <span style={{ opacity: 0.55, fontWeight: 500 }}>· {agoLabel(checkedAt)}</span>}
      </button>
      {orderStatus === "confirmed" && (
        <a href={`/admin/orders/${orderId}/label`} target="_blank" rel="noopener" className="dc-act dc-act-sm" title="Print sticker / label">
          <Icon name="print" className="h-4 w-4" />
        </a>
      )}
      <ResendButton orderId={orderId} orderNumber={orderNumber} tracking={tracking}
        urgent={courierStatus === "cancelled" || /reject|cancel/i.test(status || "")} />
    </span>
  );
}

function CarryBeeSendToggle({ cbReady, order }: { cbReady: boolean; order: OrderRow }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button type="button" onClick={() => setOpen((v) => !v)} className="dc-act dc-act-sm" title="কুরিয়ারে পাঠান">
        <Icon name="truck" className="h-4 w-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-40 w-56 dc-card p-2" style={{ boxShadow: "var(--a-shadow-lg)" }}>
          <CarryBeeActions
            configured={cbReady}
            compact
            order={{
              id: order.id, orderNumber: order.order_number, name: order.customer_name, phone: order.customer_phone,
              address: addressText(order),
              total: Number(order.total),
              quantity: (order.items ?? []).reduce((n, it) => n + Number(it.quantity || 0), 0) || 1,
              description: (order.items ?? []).map((it) => `${it.product_name} x${it.quantity}`).join(", "),
              courier: order.courier ?? "", trackingId: order.tracking_id ?? "", courierNote: order.courier_note ?? "",
            }}
          />
          </div>
        </>
      )}
    </span>
  );
}

function CarryBeeCell({ cbReady, order }: { cbReady: boolean; order: OrderRow }) {
  const sent = isOurCourier(order.courier) && !!order.tracking_id;
  return sent
    ? <CarryBeeStatusChip orderId={order.id} tracking={order.tracking_id} orderNumber={order.order_number} courierStatus={order.courier_status} orderStatus={order.status} courier={order.courier} />
    : <CarryBeeSendToggle cbReady={cbReady} order={order} />;
}

/** The courier rejected / cancelled the parcel → book it again with the same details. */
/** Same device / same IP as other orders (lib/ip-risk.ts): red when one of them was returned. */
function IpRiskChip({ r }: { r: import("@/lib/ip-risk").IpRisk }) {
  const red = r.level === "risk";
  const n = r.device + r.ip;
  const who = r.device ? "একই ডিভাইস" : "একই IP";
  const parts = [`${n}টা অর্ডার`];
  if (r.returned) parts.push(`${r.returned} রিটার্ন`);
  if (r.cancelled) parts.push(`${r.cancelled} ক্যান্সেল`);
  if (r.phones) parts.push(`${r.phones}টা অন্য নম্বর`);
  const title = `${who} থেকে আরও অর্ডার${r.device && r.ip ? ` (ডিভাইস ${r.device}, IP ${r.ip})` : ""}:\n${r.list.join("\n")}` +
    (r.device ? "" : "\n\nশুধু IP মিলেছে — মোবাইল ডাটায় অনেকে একই IP পায়, তাই নিশ্চিত না।");
  return (
    <Link href={`/admin/orders?q=${encodeURIComponent(r.q)}`} title={title}
      className="mt-0.5 mr-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] font-bold"
      style={red ? { background: "#fef3f2", color: "#b42318" } : { background: "#fffaeb", color: "#b54708" }}>
      {red ? "⚠" : "↻"} {who} · {parts.join(" · ")}
    </Link>
  );
}

function ResendButton({ orderId, orderNumber, tracking, urgent }: { orderId: string; orderNumber: string; tracking: string; urgent: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true); setErr(null);
    const r = await resendToCarryBee(orderId);
    setBusy(false);
    if (!r.ok) return setErr(r.error || "পাঠানো যায়নি");
    try { localStorage.removeItem(`dc:cbstatus:${tracking}`); } catch {}
    setOpen(false);
    router.refresh();
  }
  return (
    <>
      <button type="button" onClick={() => { setErr(null); setOpen(true); }}
        className={urgent ? "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold" : "dc-act dc-act-sm"}
        style={urgent ? { background: "#fdeaea", color: "#dc2626" } : undefined}
        title="কুরিয়ার রিজেক্ট করলে — একই তথ্যে আবার পাঠান">
        <Icon name="refresh" className={urgent ? "h-3.5 w-3.5" : "h-4 w-4"} />{urgent && "আবার পাঠান"}
      </button>
      {open && (
        <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" onClick={() => !busy && setOpen(false)}>
          <div className="dc-card w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-lg mb-1">{orderNumber} আবার কুরিয়ারে পাঠাবেন?</h3>
            <p className="text-sm dc-muted mb-2">একই নাম, ফোন, ঠিকানা আর টাকায় একই কুরিয়ারে নতুন কনসাইনমেন্ট হবে। পুরনো আইডি <b className="font-mono">{tracking}</b> বাদ যাবে, নতুন লেবেল প্রিন্ট করতে হবে।</p>
            <p className="text-xs mb-4" style={{ color: "#b45309" }}>পুরনো পার্সেল যদি কুরিয়ারে এখনো চালু থাকে, দুইটা পার্সেল হয়ে যেতে পারে — শুধু রিজেক্ট/বাতিল হলে পাঠান।</p>
            {err && <p className="text-sm text-red-600 mb-3">{err}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setOpen(false)} disabled={busy} className="dc-btn">বাতিল</button>
              <button onClick={go} disabled={busy} className="dc-btn dc-btn-solid disabled:opacity-60">{busy ? "পাঠানো হচ্ছে…" : "হ্যাঁ, আবার পাঠান"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const ADDR_META = {
  ok: { label: "ঠিকানা ঠিক আছে", short: "ঠিকানা ✓", bg: "#e7f6ec", fg: "#15803d" },
  weak: { label: "ঠিকানা দুর্বল", short: "ঠিকানা দুর্বল", bg: "#fef3e2", fg: "#b45309" },
  bad: { label: "ঠিকানা অসম্পূর্ণ", short: "ঠিকানা অসম্পূর্ণ", bg: "#fdeaea", fg: "#dc2626" },
} as const;

/** AI address check on the card: a quiet ✓ when fine; a warning with the reasons and the
 *  aligned address (one tap to use it) when the rider may not find the customer. */
function AddressChip({ order, check, onEdit, onChecked }: {
  order: OrderRow; check: AddressCheck | null; onEdit: () => void; onChecked: (c: AddressCheck) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!check) return null;
  const stale = check.input !== addressText(order);
  const m = ADDR_META[check.level] ?? ADDR_META.bad;
  const aligned = (check.aligned || [check.local, check.thana, check.district].filter(Boolean).join(", ")).trim();
  const aiChanged = !!check.autoApplied && !check.revertedAt && check.beforeLine != null;
  const canApply = !stale && !aiChanged && !!aligned && aligned !== (order.address_line || "").trim();

  async function recheck() {
    setBusy(true); setErr(null);
    const r = await checkOrderAddress(order.id, true);
    setBusy(false);
    if (r.ok && r.check) onChecked(r.check); else setErr(r.error || "চেক করা যায়নি");
  }
  async function undo() {
    setBusy(true); setErr(null);
    const r = await revertAiAddress(order.id);
    setBusy(false);
    if (!r.ok) return setErr(r.error || "হয়নি");
    setOpen(false);
    router.refresh();
  }
  async function apply() {
    setBusy(true); setErr(null);
    const r = await applyAlignedAddress(order.id);
    setBusy(false);
    if (!r.ok) return setErr(r.error || "হয়নি");
    setOpen(false);
    router.refresh();
  }

  return (
    <span className="relative inline-flex">
      <button type="button" onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap"
        style={{ background: stale ? "#f1f5f9" : m.bg, color: stale ? "#64748b" : m.fg }}
        title={stale ? "ঠিকানা বদলেছে — আবার চেক করুন" : check.issues.join(" · ") || m.label}>
        <Icon name="map" className="h-3 w-3" />{stale ? "ঠিকানা · আবার চেক" : m.short}
        {aiChanged && !stale && <span className="ml-0.5 rounded-full px-1 text-[9px] font-bold" style={{ background: "#ede9fe", color: "#6d28d9" }}>AI সাজিয়েছে</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-7 z-40 w-72 dc-card p-3 text-xs" style={{ boxShadow: "var(--a-shadow-lg)" }}>
            <p className="font-bold text-[13px] mb-1" style={{ color: m.fg }}>AI: {m.label}</p>
            {check.issues.length > 0 && (
              <ul className="mb-2 list-disc pl-4" style={{ color: "var(--a-text)" }}>
                {check.issues.map((t) => <li key={t}>{t}</li>)}
              </ul>
            )}
            <p className="dc-muted">এখনকার ঠিকানা{aiChanged ? " (AI সাজিয়েছে)" : ""}:</p>
            <p className="mb-2 font-semibold">{order.address_line || "—"}</p>
            {aiChanged && (
              <>
                <p className="dc-muted">কাস্টমার লিখেছিল:</p>
                <p className="mb-2">{check.beforeLine || "—"}</p>
              </>
            )}
            {!aiChanged && aligned && aligned !== (order.address_line || "").trim() && (
              <>
                <p className="dc-muted">AI-র সাজানো ঠিকানা:</p>
                <p className="mb-2">{aligned}</p>
              </>
            )}
            <p className="mb-1">
              {check.thana ? <>থানা: <b>{check.thana}</b></> : <span style={{ color: "#dc2626" }}>থানা নেই</span>}
              {" · "}
              {check.district ? <>জেলা: <b>{check.district}</b></> : <span style={{ color: "#dc2626" }}>জেলা নেই</span>}
            </p>
            {err && <p className="mb-1 text-red-600">{err}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {canApply && <button type="button" disabled={busy} onClick={apply} className="dc-btn text-xs disabled:opacity-50">সাজানোটা বসান</button>}
              {aiChanged && <button type="button" disabled={busy} onClick={undo} className="dc-btn text-xs disabled:opacity-50">আগের ঠিকানায় ফেরত</button>}
              <button type="button" onClick={() => { setOpen(false); onEdit(); }} className="dc-btn text-xs">হাতে ঠিক করুন</button>
              <button type="button" disabled={busy} onClick={recheck} className="dc-btn text-xs disabled:opacity-50">{busy ? "…" : "আবার চেক"}</button>
            </div>
          </div>
        </>
      )}
    </span>
  );
}

export function OrdersList({ orders, cbReady, bdcReady, isTrash, canPurge = true, aiAddress = false }: { orders: OrderRow[]; cbReady: boolean; bdcReady?: boolean; isTrash?: boolean; canPurge?: boolean; aiAddress?: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmMode, setConfirmMode] = useState<null | "trash" | "purge">(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [ipFor, setIpFor] = useState<string | null>(null);
  const ipOrder = ipFor ? orders.find((x) => x.id === ipFor) : null;
  const [lastCalledId, setLastCalledId] = useState<string | null>(null);
  // AI address checks: saved ones from the page, plus ones checked now for orders without one.
  const [checks, setChecks] = useState<Record<string, AddressCheck>>({});
  const checkOf = (o: OrderRow) => checks[o.id] ?? o.address_check ?? null;
  useEffect(() => {
    if (!aiAddress || isTrash) return;
    const todo = orders
      .filter((o) => ["pending", "confirmed", "processing"].includes(o.status))
      .filter((o) => !o.address_check || o.address_check.input !== addressText(o))
      .map((o) => o.id)
      .slice(0, 24);
    if (!todo.length) return;
    let alive = true;
    (async () => {
      for (let i = 0; i < todo.length && alive; i += 8) {
        try {
          const got = await checkAddressesBatch(todo.slice(i, i + 8));
          if (alive) setChecks((prev) => ({ ...prev, ...got }));
          // The AI rewrote some address lines → reload so the cards show the new lines.
          if (alive && Object.entries(got).some(([id, c]) => { const o = orders.find((x) => x.id === id); return !!o && c.input !== addressText(o); })) router.refresh();
        } catch { break; }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, aiAddress, isTrash]);

  useEffect(() => { try { setLastCalledId(localStorage.getItem(LAST_CALLED_KEY)); } catch {} }, []);
  function markCalled(id: string) {
    setLastCalledId(id);
    try { localStorage.setItem(LAST_CALLED_KEY, id); } catch {}
  }

  const allSelected = orders.length > 0 && selected.size === orders.length;
  const someSelected = selected.size > 0;

  function toggle(id: string) {
    setSelected((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  }
  function toggleAll() { setSelected(allSelected ? new Set() : new Set(orders.map((o) => o.id))); }
  const ids = () => Array.from(selected);

  async function doTrash() {
    setBusy(true); setErr(null);
    const res = await bulkTrashOrders(ids());
    setBusy(false);
    if (!res.ok) return setErr(res.error ?? "Failed.");
    setConfirmMode(null); setSelected(new Set()); router.refresh();
  }
  async function doRestore() {
    setBusy(true); setErr(null);
    const res = await bulkRestoreOrders(ids());
    setBusy(false);
    if (!res.ok) return setErr(res.error ?? "Failed.");
    setSelected(new Set()); router.refresh();
  }
  async function doPurge() {
    if (!code.trim()) return setErr("Enter the delete code.");
    setBusy(true); setErr(null);
    const res = await bulkPurgeOrders(ids(), code.trim());
    setBusy(false);
    if (!res.ok) return setErr(res.error ?? "Delete failed.");
    setConfirmMode(null); setCode(""); setSelected(new Set()); router.refresh();
  }

  const selectedCount = selected.size;
  const selectedTotal = useMemo(
    () => orders.filter((o) => selected.has(o.id)).reduce((n, o) => n + Number(o.total || 0), 0),
    [orders, selected]
  );

  // "ঝুঁকি বেশি আগে": the orders on this page with the highest return risk first (remembered).
  const hasRisk = orders.some((o) => o.risk);
  const [byRisk, setByRiskState] = useState(false);
  useEffect(() => { try { setByRiskState(localStorage.getItem("dc:orders:byRisk") === "1"); } catch {} }, []);
  const setByRisk = (v: boolean) => { setByRiskState(v); try { localStorage.setItem("dc:orders:byRisk", v ? "1" : "0"); } catch {} };
  const shown = useMemo(() => (byRisk && hasRisk ? [...orders].sort((a, b) => (b.risk?.p ?? -1) - (a.risk?.p ?? -1)) : orders), [orders, byRisk, hasRisk]);

  if (orders.length === 0) {
    return <p className="text-center dc-muted py-12">{isTrash ? "Trash is empty." : "No orders."}</p>;
  }

  return (
    <div>
      {/* Select-all + bulk toolbar */}
      <div className="flex items-center justify-between gap-3 mb-3 dc-card px-4 py-2.5">
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <input type="checkbox" checked={allSelected} onChange={toggleAll} className="h-4 w-4 accent-gray-900" />
          Select all
          {someSelected && <span className="dc-muted">({selectedCount} selected)</span>}
        </label>
        {someSelected && (
          isTrash ? (
            <div className="flex items-center gap-2">
              <button onClick={doRestore} disabled={busy} className="dc-btn disabled:opacity-60"><Icon name="refresh" className="h-3.5 w-3.5" /> Restore</button>
              {canPurge && <button onClick={() => { setErr(null); setCode(""); setConfirmMode("purge"); }} className="dc-btn" style={{ color: "#b91c1c", borderColor: "#f0c9c9" }}>Delete permanently</button>}
            </div>
          ) : (
            <button onClick={() => { setErr(null); setConfirmMode("trash"); }} className="dc-btn" style={{ color: "#b91c1c", borderColor: "#f0c9c9" }}>Move {selectedCount} to trash</button>
          )
        )}
      </div>

      {hasRisk && (
        <div className="mb-2 flex items-center justify-end gap-2 text-[12px]">
          <span className="dc-muted">সাজান:</span>
          <button type="button" onClick={() => setByRisk(false)} className="rounded-full px-2.5 py-1 font-semibold" style={!byRisk ? { background: "var(--a-text)", color: "#fff" } : { border: "1px solid var(--a-border)" }}>নতুন আগে</button>
          <button type="button" onClick={() => setByRisk(true)} className="rounded-full px-2.5 py-1 font-semibold" style={byRisk ? { background: "#b42318", color: "#fff" } : { border: "1px solid var(--a-border)" }}>ঝুঁকি বেশি আগে</button>
        </div>
      )}
      <div className="space-y-2">
        {shown.map((o) => {
          const on = selected.has(o.id);
          const lastCalled = !on && o.id === lastCalledId;
          const sMeta = STATUS_META[o.status] ?? { fg: "var(--a-faint)" };
          const stripColor = lastCalled ? "#e0a52e" : (sMeta.fg as string);
          return (
            <div
              key={o.id}
              className={"dc-card relative transition " + (isTrash ? "opacity-90 " : "")}
              style={{
                paddingLeft: 13, paddingRight: 10, paddingTop: 8, paddingBottom: 8,
                background: lastCalled && !on ? "#fffdf6" : undefined,
                boxShadow: [
                  `inset 3px 0 0 ${stripColor}`,
                  "0 1px 2px rgba(17,24,39,.04)",
                  on ? "0 0 0 2px rgba(17,24,39,.16)" : "",
                ].filter(Boolean).join(", "),
              }}
            >
              <div className="flex items-start gap-2">
                <input type="checkbox" checked={on} onChange={() => toggle(o.id)} className="mt-0.5 h-4 w-4 accent-gray-900 shrink-0" aria-label={`Select ${o.order_number}`} />
                <OrderThumb items={o.items} />
                <div className="flex-1 min-w-0">
                  {/* Row 1: order no + status + time + price */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-x-1.5 gap-y-0.5 flex-wrap min-w-0">
                      <button onClick={() => setEditId(o.id)} className="text-[13px] font-bold hover:underline">{o.order_number}</button>
                      <span title={`Source: ${o.source || "direct"}`} className="inline-flex shrink-0"><SourceIcon source={o.source} size={14} /></span>
                      {(/messenger|m\.me|whatsapp/i.test(o.source || "") || /Messenger চ্যাট/.test(o.notes || "")) && <OrderChatButton orderId={o.id} orderNumber={o.order_number} />}
                      {!isTrash && <StatusPill id={o.id} value={o.status} compact orderNumber={o.order_number} />}
                      <span className="text-[10px] font-medium whitespace-nowrap" style={{ color: "var(--a-faint)" }}>· {bdDateTime(o.created_at)}</span>
                      {lastCalled && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: "#fbf1dd", color: "#a5710f" }}>Last call</span>}
                      {o.is_booked && (o.booked_date && o.booked_date <= new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10)
                        ? <span title={`Booked for ${o.booked_date}`} className="text-[9px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: "#fdeaea", color: "#dc2626" }}>Booked · আজ কল</span>
                        : <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>Booked{o.booked_date ? ` · ${o.booked_date.slice(5)}` : ""}</span>)}
                      {(o.customerSeq ?? 0) >= 2 && (
                        <span
                          title={`Repeat customer — ${o.customerTotal ?? o.customerSeq} orders total`}
                          className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                          style={{ background: "#f3e8ff", color: "#7c3aed" }}
                        >
                          <Icon name="refresh" className="h-2.5 w-2.5" />
                          {ordinal(o.customerSeq as number)} order
                        </span>
                      )}
                      {o.dupOrders?.length ? (
                        <span
                          title={`একই নম্বরে ৩ দিনের মধ্যে: ${o.dupOrders.join(", ")} — একটা কনফার্ম করলে বাকি পেন্ডিংগুলো নিজে থেকে ক্যান্সেল হবে`}
                          className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                          style={{ background: "#fff7ed", color: "#c2410c" }}
                        >
                          ⚠ ডুপ্লিকেট · আরও {o.dupOrders.length}টা
                        </span>
                      ) : null}
                      <CourierStatusPill status={o.courier_status} pickupAt={o.courier_pickup_at} />
                    </div>
                    <p className="font-bold text-[14px] whitespace-nowrap shrink-0">{taka(Number(o.total))}</p>
                  </div>

                  {/* Row 2: name + phone on one line */}
                  <div className="text-[12.5px] mt-0.5 truncate">
                    <span className="font-semibold">{o.customer_name}</span>
                    {o.customer_phone && <a href={telLink(o.customer_phone)} onClick={() => { markCalled(o.id); logCallClick(o.id).catch(() => {}); }} className="ml-1.5 font-semibold tabular-nums" style={{ color: "var(--a-brand)" }}>{toLocalDisplay(o.customer_phone)}</a>}
                  </div>

                  {/* Row 3: address · items on one line */}
                  <p className="text-[11.5px] truncate" style={{ color: "var(--a-faint)" }}>
                    {[o.address_line, (o.items ?? []).map((it) => `${it.product_name} ×${it.quantity}`).join(", ")].filter(Boolean).join(" · ")}
                  </p>
                  {!isTrash && o.risk && <RiskChip risk={o.risk} sms={o.riskSms} />}
                  {!isTrash && aiAddress && checkOf(o) && (checkOf(o)!.level !== "ok" || checkOf(o)!.autoApplied || ["pending", "confirmed"].includes(o.status)) && (
                    <div className="mt-0.5">
                      <AddressChip order={o} check={checkOf(o)} onEdit={() => setEditId(o.id)} onChecked={(c) => setChecks((prev) => ({ ...prev, [o.id]: c }))} />
                    </div>
                  )}
                  {o.ipRisk && <IpRiskChip r={o.ipRisk} />}
                  {o.ipGeo && (o.ipGeo.city || o.ipGeo.ip) && (
                    <button type="button" onClick={() => setIpFor(o.id)} className="mt-0.5 mr-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={{ background: "var(--a-border-soft, #f2f4f7)", color: "var(--a-muted, #475467)" }}
                      title={`অর্ডারটা এই IP থেকে এসেছে (আনুমানিক এলাকা): ${o.ipGeo.ip ?? "?"} · ${[o.ipGeo.city, o.ipGeo.region, o.ipGeo.country].filter(Boolean).join(", ")} — ক্লিক করলে ম্যাপে দেখাবে`}>
                      <Icon name="map" className="h-3 w-3" />IP · {o.ipGeo.city || o.ipGeo.region || o.ipGeo.country || o.ipGeo.ip}
                    </button>
                  )}
                  {o.status === "cancelled" && o.cancel_reason && (
                    <p className="mt-1 text-[11px] rounded px-1.5 py-0.5 inline-block truncate max-w-full" style={{ color: "#b91c1c", background: "#fdeaea" }}>ক্যান্সেলের কারণ: {o.cancel_reason}</p>
                  )}
                  {o.courier_note && o.courier_note.trim() && (
                    <p className="mt-1 mr-1 text-[11px] rounded px-1.5 py-0.5 inline-block truncate max-w-full" style={{ color: "#1d4ed8", background: "#e8effd" }} title="কুরিয়ার নোট — কুরিয়ারে যায়">🚚 {o.courier_note}</p>
                  )}
                  {o.notes && o.notes.trim() && (
                    <p className="mt-1 text-[11px] rounded px-1.5 py-0.5 inline-block truncate max-w-full" style={{ color: "#9a6a12", background: "#fdf6e6" }}>{o.notes}</p>
                  )}

                  {/* Courier success rate (BD Courier fraud check) */}
                  {!isTrash && bdcReady && o.customer_phone && (
                    <div className="mt-1">
                      <CourierRatioChip phone={o.customer_phone} enabled={bdcReady} data={o.courierRatio ?? null} checkedAt={o.courierCheckedAt ?? null} />
                    </div>
                  )}

                  {/* Action row — compact icons */}
                  {!isTrash && (
                    <div className="mt-1.5 flex items-center gap-0.5 flex-wrap">
                      {o.customer_phone && <CallButton id={o.id} phone={o.customer_phone} attempts={o.call_attempts ?? 0} onCalled={markCalled} />}
                      {o.customer_phone && (o.call_attempts ?? 0) > 0 && <ResetAttemptButton id={o.id} />}
                      {o.customer_phone && (
                        <a href={waLink(o.customer_phone)} target="_blank" rel="noopener" className="dc-act dc-act-sm" title="WhatsApp">
                          <Icon name="chat" className="h-4 w-4" />
                        </a>
                      )}
                      <CarryBeeCell cbReady={cbReady} order={o} />
                      <button onClick={() => setEditId(o.id)} className="dc-act dc-act-sm ml-auto" title="Edit order"><Icon name="edit" className="h-4 w-4" /></button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Order edit popup */}
      <OrderEditModal orderId={editId} cbReady={cbReady} onClose={() => setEditId(null)} />
      {ipOrder?.ipGeo && (
        <IpLocationPopup
          geo={{ ip: ipOrder.ipGeo.ip, city: ipOrder.ipGeo.city, region: ipOrder.ipGeo.region, country: ipOrder.ipGeo.country, lat: ipOrder.ipGeo.lat ?? null, lng: ipOrder.ipGeo.lng ?? null }}
          orderNumber={ipOrder.order_number}
          onClose={() => setIpFor(null)}
        />
      )}

      {/* Sticky bulk-action bar */}
      {someSelected && (
        <div className="fixed bottom-4 inset-x-3 z-40 mx-auto max-w-md rounded-2xl text-white shadow-2xl px-4 py-3 flex items-center justify-between gap-3" style={{ background: "var(--a-text)" }}>
          <span className="text-sm">{selectedCount} · {taka(selectedTotal)}</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setSelected(new Set())} className="rounded-lg bg-white/15 px-3 py-1.5 text-sm">Cancel</button>
            {isTrash ? (
              <>
                <button onClick={doRestore} disabled={busy} className="rounded-lg bg-green-600 px-3 py-1.5 text-sm font-medium">Restore</button>
                {canPurge && <button onClick={() => { setErr(null); setCode(""); setConfirmMode("purge"); }} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium">Delete</button>}
              </>
            ) : (
              <button onClick={() => { setErr(null); setConfirmMode("trash"); }} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium">Trash</button>
            )}
          </div>
        </div>
      )}

      {/* Trash confirm */}
      {confirmMode === "trash" && (
        <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" onClick={() => !busy && setConfirmMode(null)}>
          <div className="dc-card w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-lg mb-1">Move {selectedCount} orders to trash?</h3>
            <p className="text-sm dc-muted mb-4">They move to Trash — you can <b>restore</b> them later or delete permanently.</p>
            {err && <p className="text-sm text-red-600 mb-3">{err}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmMode(null)} disabled={busy} className="dc-btn">Cancel</button>
              <button onClick={doTrash} disabled={busy} className="dc-btn-solid dc-btn disabled:opacity-60">{busy ? "…" : "Yes, move to trash"}</button>
            </div>
          </div>
        </div>
      )}

      {/* Purge confirm */}
      {confirmMode === "purge" && (
        <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" onClick={() => !busy && setConfirmMode(null)}>
          <div className="dc-card w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-lg mb-1">Delete {selectedCount} orders permanently?</h3>
            <p className="text-sm dc-muted mb-3">This cannot be undone. Enter the security code to confirm.</p>
            <label className="block text-xs font-medium mb-1">Security code</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => { if (e.key === "Enter" && !busy) doPurge(); }}
              inputMode="numeric" autoFocus placeholder="Enter code"
              className="dc-input tracking-widest mb-3"
            />
            {err && <p className="text-sm text-red-600 mb-3">{err}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmMode(null)} disabled={busy} className="dc-btn">Cancel</button>
              <button onClick={doPurge} disabled={busy || !code.trim()} className="dc-btn disabled:opacity-60" style={{ background: "#dc2626", borderColor: "#dc2626", color: "#fff" }}>{busy ? "Deleting…" : "Delete permanently"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Normalize a stored BD phone to international digits (8801XXXXXXXXX). */
function bdIntl(phone: string): string {
  let n = (phone || "").replace(/\D/g, "");
  if (n.startsWith("00")) n = n.slice(2);
  if (n.startsWith("0")) n = "88" + n;
  else if (n.startsWith("1")) n = "880" + n;
  else if (!n.startsWith("880")) n = "880" + n;
  return n;
}
function toLocalDisplay(phone: string): string {
  const n = bdIntl(phone);
  if (n.startsWith("880") && n.length === 13) return "0" + n.slice(3);
  return (phone || "").trim();
}
function telLink(phone: string): string { return "tel:+" + bdIntl(phone); }
function waLink(phone: string): string { return "https://wa.me/" + bdIntl(phone); }

function OrderThumb({ items }: { items: OrderRow["items"] }) {
  const first = items?.[0];
  const img = first?.image || null;
  const extra = Math.max(0, (items?.length || 0) - 1);
  return (
    <div className="relative h-9 w-9 shrink-0 rounded-lg overflow-hidden" style={{ background: "var(--a-surface-2)", boxShadow: "inset 0 0 0 1px var(--a-border)" }}>
      {img ? (
        <Image src={img} alt={first?.product_name || ""} fill sizes="40px" className="object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-[10px] text-center px-1" style={{ color: "var(--a-faint)" }}>
          {first?.product_name?.slice(0, 10) || "—"}
        </span>
      )}
      {extra > 0 && <span className="absolute bottom-0 right-0 rounded-tl-md bg-black/65 text-white text-[10px] px-1 leading-4">+{extra}</span>}
    </div>
  );
}

/* ---------- return-risk estimate (lib/order-risk.ts) ---------- */
const RISK_LOOK: Record<string, { label: string; fg: string; bg: string; dot: string }> = {
  safe: { label: "নিরাপদ", fg: "#067647", bg: "#ecfdf3", dot: "#12b76a" },
  normal: { label: "সাধারণ", fg: "#344054", bg: "#f2f4f7", dot: "#98a2b3" },
  caution: { label: "সতর্ক", fg: "#b54708", bg: "#fffaeb", dot: "#f79009" },
  risky: { label: "ঝুঁকি বেশি", fg: "#b42318", bg: "#fef3f2", dot: "#f04438" },
};
function RiskChip({ risk, sms }: { risk: import("@/lib/order-risk").OrderRisk; sms?: { at: string; ok: boolean; amount: number } }) {
  const [open, setOpen] = useState(false);
  const k = RISK_LOOK[risk.tier];
  const pct = Math.round(risk.p * 100);
  return (
    <div className="mt-1">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold text-left"
        style={{ background: k.bg, color: k.fg }}
        title="এই অর্ডার ফেরত আসার আনুমানিক সম্ভাবনা — আমাদের আগের ৩,১৮২টা অর্ডারের হিসাব থেকে">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: k.dot }} />
        <span className="shrink-0">{k.label} · রিটার্নের সম্ভাবনা {pct}%</span>
        <span className="truncate font-medium opacity-90">· {risk.advice}</span>
      </button>
      {open && (
        <div className="mt-1 rounded-lg border px-2.5 py-2 text-[11.5px] leading-relaxed" style={{ borderColor: "var(--a-border)", background: "var(--a-surface)" }}>
          <p className="font-semibold" style={{ color: k.fg }}>{risk.advice}</p>
          {risk.reasons.length > 0 && <p className="mt-0.5"><span className="dc-muted">ঝুঁকি বাড়াচ্ছে: </span>{risk.reasons.join(" · ")}</p>}
          {risk.good.length > 0 && <p className="mt-0.5"><span className="dc-muted">ভালো দিক: </span>{risk.good.join(" · ")}</p>}
          {risk.noCourierCheck && <p className="mt-0.5 dc-muted">কুরিয়ার রেট এখনো চেক হয়নি — চেক হলে হিসাব আরো ঠিক হবে।</p>}
        </div>
      )}
      {sms && (
        <p className="mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: sms.ok ? "#f4ebff" : "#fef3f2", color: sms.ok ? "#6941c6" : "#b42318" }}
          title="রিটার্নের ঝুঁকি বেশি বলে অগ্রিম চেয়ে SMS (Admin → রিটার্ন ঝুঁকি)">
          {sms.ok ? `💳 ৳${sms.amount} অগ্রিম চেয়ে SMS গেছে — টাকা পেলে কনফার্ম করুন` : "অগ্রিমের SMS যায়নি (SMS সেটিং দেখুন)"}
        </p>
      )}
    </div>
  );
}

