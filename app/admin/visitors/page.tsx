// app/admin/visitors/page.tsx — Visitor map: who is on the website and where they are,
// and where the website orders came from (IP + approximate city). Owner only (managers are
// sent to "আজকের কাজ" by middleware — lib/staff-access.ts).
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminIdentity } from "@/lib/admin-auth";
import { Icon } from "@/components/admin/icons";
import { AutoRefresh } from "@/components/admin/AutoRefresh";
import { taka } from "@/lib/format";
import VisitorMap from "./VisitorMap";
import { visitorMapData, LIVE_MS, type Range, type Visit } from "./data";

export const dynamic = "force-dynamic";

const RANGES: { key: Range; label: string }[] = [
  { key: "live", label: "এখন লাইভ" },
  { key: "today", label: "আজ" },
  { key: "7d", label: "৭ দিন" },
  { key: "30d", label: "৩০ দিন" },
];
const STATUS: Record<string, [string, string, string]> = {
  pending: ["Pending", "#b54708", "#fffaeb"], confirmed: ["Confirmed", "#1d4ed8", "#eef4ff"], processing: ["Processing", "#1d4ed8", "#eef4ff"],
  shipped: ["Shipped", "#0e7490", "#ecfeff"], delivered: ["Delivered", "#067647", "#ecfdf3"], cancelled: ["Cancelled", "#b42318", "#fef3f2"],
  returned: ["Returned", "#c4320a", "#fff6ed"],
};

const bn = (n: number) => n.toLocaleString("bn-BD");
const timeBd = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" });
const dayTimeBd = (iso: string) => new Date(iso).toLocaleString("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" });
function ago(iso: string | null) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? "এইমাত্র" : m < 60 ? `${bn(m)} মি. আগে` : m < 1440 ? `${bn(Math.round(m / 60))} ঘ. আগে` : dayTimeBd(iso);
}
function stay(v: Visit) {
  const ms = Math.max(0, Date.parse(v.last_seen || v.created_at) - Date.parse(v.created_at));
  const m = Math.round(ms / 60000);
  return m < 1 ? "<১ মি." : m < 60 ? `${bn(m)} মি.` : `${bn(Math.floor(m / 60))} ঘ. ${bn(m % 60)} মি.`;
}
const place = (x: { city: string | null; region: string | null; country: string | null }) =>
  [x.city, x.region && x.region !== x.city ? x.region : null, x.country].filter(Boolean).join(", ") || "অজানা";

