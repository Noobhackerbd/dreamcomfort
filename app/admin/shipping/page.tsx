// Admin → Shipping: the orders shipped on a day (scan, by hand or courier pickup), and the
// confirmed orders that haven't been shipped yet — oldest first, with what's holding them.
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminIdentity } from "@/lib/admin-auth";
import { Icon } from "@/components/admin/icons";
import { AutoRefresh } from "@/components/admin/AutoRefresh";
import { DatePick } from "./DatePick";
import { shippedOn, confirmedNotShipped, bdToday, type ShipRow } from "./data";

export const dynamic = "force-dynamic";

const bn = (n: number | string) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
const tk = (n: number) => "৳" + bn(Math.round(n).toLocaleString("en-IN"));
const WD = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
const MON = ["জানু", "ফেব্রু", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dayLabel = (d: string) => { const t = new Date(`${d}T00:00:00Z`); return `${bn(t.getUTCDate())} ${MON[t.getUTCMonth()]}, ${WD[t.getUTCDay()]}`; };
const timeBd = (iso: string) => {
  const t = new Date(Date.parse(iso) + 6 * 3600000);
  const h = t.getUTCHours(), m = t.getUTCMinutes();
  return `${bn(((h + 11) % 12) + 1)}:${bn(String(m).padStart(2, "0"))} ${h < 12 ? "AM" : "PM"}`;
};
function ageText(iso: string) {
  const h = (Date.now() - Date.parse(iso)) / 3600000;
  if (h < 1) return `${bn(Math.max(1, Math.round(h * 60)))} মিনিট`;
  if (h < 48) return `${bn(Math.round(h))} ঘণ্টা`;
  return `${bn(Math.round(h / 24))} দিন`;
}
const ageTone = (iso: string) => {
  const h = (Date.now() - Date.parse(iso)) / 3600000;
  return h >= 24 ? { fg: "#b91c1c", bg: "#fdeaea" } : h >= 12 ? { fg: "#b45309", bg: "#fdf3e1" } : { fg: "var(--a-muted)", bg: "var(--a-surface-2)" };
};

const HOW: Record<string, { label: string; fg: string; bg: string }> = {
  scan: { label: "স্ক্যান", fg: "#1d4ed8", bg: "#e8effd" },
  courier: { label: "কুরিয়ার পিকআপ", fg: "#047857", bg: "#e6f6ef" },
  hand: { label: "হাতে", fg: "#6d28d9", bg: "#f1ebfd" },
};
const STATUS_BN: Record<string, string> = { confirmed: "কনফার্মড", processing: "প্রসেসিং", shipped: "শিপড", delivered: "ডেলিভারড", returned: "রিটার্ন", cancelled: "ক্যান্সেল", pending: "পেন্ডিং" };

/** What still has to happen before a confirmed order leaves. */
function holdUp(o: ShipRow): { key: string; label: string; fg: string; bg: string } {
  if (o.tracking_id && o.courier_status === "cancelled") return { key: "cancelled", label: "কুরিয়ার বাতিল করেছে", fg: "#9f1239", bg: "#ffe4e6" };
  if (!o.tracking_id) return { key: "nocourier", label: "কুরিয়ারে পাঠানো হয়নি", fg: "#b91c1c", bg: "#fdeaea" };
  if (o.courier_status === "in_transit") return { key: "handover", label: "কুরিয়ার নিয়ে গেছে", fg: "#047857", bg: "#e6f6ef" };
  if (!o.label_printed) return { key: "label", label: "লেবেল প্রিন্ট বাকি", fg: "#b45309", bg: "#fdf3e1" };
  return { key: "handover", label: "প্যাক/হ্যান্ডওভার বাকি", fg: "#1d4ed8", bg: "#e8effd" };
}

export default async function ShippingPage({ searchParams }: { searchParams: { d?: string; tab?: string; f?: string } }) {
  const me = await getAdminIdentity();
  if (!me) redirect("/admin/login");
  const owner = me.role === "owner";
  const today = bdToday();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.d || "") && searchParams.d! <= today ? searchParams.d! : today;
  const tab = searchParams.tab === "pending" ? "pending" : "shipped";
  const f = searchParams.f || "all";

  const [shipped, pending] = await Promise.all([shippedOn(d), confirmedNotShipped()]);
  const href = (p: { d?: string; tab?: string; f?: string }) => {
    const sp = new URLSearchParams();
    const nd = p.d ?? d, nt = p.tab ?? tab, nf = p.f ?? (p.tab && p.tab !== tab ? "all" : f);
    if (nd !== today) sp.set("d", nd);
    if (nt !== "shipped") sp.set("tab", nt);
    if (nf !== "all") sp.set("f", nf);
    const q = sp.toString();
    return `/admin/shipping${q ? `?${q}` : ""}`;
  };

  const late = pending.rows.filter((o) => Date.now() - Date.parse(o.at) >= 24 * 3600000).length;

  return (
    <div className="min-w-0">
      <AutoRefresh seconds={120} />
      <h1 className="text-2xl font-bold mb-1">শিপিং</h1>
      <p className="text-sm dc-muted mb-4">কোন দিন কয়টা অর্ডার শিপ হলো, আর কোন কনফার্মড অর্ডার এখনো যায়নি।</p>

      <div className="flex gap-2 mb-4 overflow-x-auto dc-scroll-x">
        <Link href={href({ tab: "shipped" })} className={"inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap " + (tab === "shipped" ? "dc-pill-active" : "dc-pill")}>
          <Icon name="truck" className="h-4 w-4" /> শিপড · {bn(shipped.rows.length)}
        </Link>
        <Link href={href({ tab: "pending" })} className={"inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap " + (tab === "pending" ? "dc-pill-active" : "dc-pill")}>
          <Icon name="clock" className="h-4 w-4" /> কনফার্মড, শিপ হয়নি · {bn(pending.rows.length)}
          {late > 0 && <span className="rounded-full px-1.5 text-[11px] text-white" style={{ background: "#dc2626" }}>{bn(late)} দেরি</span>}
        </Link>
      </div>

      {tab === "shipped" ? <Shipped d={d} today={today} data={shipped} owner={owner} href={href} /> : <Pending rows={pending.rows} f={f} owner={owner} href={href} />}
    </div>
  );
}

