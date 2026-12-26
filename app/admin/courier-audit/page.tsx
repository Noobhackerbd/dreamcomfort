// app/admin/courier-audit/page.tsx — কুরিয়ার হিসাব: is the courier paying everything it owes?
// Daily delivered amount vs what came in after charges, delivered orders still unpaid,
// suspicious invoice lines, and returned parcels not handed back. Owner only.
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminIdentity } from "@/lib/admin-auth";
import { Icon } from "@/components/admin/icons";
import { auditData, firstInvoiceDate, bdDayMs, todayStartMs, type CourierKey, type DayRow } from "./data";
import { UploadBox, RemoveFileButton } from "./UploadBox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bn = (v: number | string) => String(v).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
const tk = (v: number) => (v < 0 ? "−" : "") + "৳" + bn(Math.abs(Math.round(v)).toLocaleString("en-IN"));
const tk2 = (v: number) => "৳" + bn((Math.round(v * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const MON = ["জানু", "ফেব্রু", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];
const dayLabel = (d: string) => { const t = new Date(`${d}T00:00:00Z`); return `${bn(t.getUTCDate())} ${MON[t.getUTCMonth()]}`; };
const dateOf = (iso: string | null) => (iso ? dayLabel(new Date(Date.parse(iso) + 6 * 3600000).toISOString().slice(0, 10)) : "—");
const CN: Record<string, string> = { pathao: "Pathao", carrybee: "CarryBee", other: "অন্য" };
const TONE: Record<string, [string, string]> = { red: ["#b42318", "#fef3f2"], amber: ["#b54708", "#fffaeb"], blue: ["#1d4ed8", "#eef4ff"], green: ["#067647", "#ecfdf3"], gray: ["#475467", "#f2f4f7"] };
const TABS = [
  { k: "daily", l: "দৈনিক হিসাব", i: "trend" },
  { k: "unpaid", l: "টাকা বাকি", i: "clock" },
  { k: "problems", l: "সন্দেহজনক", i: "target" },
  { k: "returns", l: "রিটার্ন", i: "refresh" },
  { k: "invoices", l: "Invoice ফাইল", i: "copy" },
] as const;

const RANGES: { k: string; l: string }[] = [
  { k: "7", l: "৭ দিন" }, { k: "30", l: "৩০ দিন" }, { k: "90", l: "৯০ দিন" },
  { k: "180", l: "৬ মাস" }, { k: "365", l: "১ বছর" }, { k: "all", l: "সব সময়" },
];
const DAYMS = 86_400_000;
const isDay = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function CourierAuditPage({ searchParams }: { searchParams: { d?: string; c?: string; tab?: string; from?: string; to?: string } }) {
  const me = await getAdminIdentity();
  if (!me) redirect("/admin/login");
  if (me.role !== "owner") redirect("/admin/today");
  const custom = isDay(searchParams.from) || isDay(searchParams.to);
  const d = custom ? "custom" : RANGES.some((r) => r.k === searchParams.d) ? searchParams.d! : "30";
  const c = (["pathao", "carrybee"].includes(searchParams.c || "") ? searchParams.c : "all") as CourierKey | "all";
  const tab = TABS.some((t) => t.k === searchParams.tab) ? searchParams.tab! : "daily";
  const today = todayStartMs();
  let from: number, to: number;
  if (custom) {
    from = isDay(searchParams.from) ? bdDayMs(searchParams.from!) : (await firstInvoiceDate()) ?? today - 29 * DAYMS;
    to = isDay(searchParams.to) ? bdDayMs(searchParams.to!) + DAYMS : today + DAYMS;
  } else if (d === "all") {
    const first = await firstInvoiceDate();
    from = first ? bdDayMs(new Date(first + 6 * 3600000).toISOString().slice(0, 10)) : today - 89 * DAYMS;
    to = today + DAYMS;
  } else {
    from = today - (Number(d) - 1) * DAYMS;
    to = today + DAYMS;
  }
  const href = (p: { d?: string; c?: string; tab?: string }) => {
    const sp = new URLSearchParams();
    const nc = p.c ?? c, nt = p.tab ?? tab;
    if (p.d) { if (p.d !== "30") sp.set("d", p.d); }
    else if (custom) { if (searchParams.from) sp.set("from", searchParams.from); if (searchParams.to) sp.set("to", searchParams.to); }
    else if (d !== "30") sp.set("d", d);
    if (nc !== "all") sp.set("c", nc);
    if (nt !== "daily") sp.set("tab", nt);
    const q = sp.toString();
    return `/admin/courier-audit${q ? `?${q}` : ""}`;
  };
  const data = await auditData({ from, to }, c);
  const monthly = to - from > 92 * DAYMS;
  const fromDay = new Date(from + 6 * 3600000).toISOString().slice(0, 10);
  const toDay = new Date(to - DAYMS + 6 * 3600000).toISOString().slice(0, 10);

  return (
    <div className="min-w-0">
      <h1 className="text-2xl font-bold mb-1">কুরিয়ার হিসাব</h1>
      <p className="text-sm dc-muted mb-4">কুরিয়ার সব টাকা দিচ্ছে কিনা: কোন দিন কত ডেলিভারি, চার্জ কেটে কত এলো, কোন অর্ডারের টাকা বাকি, আর কোথায় হিসাব মেলে না। কুরিয়ারের invoice CSV আপলোড করুন — বাকিটা নিজে মিলিয়ে দেখাবে।</p>

      <div className="mb-4"><UploadBox /></div>

      {!data.ready ? (
        <div className="dc-card p-4 text-sm" style={{ background: "var(--a-warn-soft)", color: "var(--a-warn)" }}>
          চালু করতে Supabase → SQL Editor-এ <code className="px-1 rounded bg-white/60">supabase-migration-courier-audit.sql</code> একবার রান করুন। ({data.error})
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {RANGES.map((r) => (
              <Link key={r.k} href={href({ d: r.k })} className={"rounded-full border px-3.5 py-1.5 text-[13px] font-semibold " + (d === r.k ? "dc-pill-active" : "dc-pill")}>{r.l}</Link>
            ))}
            <form action="/admin/courier-audit" className="inline-flex items-center gap-1.5 text-[13px]">
              {c !== "all" && <input type="hidden" name="c" value={c} />}
              {tab !== "daily" && <input type="hidden" name="tab" value={tab} />}
              <input type="date" name="from" defaultValue={fromDay} className="dc-input h-8 px-2 text-[13px]" aria-label="শুরুর তারিখ" />
              <span className="dc-muted">–</span>
              <input type="date" name="to" defaultValue={toDay} className="dc-input h-8 px-2 text-[13px]" aria-label="শেষ তারিখ" />
              <button type="submit" className={"rounded-full border px-3 py-1.5 text-[13px] font-semibold " + (custom ? "dc-pill-active" : "dc-pill")}>দেখুন</button>
            </form>
            <span className="h-5 w-px" style={{ background: "var(--a-border)" }} />
            {[["all", "সব কুরিয়ার"], ["pathao", "Pathao"], ["carrybee", "CarryBee"]].map(([k, l]) => (
              <Link key={k} href={href({ c: k })} className={"rounded-full border px-3.5 py-1.5 text-[13px] font-semibold " + (c === k ? "dc-pill-active" : "dc-pill")}>{l}</Link>
            ))}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <Kpi label="ডেলিভারড" value={tk(data.kpi.deliveredAmount)} sub={`${bn(data.kpi.delivered)}টা অর্ডার`} />
            <Kpi label="হাতে এসেছে (চার্জ কেটে)" value={tk(data.kpi.paidOut)} sub={`চার্জ ${tk(data.kpi.fees)}${data.kpi.instaFees ? ` · Insta ${tk(data.kpi.instaFees)}` : ""}`} tone="green" />
            <Kpi label="টাকা বাকি" value={tk(data.kpi.unpaidAmount)} sub={`${bn(data.kpi.unpaidCount)}টা অর্ডার${data.kpi.overdue ? ` · ${bn(data.kpi.overdue)}টা দেরি` : ""}`} tone={data.kpi.overdue ? "red" : data.kpi.unpaidCount ? "amber" : undefined} href={href({ tab: "unpaid" })} />
            <Kpi label="সন্দেহজনক" value={bn(data.kpi.problems)} sub={data.kpi.atStake ? `দাবি করার মতো ${tk(data.kpi.atStake)}` : "বড় কোনো সমস্যা নেই"} tone={data.kpi.atStake ? "red" : undefined} href={href({ tab: "problems" })} />
          </div>
          <p className="text-[12px] dc-muted mb-4">
            রিটার্ন চার্জ {tk(data.kpi.returnFees)} · ফেরত আসেনি (৭ দিনের বেশি) {bn(data.kpi.returnsWaiting)}টা
            {data.kpi.notChecked ? ` · invoice শুরুর আগের ${bn(data.kpi.notChecked)}টা ডেলিভারি মেলানো হয়নি` : ""}
            {" · "}Invoice আছে: Pathao {data.starts.pathao ? `${dateOf(data.starts.pathao)} থেকে` : "নেই"}, CarryBee {data.starts.carrybee ? `${dateOf(data.starts.carrybee)} থেকে` : "নেই"}
          </p>

          <div className="flex gap-1.5 mb-4 overflow-x-auto dc-scroll-x">
            {TABS.map((t) => {
              const count = t.k === "unpaid" ? data.kpi.unpaidCount : t.k === "problems" ? data.problemCount : t.k === "returns" ? data.returns.length : t.k === "invoices" ? data.files.length : null;
              return (
                <Link key={t.k} href={href({ tab: t.k })} className={"inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold whitespace-nowrap " + (tab === t.k ? "dc-pill-active" : "dc-pill")}>
                  <Icon name={t.i} className="h-4 w-4" />{t.l}{count != null ? ` · ${bn(count)}` : ""}
                </Link>
              );
            })}
          </div>

          {tab === "daily" && (
            <section className="dc-card overflow-x-auto">
              <table className="w-full text-[13px] min-w-[640px]">
                <thead><tr className="dc-muted text-[12px]">
                  <th className="text-left font-medium px-4 py-2.5">{monthly ? "মাস (ডেলিভারি)" : "দিন (ডেলিভারি)"}</th>
                  <th className="text-right font-medium px-3">ডেলিভারড</th>
                  <th className="text-right font-medium px-3">অর্ডারের টাকা</th>
                  <th className="text-right font-medium px-3">চার্জ</th>
                  <th className="text-right font-medium px-3">হাতে এসেছে</th>
                  <th className="text-right font-medium px-4">বাকি</th>
                </tr></thead>
                <tbody>
                  {(monthly ? byMonth(data.days) : data.days).map((d) => (
                    <tr key={d.d} className="border-t" style={{ borderColor: "var(--a-border)" }}>
                      <td className="px-4 py-2.5 font-semibold">{monthly ? monthLabel(d.d) : dayLabel(d.d)}</td>
                      <td className="px-3 text-right tabular-nums">{d.delivered ? bn(d.delivered) : "—"}</td>
                      <td className="px-3 text-right tabular-nums">{d.amount ? tk(d.amount) : "—"}</td>
                      <td className="px-3 text-right tabular-nums dc-muted">{d.fees ? tk(d.fees) : "—"}</td>
                      <td className="px-3 text-right tabular-nums" style={{ color: "#067647" }}>{d.payout ? tk(d.payout) : "—"}{d.paidCount && d.paidCount < d.delivered ? <span className="dc-muted text-[11px]"> ({bn(d.paidCount)}টা)</span> : null}</td>
                      <td className="px-4 text-right tabular-nums">{d.unpaidCount ? <b style={{ color: "#b54708" }}>{tk(d.unpaidAmount)} <span className="text-[11px] font-normal">({bn(d.unpaidCount)}টা)</span></b> : <span className="dc-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {tab === "unpaid" && (
            <section className="dc-card overflow-hidden">
              <p className="px-4 pt-3 pb-2 text-[12.5px] dc-muted">আমাদের সিস্টেমে ডেলিভারড, কিন্তু আপলোড করা কোনো invoice-এ এখনো টাকা আসেনি। Pathao সাধারণত ১–৩ দিনে দেয়, CarryBee সপ্তাহে; এর বেশি হলে লাল।</p>
              {data.unpaid.length === 0 ? <p className="px-4 pb-4 text-sm" style={{ color: "#067647" }}>সব ডেলিভারির টাকা এসেছে ✓</p> : (
                <ul>
                  {data.unpaid.map((u) => {
                    const late = u.days > (u.courier === "pathao" ? 4 : 10);
                    return (
                      <li key={u.id} className="border-t px-4 py-2.5 flex items-center gap-3" style={{ borderColor: "var(--a-border)" }}>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13.5px] font-semibold truncate"><Link href={`/admin/orders/${u.id}`} className="hover:underline">{u.no}</Link> · {u.name}</p>
                          <p className="text-[12px] dc-muted truncate">{CN[u.courier]} · {u.tracking} · ডেলিভারি {dateOf(u.deliveredAt)}</p>
                        </div>
                        <b className="text-[13.5px] tabular-nums">{tk(u.total)}</b>
                        <Pill t={late ? "red" : u.days >= 2 ? "amber" : "gray"}>{bn(u.days)} দিন</Pill>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {tab === "problems" && (
            <section className="dc-card overflow-hidden">
              <p className="px-4 pt-3 pb-2 text-[12.5px] dc-muted">লাল = টাকা কম পেয়েছেন, দাবি করুন। কমলা = দেখে নিন (বাড়তি বা অস্বাভাবিক চার্জ, ফোন বা টাকার অঙ্ক আলাদা)। নীল = শুধু জানার জন্য।</p>
              {data.problems.length === 0 ? <p className="px-4 pb-4 text-sm" style={{ color: "#067647" }}>এই সময়ের invoice-এ কোনো গরমিল পাওয়া যায়নি ✓</p> : (
                <ul>
                  {data.problems.map((p, i) => (
                    <li key={i} className="border-t px-4 py-2.5 flex items-start gap-3" style={{ borderColor: "var(--a-border)" }}>
                      <span className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: TONE[p.severity][0] }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13.5px] font-semibold">{p.title}</p>
                        <p className="text-[12.5px]" style={{ color: "var(--a-muted, #475467)" }}>{p.detail}</p>
                        <p className="text-[12px] dc-muted">
                          {p.orderId ? <Link href={`/admin/orders/${p.orderId}`} className="hover:underline">{p.orderNumber}</Link> : (p.orderNumber || "—")}
                          {" · "}{CN[p.courier] ?? p.courier} · {p.consignment} · {dateOf(p.date)}
                        </p>
                      </div>
                      {p.amount > 0 && <b className="text-[13.5px] tabular-nums whitespace-nowrap" style={{ color: TONE[p.severity][0] }}>{tk2(p.amount)}</b>}
                    </li>
                  ))}
                </ul>
              )}
              {data.problemCount > data.problems.length && <p className="px-4 py-2 text-xs dc-muted border-t" style={{ borderColor: "var(--a-border)" }}>আরও {bn(data.problemCount - data.problems.length)}টা — সময়সীমা ছোট করে দেখুন।</p>}
            </section>
          )}

          {tab === "returns" && (
            <section className="dc-card overflow-hidden">
              <p className="px-4 pt-3 pb-2 text-[12.5px] dc-muted">কুরিয়ার রিটার্ন দেখিয়েছে এমন অর্ডার। পার্সেল হাতে পেলে Returns পেজে স্ক্যান করুন — ৭ দিনেও না পেলে লাল, কুরিয়ারকে ধরুন।</p>
              {data.returns.length === 0 ? <p className="px-4 pb-4 text-sm dc-muted">এই সময়ে কোনো রিটার্ন নেই।</p> : (
                <ul>
                  {data.returns.map((r) => (
                    <li key={r.id} className="border-t px-4 py-2.5 flex items-center gap-3" style={{ borderColor: "var(--a-border)" }}>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13.5px] font-semibold truncate"><Link href={`/admin/orders/${r.id}`} className="hover:underline">{r.no}</Link> · {r.name}</p>
                        <p className="text-[12px] dc-muted truncate">{r.courier ? CN[r.courier] : "—"} · {r.tracking} · রিটার্ন {dateOf(r.returnedAt)}{r.fee ? ` · রিটার্ন চার্জ ${tk2(r.fee)}` : ""}</p>
                      </div>
                      {r.received ? <Pill t="green">হাতে পেয়েছি · {dateOf(r.receivedAt)}</Pill> : <Pill t={r.days > 7 ? "red" : "amber"}>ফেরত আসেনি · {bn(r.days)} দিন</Pill>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {tab === "invoices" && (
            <section className="dc-card overflow-hidden">
              {data.files.length === 0 ? <p className="p-4 text-sm dc-muted">এখনো কোনো invoice আপলোড হয়নি।</p> : (
                <ul>
                  {data.files.map((f) => (
                    <li key={f.file} className="border-t first:border-t-0 px-4 py-2.5 flex items-center gap-3" style={{ borderColor: "var(--a-border)" }}>
                      <Icon name="copy" className="h-4 w-4 shrink-0 dc-muted" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13.5px] font-semibold truncate">{f.file}</p>
                        <p className="text-[12px] dc-muted">{f.courier.map((x) => CN[x] ?? x).join(", ")} · {bn(f.lines)} লাইন · {dateOf(f.first)} – {dateOf(f.last)} · আপলোড {dateOf(f.uploaded)}</p>
                      </div>
                      <b className="text-[13px] tabular-nums">{tk(f.payout)}</b>
                      <RemoveFileButton file={f.file} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Days → months (for ranges longer than 3 months), newest first. */
function byMonth(days: DayRow[]): DayRow[] {
  const m = new Map<string, DayRow>();
  for (const x of days) {
    const k = x.d.slice(0, 7);
    const r = m.get(k) ?? m.set(k, { d: k, delivered: 0, amount: 0, paidCount: 0, payout: 0, fees: 0, unpaidCount: 0, unpaidAmount: 0 }).get(k)!;
    r.delivered += x.delivered; r.amount += x.amount; r.paidCount += x.paidCount; r.payout += x.payout; r.fees += x.fees; r.unpaidCount += x.unpaidCount; r.unpaidAmount += x.unpaidAmount;
  }
  return Array.from(m.values()).sort((a, b) => b.d.localeCompare(a.d));
}
const monthLabel = (k: string) => `${MON[Number(k.slice(5, 7)) - 1]} ${bn(k.slice(0, 4))}`;

function Kpi({ label, value, sub, tone, href }: { label: string; value: string; sub?: string; tone?: "green" | "amber" | "red"; href?: string }) {
  const body = (
    <div className="dc-card px-4 py-3 min-w-0 h-full">
      <p className="text-[12.5px] dc-muted">{label}</p>
      <p className="text-2xl font-bold tabular-nums truncate mt-0.5" style={tone ? { color: TONE[tone][0] } : undefined}>{value}</p>
      {sub && <p className="text-[12px] dc-muted truncate">{sub}</p>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

function Pill({ t, children }: { t: string; children: React.ReactNode }) {
  return <span className="shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-bold whitespace-nowrap" style={{ color: TONE[t][0], background: TONE[t][1] }}>{children}</span>;
}