export default async function VisitorsPage({ searchParams }: { searchParams: { r?: string; show?: string } }) {
  const me = await getAdminIdentity();
  if (!me) redirect("/admin/login");
  if (me.role !== "owner") redirect("/admin/today");

  const r = (["live", "today", "7d", "30d"].includes(searchParams.r ?? "") ? searchParams.r : searchParams.r === "orders" ? "today" : "live") as Range;
  const mode: "visitors" | "orders" = searchParams.show === "orders" || searchParams.r === "orders" ? "orders" : "visitors";
  const d = await visitorMapData(r);
  const href = (p: { r?: Range; show?: string }) => {
    const sp = new URLSearchParams();
    const nr = p.r ?? r, ns = p.show ?? mode;
    if (nr !== "live") sp.set("r", nr);
    if (ns !== "visitors") sp.set("show", ns);
    const q = sp.toString();
    return `/admin/visitors${q ? `?${q}` : ""}`;
  };

  const liveSince = Date.now() - LIVE_MS;
  const list = r === "live" ? d.visits : d.visits.slice(0, 120);
  const fromAds = d.visits.filter((v) => /ad$/i.test(v.source || "")).length;
  const topPlace = d.places.find((p) => p.visitors);
  const cities = d.places.filter((p) => p.visitors || p.orders);

  return (
    <div className="min-w-0">
      <AutoRefresh seconds={r === "live" ? 20 : 120} />
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold mb-1">Visitor Map</h1>
          <p className="text-sm dc-muted">ওয়েবসাইটে কে কোথা থেকে আসছে, আর কোন এলাকা থেকে অর্ডার হচ্ছে। IP দিয়ে শুধু আনুমানিক শহর পাওয়া যায় — মোবাইল ডাটায় অনেক সময় ঢাকা দেখায়।</p>
        </div>
      </div>

      {!d.ready && (
        <div className="dc-card p-4 mb-4 text-sm" style={{ background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>
          ম্যাপ চালু করতে Supabase → SQL Editor-এ <code className="px-1 rounded bg-white/60">supabase-migration-visitor-map.sql</code> একবার রান করুন। তারপর থেকে আসা ভিজিটর আর অর্ডার এখানে দেখাবে।
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex gap-1.5 overflow-x-auto dc-scroll-x">
          {RANGES.map((x) => (
            <Link key={x.key} href={href({ r: x.key })} className={"inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold whitespace-nowrap " + (r === x.key ? "dc-pill-active" : "dc-pill")}>
              {x.key === "live" && <span className="h-2 w-2 rounded-full" style={{ background: "#12b76a" }} />}{x.label}
            </Link>
          ))}
        </div>
        <span className="h-5 w-px" style={{ background: "var(--a-border)" }} />
        <div className="flex gap-1.5">
          <Link href={href({ show: "visitors" })} className={"rounded-full border px-3.5 py-1.5 text-[13px] font-semibold " + (mode === "visitors" ? "dc-pill-active" : "dc-pill")}>ভিজিটর</Link>
          <Link href={href({ show: "orders" })} className={"rounded-full border px-3.5 py-1.5 text-[13px] font-semibold " + (mode === "orders" ? "dc-pill-active" : "dc-pill")}>অর্ডার</Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi icon="eye" label="এখন সাইটে" value={bn(d.live)} tone="#067647" live />
        <Kpi icon="customers" label={r === "live" ? "শেষ ৩ মিনিটে" : "ভিজিটর"} value={bn(d.visits.length)} sub={d.visits.length ? `${bn(fromAds)} জন অ্যাড থেকে` : undefined} />
        <Kpi icon="map" label="শীর্ষ এলাকা" value={topPlace?.name ?? "—"} sub={topPlace ? `${bn(topPlace.visitors)} ভিজিটর` : undefined} />
        <Kpi icon="orders" label={r === "live" ? "আজকের অর্ডার (লোকেশনসহ)" : "অর্ডার (লোকেশনসহ)"} value={bn(d.orders.length)} />
      </div>

      <section className="dc-card p-2 mb-4 min-w-0">
        <VisitorMap places={d.places} mode={mode} />
        <div className="flex flex-wrap items-center gap-4 px-2 pt-2 text-[12px] dc-muted">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: "rgba(37,99,235,.3)", border: "1.5px solid #2563eb" }} />ভিজিটর (বড় বৃত্ত = বেশি)</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: "rgba(37,99,235,.3)", border: "3px solid #1d4ed8" }} />এখন লাইভ আছে</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: "#12b76a" }} />অর্ডার হয়েছে</span>
          <span className="ml-auto">{d.visits.length ? `${bn(d.located)}/${bn(d.visits.length)} ভিজিটরের লোকেশন পাওয়া গেছে` : ""}</span>
        </div>
      </section>

      <div className="grid lg:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start">
        <section className="dc-card overflow-hidden min-w-0">
          <h2 className="font-semibold text-sm px-4 pt-3 pb-2">এলাকা অনুযায়ী</h2>
          {cities.length === 0 ? (
            <p className="px-4 pb-4 text-sm dc-muted">এখনো কিছু নেই।</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead><tr className="dc-muted text-[11.5px]"><th className="text-left font-medium px-4 py-1.5">এলাকা</th><th className="text-right font-medium px-2">ভিজিটর</th><th className="text-right font-medium px-4">অর্ডার</th></tr></thead>
              <tbody>
                {cities.slice(0, 25).map((p) => (
                  <tr key={p.key} className="border-t" style={{ borderColor: "var(--a-border)" }}>
                    <td className="px-4 py-2"><span className="font-semibold">{p.name}</span>{p.live > 0 && <span className="ml-1.5 text-[11px] font-bold" style={{ color: "#067647" }}>● {bn(p.live)}</span>}{p.sub && <span className="block text-[11.5px] dc-muted">{p.sub}</span>}</td>
                    <td className="px-2 text-right tabular-nums">{bn(p.visitors)}</td>
                    <td className="px-4 text-right tabular-nums">{p.orders ? <b style={{ color: "#067647" }}>{bn(p.orders)}</b> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {mode === "visitors" ? (
          <section className="dc-card overflow-hidden min-w-0">
            <h2 className="font-semibold text-sm px-4 pt-3 pb-2">{r === "live" ? "এখন যারা সাইটে আছে" : "সর্বশেষ ভিজিটর"}</h2>
            {list.length === 0 ? (
              <p className="px-4 pb-4 text-sm dc-muted">{r === "live" ? "এই মুহূর্তে কেউ নেই।" : "এই সময়ে কোনো ভিজিটর নেই।"}</p>
            ) : (
              <ul>
                {list.map((v) => {
                  const isLive = !!v.last_seen && Date.parse(v.last_seen) >= liveSince;
                  return (
                    <li key={v.id} className="border-t px-4 py-2.5 flex items-start gap-3" style={{ borderColor: "var(--a-border)" }}>
                      <span className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: isLive ? "#12b76a" : "var(--a-border)" }} title={isLive ? "লাইভ" : "চলে গেছে"} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13.5px] font-semibold truncate">{place(v)}</p>
                        <p className="text-[12px] dc-muted truncate">
                          <span className="font-mono">{v.ip ?? "IP নেই"}</span>{v.device ? ` · ${v.device}` : ""}{v.source ? ` · ${v.source}` : ""}
                        </p>
                        <p className="text-[12px] truncate" style={{ color: "var(--a-muted, #475467)" }}>
                          {v.path || "/"}{v.last_path && v.last_path !== v.path ? ` → ${v.last_path}` : ""} · {bn(v.pages)} পেজ · {stay(v)}
                        </p>
                      </div>
                      <span className="text-[11.5px] dc-muted whitespace-nowrap">{isLive ? "লাইভ" : r === "today" || r === "live" ? timeBd(v.created_at) : dayTimeBd(v.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : (
          <section className="dc-card overflow-hidden min-w-0">
            <h2 className="font-semibold text-sm px-4 pt-3 pb-2">অর্ডার কোথা থেকে এসেছে</h2>
            {!d.ordersReady || d.orders.length === 0 ? (
              <p className="px-4 pb-4 text-sm dc-muted">{d.ordersReady ? "এই সময়ে লোকেশনসহ কোনো অর্ডার নেই। (মাইগ্রেশনের পরের ওয়েবসাইট অর্ডার থেকে দেখাবে।)" : "মাইগ্রেশন রান করলে দেখাবে।"}</p>
            ) : (
              <ul>
                {d.orders.slice(0, 150).map((o) => {
                  const st = STATUS[o.status ?? ""];
                  return (
                    <li key={o.order_id} className="border-t px-4 py-2.5 flex items-start gap-3" style={{ borderColor: "var(--a-border)" }}>
                      <Icon name="map" className="h-4 w-4 mt-0.5 shrink-0" style={{ color: "#067647" }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13.5px] font-semibold truncate">
                          <Link href={`/admin/orders?q=${encodeURIComponent(o.order_number ?? "")}`} className="hover:underline">{o.order_number}</Link>
                          {o.customer_name ? ` · ${o.customer_name}` : ""}
                          {st && <span className="ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-bold align-middle" style={{ color: st[1], background: st[2] }}>{st[0]}</span>}
                        </p>
                        <p className="text-[12px] truncate"><span className="dc-muted">IP থেকে:</span> <b>{place(o)}</b> · <span className="font-mono dc-muted">{o.ip ?? ""}</span></p>
                        {o.address && <p className="text-[12px] dc-muted truncate">লেখা ঠিকানা: {o.address}</p>}
                      </div>
                      <span className="text-right whitespace-nowrap">
                        {o.total != null && <span className="block text-[13px] font-bold">{taka(o.total)}</span>}
                        <span className="text-[11.5px] dc-muted">{ago(o.created_at)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
      <p className="text-[11.5px] dc-muted mt-3">লোকেশন আসে ভিজিটরের IP থেকে (Vercel)। এটা শহর পর্যন্ত আনুমানিক, বাসার ঠিকানা না। ভিজিটরের ডাটা ৯০ দিন রাখা হয়।</p>
    </div>
  );
}

function Kpi({ icon, label, value, sub, tone, live }: { icon: string; label: string; value: string; sub?: string; tone?: string; live?: boolean }) {
  return (
    <div className="dc-card px-4 py-3 min-w-0">
      <p className="text-[12.5px] dc-muted flex items-center gap-1.5"><Icon name={icon} className="h-4 w-4" />{label}{live && <span className="h-2 w-2 rounded-full animate-pulse" style={{ background: "#12b76a" }} />}</p>
      <p className="text-2xl font-bold tabular-nums truncate mt-0.5" style={tone ? { color: tone } : undefined}>{value}</p>
      {sub && <p className="text-[12px] dc-muted truncate">{sub}</p>}
    </div>
  );
}