function Shipped({ d, today, data, owner, href }: { d: string; today: string; data: Awaited<ReturnType<typeof shippedOn>>; owner: boolean; href: (p: any) => string }) {
  const rows = data.rows;
  const max = Math.max(1, ...data.days.map((x) => x.n));
  const pieces = rows.reduce((n, o) => n + o.pieces, 0);
  const cod = rows.reduce((n, o) => n + o.total, 0);
  const byCourier = new Map<string, number>();
  const byHow = new Map<string, number>();
  const byProduct = new Map<string, number>();
  for (const o of rows) {
    byCourier.set(o.courier || "কুরিয়ার নেই", (byCourier.get(o.courier || "কুরিয়ার নেই") || 0) + 1);
    byHow.set(o.how || "hand", (byHow.get(o.how || "hand") || 0) + 1);
    for (const it of o.items) byProduct.set(it.name, (byProduct.get(it.name) || 0) + it.qty);
  }
  const products = Array.from(byProduct.entries()).sort((a, b) => b[1] - a[1]);

  return (
    <>
      {/* Last 14 days: tap a day */}
      <section className="dc-card p-3 mb-4 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-2 px-1">
          <h2 className="font-semibold text-sm">গত ১৪ দিনে শিপ</h2>
          <div className="flex items-center gap-1.5">
            <Link href={href({ d: shiftDay(d, -1) })} className="dc-act dc-act-sm" aria-label="আগের দিন">‹</Link>
            <DatePick value={d} max={today} base={href({ d: today })} />
            {d < today && <Link href={href({ d: shiftDay(d, 1) })} className="dc-act dc-act-sm" aria-label="পরের দিন">›</Link>}
          </div>
        </div>
        <div className="flex gap-1 overflow-x-auto dc-scroll-x pb-1">
          {data.days.map((x) => {
            const on = x.d === d;
            return (
              <Link key={x.d} href={href({ d: x.d })} className="flex flex-col items-center gap-1 rounded-lg px-1 py-1.5 shrink-0 w-[46px]"
                style={{ background: on ? "var(--a-accent-soft)" : undefined, outline: on ? "1.5px solid var(--a-violet)" : undefined }}
                aria-current={on ? "date" : undefined}>
                <span className="text-[11px] font-bold tabular-nums">{bn(x.n)}</span>
                <span className="h-12 flex items-end"><span className="block w-5 rounded-sm" style={{ height: 4 + Math.round((x.n / max) * 44), background: on ? "var(--a-violet)" : x.n ? "#a5b4fc" : "var(--a-border)" }} /></span>
                <span className="text-[10px] dc-muted leading-tight text-center">{x.d === today ? "আজ" : bn(Number(x.d.slice(8)))}<br />{WD[new Date(`${x.d}T00:00:00Z`).getUTCDay()]}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3 mb-4">
        <div className="dc-card p-4">
          <p className="text-xs dc-muted">{d === today ? "আজ" : dayLabel(d)} শিপ হয়েছে</p>
          <p className="text-3xl font-bold tabular-nums mt-1">{bn(rows.length)} <span className="text-base font-semibold dc-muted">অর্ডার</span></p>
          <p className="text-xs dc-muted mt-1">{bn(pieces)} পিস{owner && rows.length ? ` · COD ${tk(cod)}` : ""}</p>
        </div>
        <div className="dc-card p-4">
          <p className="text-xs dc-muted mb-2">কুরিয়ার / কিভাবে</p>
          <div className="flex flex-wrap gap-1.5">
            {Array.from(byCourier.entries()).map(([c, n]) => <span key={c} className="dc-chip">{c} · {bn(n)}</span>)}
            {Array.from(byHow.entries()).map(([h, n]) => <span key={h} className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: HOW[h].fg, background: HOW[h].bg }}>{HOW[h].label} · {bn(n)}</span>)}
            {!rows.length && <span className="text-xs dc-muted">—</span>}
          </div>
        </div>
        <div className="dc-card p-4 min-w-0">
          <p className="text-xs dc-muted mb-2">কোন পণ্য কত পিস</p>
          {products.length ? (
            <ul className="space-y-1 text-[13px]">
              {products.slice(0, 5).map(([n, q]) => <li key={n} className="flex justify-between gap-2"><span className="truncate">{n}</span><b className="tabular-nums shrink-0">{bn(q)}</b></li>)}
            </ul>
          ) : <span className="text-xs dc-muted">—</span>}
        </div>
      </div>

      {data.error && <p className="mb-3 text-sm" style={{ color: "#b91c1c" }}>ডেটা আনতে সমস্যা: {data.error}</p>}
      {rows.length === 0 ? (
        <div className="dc-card p-8 text-center text-sm dc-muted">{d === today ? "আজ এখনো কোনো অর্ডার শিপ হয়নি।" : "এই দিনে কোনো অর্ডার শিপ হয়নি।"}</div>
      ) : (
        <div className="space-y-2">
          {rows.map((o) => <OrderLine key={o.id} o={o} owner={owner} right={
            <span className="flex flex-col items-end gap-1 shrink-0">
              <span className="text-[12px] font-semibold tabular-nums">{timeBd(o.at)}</span>
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: HOW[o.how || "hand"].fg, background: HOW[o.how || "hand"].bg }}>
                {HOW[o.how || "hand"].label}{o.how === "hand" && o.by ? ` · ${o.by}` : ""}
              </span>
            </span>
          } />)}
        </div>
      )}
    </>
  );
}

