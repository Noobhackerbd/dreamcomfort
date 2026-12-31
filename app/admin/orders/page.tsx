import { ipRiskFor } from "@/lib/ip-risk";
import Link from "next/link";
import { orderSearchFilter } from "@/lib/phone";
import { getServerSupabase } from "@/lib/supabase/server";
import { toLocalBdPhone } from "@/lib/carrybee";
import { courierInfo } from "@/lib/couriers";
import { bdcourierConfigured, getCachedRatios } from "@/lib/bdcourier";
import { orderRisk } from "@/lib/order-risk";
import { getRiskModel } from "@/lib/settings";
import { MISSED_PICKUP_HOURS } from "@/lib/courier-status";
import { aiConfigured } from "@/lib/ai";
import { OrdersList, type OrderRow } from "./OrdersList";
import { ManualOrderModal, type PickProduct } from "./ManualOrderModal";
import { OrderSearch } from "./OrderSearch";
import { DateFilter } from "./DateFilter";
import { getAdminIdentity } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "booked", label: "Booked" },
  { value: "pending", label: "Pending" },
  { value: "call_attempt", label: "Call attempt" },
  { value: "confirmed", label: "Confirmed" },
  { value: "processing", label: "Processing" },
  { value: "shipped", label: "Shipped" },
  { value: "courier_transit", label: "In transit" },
  { value: "missed_entry", label: "Missed Entry" },
  { value: "courier_hold", label: "On Hold" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "returned", label: "Returned" },
  { value: "trash", label: "Trash" },
];

/** Convert BD-local date strings (YYYY-MM-DD) to the UTC instants bounding that day range. */
function dateRangeUtc(from?: string, to?: string): { fromUtc?: string; toUtc?: string } {
  const out: { fromUtc?: string; toUtc?: string } = {};
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    const d = new Date(`${from}T00:00:00.000+06:00`);
    if (!isNaN(d.getTime())) out.fromUtc = d.toISOString();
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    const d = new Date(`${to}T23:59:59.999+06:00`);
    if (!isNaN(d.getTime())) out.toUtc = d.toISOString();
  }
  return out;
}