function Pending({ rows, f, owner, href }: { rows: ShipRow[]; f: string; owner: boolean; href: (p: any) => string }) {
  const tagged = rows.map((o) => ({ o, h: holdUp(o), late: Date.now() - Date.parse(o.at) >= 24 * 3600000 }));
  const counts = { all: tagged.length, late: tagged.filter((x) => x.late).length, nocourier: 0, label: 0, handover: 0, cancelled: 0 } as Record<string, number>;
  for (const x of tagged) counts[x.h.key] += 1;
  const shown = tagged.filter((x) => f === "all" || (f === "late" ? x.late : x.h.key === f));
  const FILTERS: [string, string][] = [["all", "সব"], ["late", "২৪ ঘণ্টার বেশি"], ["nocourier", "কুরিয়ারে যায়নি"], ["label", "লেবেল বাকি"], ["handover", "হ্যান্ডওভার বাকি"], ["cancelled", "কুরিয়ার বাতিল"]];

  return (
    <>
      <div className="flex gap-1.5 mb-3 overflow-x-auto dc-scroll-x">
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={href({ f: k })} className={"rounded-full border px-3 py-1.5 text-[13px] font-medium whitespace-nowrap " + (f === k ? "dc-pill-active" : "dc-pill")}>
            {l} · {bn(counts[k] || 0)}
          </Link>
        ))}
      </div>
      <p className="text-xs dc-muted mb-3">
        পুরনোটা আগে। সময় গোনা হয় কনফার্ম করার সময় থেকে। Dispatch-এ স্ক্যান করলে বা কুরিয়ার পিকআপ করলে এখান থেকে চলে যায়। &ldquo;কুরিয়ার বাতিল&rdquo; হলে অর্ডার খুলে আবার পাঠান, নয়তো ক্যান্সেল করুন।{" "}
        <Link href="/admin/dispatch" className="underline" style={{ color: "var(--a-brand)" }}>Dispatch খুলুন</Link>
      </p>
      {shown.length === 0 ? (
        <div className="dc-card p-8 text-center text-sm dc-muted">{rows.length ? "এই ফিল্টারে কিছু নেই।" : "সব কনফার্মড অর্ডার শিপ হয়ে গেছে ✓"}</div>
      ) : (
        <div className="space-y-2">
          {shown.map(({ o, h }) => {
            const tone = ageTone(o.at);
            return <OrderLine key={o.id} o={o} owner={owner} right={
              <span className="flex flex-col items-end gap-1 shrink-0">
                <span className="rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums" style={{ color: tone.fg, background: tone.bg }} title="কনফার্ম হওয়ার পর">{ageText(o.at)}</span>
                <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: h.fg, background: h.bg }}>{h.label}</span>
              </span>
            } />;
          })}
        </div>
      )}
    </>
  );
}

function OrderLine({ o, owner, right }: { o: ShipRow; owner: boolean; right: React.ReactNode }) {
  const items = o.items.map((it) => `${it.name}${it.qty > 1 ? " ×" + bn(it.qty) : ""}`).join(", ");
  return (
    <div className="dc-card px-3.5 py-3 flex items-start gap-3 min-w-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Link href={`/admin/orders/${o.id}`} className="font-bold text-[14px] hover:underline">{o.order_number}</Link>
          <span className="text-[13px] truncate max-w-[14rem]">{o.customer_name}</span>
          <span className="dc-chip">{STATUS_BN[o.status] || o.status}</span>
        </div>
        <p className="text-[12.5px] dc-muted mt-0.5 truncate">{items || "—"}{owner ? ` · ${tk(o.total)}` : ""}</p>
        <p className="text-[11.5px] mt-1 flex flex-wrap gap-x-2 gap-y-0.5 dc-muted">
          {o.tracking_id
            ? <span className="font-mono">{o.courier ? `${o.courier} · ` : ""}{o.tracking_id}</span>
            : <span>কুরিয়ার আইডি নেই</span>}
          {o.courier_last_raw && <span>কুরিয়ার: <b className="font-semibold" style={{ color: "var(--a-text)" }}>{o.courier_last_raw}</b></span>}
        </p>
      </div>
      {right}
    </div>
  );
}