export default async function AdminOrders({
  searchParams,
}: {
  searchParams: { status?: string; q?: string; page?: string; from?: string; to?: string };
}) {
  const supabase = getServerSupabase();
  const isOwner = (await getAdminIdentity())?.role === "owner";
  const page = Math.max(1, Number(searchParams.page) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const statusFilter = searchParams.status;
  const isTrash = statusFilter === "trash";
  const isCallAttempt = statusFilter === "call_attempt";

  // Does the orders table have the call-attempts column yet? (Resilient — the pending
  // split + "call attempt" filter only apply when the migration has been run.)
  // Optional columns (one quick probe each, all at once).
  const [caProbe, srcProbe, csProbe, acProbe, crProbe, cnProbe] = await Promise.all(
    ["call_attempts", "source", "courier_status", "address_check", "cancel_reason", "courier_note"].map((c) => supabase.from("orders").select(c).limit(1))
  );
  const hasCallAttempts = !(caProbe.error && ((caProbe.error as any).code === "42703" || /call_attempts/i.test(caProbe.error.message || "")));
  const hasSource = !(srcProbe.error && ((srcProbe.error as any).code === "42703" || /source/i.test(srcProbe.error.message || "")));
  const hasCourierStatus = !(csProbe.error && ((csProbe.error as any).code === "42703" || /courier_status/i.test(csProbe.error.message || "")));
  const hasAddressCheck = !acProbe.error;
  const hasCancelReason = !crProbe.error;
  const hasCourierNote = !cnProbe.error;

  const SELECT_COLS =
    "id, order_number, customer_name, customer_phone, address_line, area, city, district, courier, tracking_id, total, status, notes, created_at, is_booked, booked_date, client_ip, fbp, is_manual, client_user_agent" +
    (hasCallAttempts ? ", call_attempts" : "") +
    (hasSource ? ", source" : "") +
    (hasCourierStatus ? ", courier_status, courier_pickup_at, courier_last_raw" : "") +
    (hasAddressCheck ? ", address_check" : "") +
    (hasCancelReason ? ", cancel_reason" : "") +
    (hasCourierNote ? ", courier_note" : "") +
    ", order_items(product_id, product_name, quantity, products(images))";

  const CALL_LIMIT = 3;
  const TODAY_BD = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const MISSED_CUTOFF = new Date(Date.now() - MISSED_PICKUP_HOURS * 3600000).toISOString();

  function build(withDeleted: boolean) {
    let q = supabase.from("orders").select(SELECT_COLS, { count: "exact" });
    // Booked orders that fall due today join the Pending (call) list — show them first.
    if (statusFilter === "pending" || isCallAttempt) q = q.order("is_booked", { ascending: false });
    q = q.order("created_at", { ascending: false }).range(from, to);
    if (isTrash) {
      if (withDeleted) q = q.not("deleted_at", "is", null);
    } else {
      // Exclude trashed orders from every normal view.
      if (withDeleted) q = q.is("deleted_at", null);
      if (statusFilter === "booked") q = q.eq("is_booked", true).eq("status", "pending").or(`booked_date.is.null,booked_date.gt.${TODAY_BD}`);
      else if (isCallAttempt) {
        // Orders that hit the attempt limit — pending, still unreached.
        q = q.eq("status", "pending").or(`is_booked.eq.false,booked_date.lte.${TODAY_BD}`);
        q = hasCallAttempts ? q.gte("call_attempts", CALL_LIMIT) : q.eq("id", "00000000-0000-0000-0000-000000000000");
      } else if (statusFilter === "pending") {
        // Pending list hides orders that already reached the attempt limit. Booked orders
        // whose booked date is today (or earlier) come back here to be called.
        q = q.eq("status", "pending").or(`is_booked.eq.false,booked_date.lte.${TODAY_BD}`);
        if (hasCallAttempts) q = q.lt("call_attempts", CALL_LIMIT);
      } else if (statusFilter === "missed_entry") {
        // Parcel stuck at "pickup requested" for 20h+ — the courier never collected it.
        q = hasCourierStatus
          ? q.eq("courier_status", "pickup_requested").lte("courier_pickup_at", MISSED_CUTOFF)
          : q.eq("id", "00000000-0000-0000-0000-000000000000");
      } else if (statusFilter === "courier_hold") {
        // The courier put the parcel on hold — waiting for us / the customer.
        q = hasCourierStatus
          ? q.eq("courier_status", "hold").not("status", "in", "(delivered,returned,cancelled)")
          : q.eq("id", "00000000-0000-0000-0000-000000000000");
      } else if (statusFilter === "courier_transit") {
        // Picked up and moving, not yet delivered/returned.
        q = hasCourierStatus
          ? q.eq("courier_status", "in_transit")
          : q.eq("id", "00000000-0000-0000-0000-000000000000");
      } else if (statusFilter) q = q.eq("status", statusFilter);
    }
    if (searchParams.q) {
      // Phone in any form (Bangla digits, +880, 01…), order number or name — lib/phone.ts.
      const f = orderSearchFilter(searchParams.q);
      if (f) q = q.or(f);
    }
    // Date range filter (Bangladesh day boundaries).
    const { fromUtc, toUtc } = dateRangeUtc(searchParams.from, searchParams.to);
    if (fromUtc) q = q.gte("created_at", fromUtc);
    if (toUtc) q = q.lte("created_at", toUtc);
    return q;
  }

  let { data: orders, count, error } = await build(true);
  let trashUnavailable = false;
  if (error && ((error as any).code === "42703" || /deleted_at/i.test(error.message || ""))) {
    // The `deleted_at` column hasn't been added yet — run the migration.
    if (isTrash) { orders = []; count = 0; trashUnavailable = true; }
    else { ({ data: orders, count } = await build(false)); }
  }
  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const active = searchParams.status ?? "";

  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (searchParams.status) sp.set("status", searchParams.status);
    if (searchParams.q) sp.set("q", searchParams.q);
    if (searchParams.from) sp.set("from", searchParams.from);
    if (searchParams.to) sp.set("to", searchParams.to);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `/admin/orders${qs ? `?${qs}` : ""}`;
  };
  const filterHref = (value: string) => {
    const sp = new URLSearchParams();
    if (value) sp.set("status", value);
    if (searchParams.from) sp.set("from", searchParams.from);
    if (searchParams.to) sp.set("to", searchParams.to);
    const qs = sp.toString();
    return `/admin/orders${qs ? `?${qs}` : ""}`;
  };
  const [cbReady, bdcReady, aiReady, productsRes] = await Promise.all([
    courierInfo().then((i) => i.ready[i.active]),
    bdcourierConfigured(),
    aiConfigured(),
    supabase
      .from("products")
      .select("id, name_bn, name_en, price, images")
      .eq("is_active", true)
      .order("created_at", { ascending: false }),
  ]);

  const pickProducts: PickProduct[] = (productsRes.data ?? []).map((p: any) => ({
    id: p.id,
    name: p.name_bn || p.name_en,
    price: Number(p.price),
    image: p.images?.[0] ?? null,
  }));

  const rows: OrderRow[] = (orders ?? []).map((o: any) => ({
    id: o.id,
    order_number: o.order_number,
    customer_name: o.customer_name ?? "",
    customer_phone: o.customer_phone ?? "",
    address_line: o.address_line ?? "",
    area: o.area ?? "",
    city: o.city ?? "",
    district: o.district ?? "",
    courier: o.courier ?? "",
    tracking_id: o.tracking_id ?? "",
    total: Number(o.total ?? 0),
    status: o.status,
    notes: o.notes ?? "",
    courier_note: o.courier_note ?? "",
    call_attempts: Number(o.call_attempts ?? 0),
    created_at: o.created_at,
    is_booked: !!o.is_booked,
    booked_date: o.booked_date ?? null,
    source: o.source ?? null,
    is_manual: !!o.is_manual,
    user_agent: o.client_user_agent ?? null,
    first_product_id: o.order_items?.[0]?.product_id ?? null,
    courier_status: o.courier_status ?? null,
    courier_pickup_at: o.courier_pickup_at ?? null,
    courier_last_raw: o.courier_last_raw ?? null,
    address_check: hasAddressCheck ? (o.address_check ?? null) : undefined,
    cancel_reason: o.cancel_reason ?? null,
    items: (o.order_items ?? []).map((it: any) => ({
      product_name: it.product_name,
      quantity: Number(it.quantity || 0),
      image: it.products?.images?.[0] ?? null,
    })),
  }));

  // Attach each order's SAVED courier success rate (fetched server-side at order
  // creation + by the cron backfill) so the list shows saved data, not a live call.
  if (bdcReady && rows.length) {
    const ratioMap = await getCachedRatios(rows.map((r) => r.customer_phone));
    for (const r of rows) {
      const c = ratioMap.get(toLocalBdPhone(r.customer_phone || ""));
      r.courierRatio = c?.data ?? null;
      r.courierCheckedAt = c?.checkedAt ?? null;
    }
  }

  // Repeat-customer sequence — how many times this phone has ordered, and which
  // number THIS order is (1 = new customer, 2 = second order, …). Read-only, admin
  // display only. Matches by the 10-digit subscriber number so 01…/88…/+88… all
  // group together. This does NOT touch the Meta Pixel / CAPI in any way.
  if (rows.length) {
    const coreOf = (p: string) => {
      let d = (p || "").replace(/\D/g, "");
      if (d.startsWith("88")) d = d.slice(2);
      if (d.startsWith("0")) d = d.slice(1);
      return d; // e.g. 1712345678
    };
    const cores = Array.from(new Set(rows.map((r) => coreOf(r.customer_phone)).filter((c) => c.length >= 9)));
    if (cores.length) {
      const orFilter = cores.map((c) => `customer_phone.ilike.%${c}%`).join(",");
      const { data: hist } = await supabase
        .from("orders")
        .select("id, order_number, status, customer_phone, created_at")
        .or(orFilter)
        .limit(3000);
      if (hist && hist.length) {
        const byCore = new Map<string, number[]>();
        const histByCore = new Map<string, any[]>();
        for (const h of hist as any[]) {
          const key = coreOf(h.customer_phone || "");
          if (key.length < 9) continue;
          const arr = byCore.get(key) ?? [];
          arr.push(new Date(h.created_at).getTime());
          byCore.set(key, arr);
          const hl = histByCore.get(key) ?? [];
          hl.push(h);
          histByCore.set(key, hl);
        }
        // Same customer's other (not cancelled) orders within ±3 days → "duplicate" badge.
        // Confirming one of them cancels the rest (lib/order-duplicates.ts).
        const WIN = 3 * 864e5;
        for (const r of rows) {
          const t = new Date(r.created_at).getTime();
          const others = (histByCore.get(coreOf(r.customer_phone)) ?? []).filter(
            (h) => h.id !== r.id && h.status !== "cancelled" && Math.abs(new Date(h.created_at).getTime() - t) <= WIN,
          );
          if (others.length) r.dupOrders = others.map((h) => `${h.order_number} (${h.status})`);
        }
        for (const r of rows) {
          const arr = byCore.get(coreOf(r.customer_phone));
          if (arr && arr.length) {
            const t = new Date(r.created_at).getTime();
            r.customerSeq = arr.filter((x) => x <= t).length; // ordinal of THIS order
            r.customerTotal = arr.length;                     // all-time total
          }
        }
      }
    }
  }

  // Return-risk estimate for orders still to be shipped (lib/order-risk.ts; the model is
  // re-fitted monthly) — and whether the advance-payment SMS already went out.
  const toShip = rows.filter((r) => ["pending", "confirmed", "processing"].includes(r.status));
  if (toShip.length) {
    const [model, smsRes] = await Promise.all([
      getRiskModel(),
      supabase.from("order_activity").select("order_id, detail, created_at").in("order_id", toShip.map((r) => r.id)).eq("action", "sms").eq("detail->>kind", "risk"),
    ]);
    const sms = new Map(((smsRes.data ?? []) as any[]).map((a) => [a.order_id, a]));
    for (const r of toShip) {
      r.risk = orderRisk({
        courierRatio: bdcReady ? r.courierRatio ?? null : null,
        addressLevel: (r.address_check as any)?.level ?? null,
        addressText: [r.address_line, r.area, r.city, r.district].filter(Boolean).join(", "),
        dupCount: r.dupOrders?.length ?? 0,
        callAttempts: r.call_attempts,
        source: r.source,
        isManual: r.is_manual,
        createdAt: r.created_at,
        productId: r.first_product_id ?? null,
        productName: r.items?.[0]?.product_name ?? null,
        userAgent: r.user_agent ?? null,
      }, model);
      const a = sms.get(r.id);
      if (a) r.riskSms = { at: a.created_at, ok: a.detail?.status === "sent", amount: Number(a.detail?.amount) || 0 };
    }
  }

  // Same device / same IP as other orders (lib/ip-risk.ts) and where each website order was
  // placed from (Admin → Visitor map) — both at once, so the page waits for one round trip.
  if (rows.length) {
    const [risk, geoRes] = await Promise.all([
      isTrash ? Promise.resolve(new Map()) : ipRiskFor((orders ?? []) as any[]),
      supabase.from("order_geo").select("order_id, ip, city, region, country, lat, lng").in("order_id", rows.map((r) => r.id)),
    ]);
    const geoById = new Map(((geoRes.data ?? []) as any[]).map((g) => [g.order_id, g]));
    for (const r of rows) {
      const k = risk.get(r.id);
      if (k) r.ipRisk = k;
      const g = geoById.get(r.id);
      if (g) r.ipGeo = { ip: g.ip ?? null, city: g.city ?? null, region: g.region ?? null, country: g.country ?? null, lat: g.lat != null ? Number(g.lat) : null, lng: g.lng != null ? Number(g.lng) : null };
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-5">
        <h1 className="text-2xl font-bold">Orders</h1>
        <ManualOrderModal products={pickProducts} aiReady={aiReady} />
      </div>

      <OrderSearch initialQuery={searchParams.q ?? ""} status={searchParams.status} from={searchParams.from} to={searchParams.to} />

      {/* Filters: date (fixed) + status (single scrollable row, mobile friendly) */}
      <div className="flex items-center gap-2 mb-4">
        <DateFilter from={searchParams.from} to={searchParams.to} status={searchParams.status} q={searchParams.q} />
        <span className="h-5 w-px shrink-0" style={{ background: "var(--a-border)" }} />
        <div className="dc-scroll-x flex items-center gap-1.5 overflow-x-auto pb-1 flex-1 min-w-0">
          {STATUS_FILTERS.map((f) => (
            <Link
              key={f.value}
              href={filterHref(f.value)}
              className={
                "shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition " +
                (active === f.value ? "dc-pill-active" : "dc-pill")
              }
            >
              {f.label}
            </Link>
          ))}
        </div>
      </div>

      <p className="text-xs dc-muted mb-3">
        {isTrash ? "In trash" : "Total"} {total} orders · Page {page}/{totalPages}
      </p>

      {trashUnavailable && (
        <p className="mb-3 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: "var(--a-warn-soft)", background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>
          To enable Trash, run the migration adding the <code className="px-1 rounded bg-white/60">deleted_at</code> column.
        </p>
      )}

      {!hasCallAttempts && (isCallAttempt || active === "pending") && (
        <p className="mb-3 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: "var(--a-warn-soft)", background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>
          To enable call attempts, add the <code className="px-1 rounded bg-white/60">call_attempts</code> column — Supabase SQL:
          <code className="block mt-1 bg-white/70 px-2 py-1 rounded text-xs">ALTER TABLE orders ADD COLUMN IF NOT EXISTS call_attempts int NOT NULL DEFAULT 0;</code>
        </p>
      )}

      <OrdersList orders={rows} cbReady={cbReady} bdcReady={bdcReady} isTrash={isTrash} canPurge={isOwner} aiAddress={hasAddressCheck && aiReady} />

      {totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-1.5 flex-wrap">
          <PageLink href={pageHref(page - 1)} disabled={page <= 1} label="‹ Prev" />
          {pageNumbers(page, totalPages).map((p, i) =>
            p === "…" ? (
              <span key={`e${i}`} className="px-2 dc-muted">…</span>
            ) : (
              <Link
                key={p}
                href={pageHref(p as number)}
                className={
                  "min-w-[38px] text-center rounded-lg border px-3 py-1.5 text-sm " +
                  (p === page ? "dc-pill-active" : "dc-pill")
                }
              >
                {p}
              </Link>
            )
          )}
          <PageLink href={pageHref(page + 1)} disabled={page >= totalPages} label="Next ›" />
        </div>
      )}
    </div>
  );
}

function PageLink({ href, disabled, label }: { href: string; disabled: boolean; label: string }) {
  if (disabled) {
    return <span className="rounded-lg border px-3 py-1.5 text-sm text-gray-300">{label}</span>;
  }
  return <Link href={href} className="rounded-lg border px-3 py-1.5 text-sm hover:border-brand">{label}</Link>;
}

/** Compact page list with ellipses: 1 … 4 5 [6] 7 8 … 20 */
function pageNumbers(current: number, total: number): (number | "…")[] {
  const out: (number | "…")[] = [];
  const push = (n: number) => out.push(n);
  const range = (a: number, b: number) => { for (let i = a; i <= b; i++) push(i); };
  if (total <= 7) { range(1, total); return out; }
  push(1);
  if (current > 4) out.push("…");
  range(Math.max(2, current - 1), Math.min(total - 1, current + 1));
  if (current < total - 3) out.push("…");
  push(total);
  return out;
}
