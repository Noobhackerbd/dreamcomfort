// Admin → আজকের কাজ — the manager's home: who to call, today's bookings, confirmed orders
// still to send, and her own numbers for today. No money totals for the shop.
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import { getAdminIdentity } from "@/lib/admin-auth";
import { taka } from "@/lib/format";
import { Icon } from "@/components/admin/icons";
import { AutoRefresh } from "@/components/admin/AutoRefresh";

export const dynamic = "force-dynamic";

interface Row {
  id: string; order_number: string; customer_name: string | null; customer_phone: string | null;
  total: number | null; created_at: string; call_attempts?: number | null; booked_date?: string | null;
}

const bn = (n: number | string) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${bn(m)} মিনিট আগে`;
  const h = Math.round(m / 60);
  if (h < 24) return `${bn(h)} ঘণ্টা আগে`;
  return `${bn(Math.round(h / 24))} দিন আগে`;
}

const telHref = (p: string | null) => {
  const d = (p || "").replace(/\D/g, "");
  return d ? `tel:+${d.startsWith("0") ? "88" + d : d}` : undefined;
};

export default async function TodayPage() {
  const me = await getAdminIdentity();
  if (!me) redirect("/admin/login");
  const db = getServerSupabase();
  const today = new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
  const dayStart = new Date(`${today}T00:00:00+06:00`).toISOString();
  const cols = "id, order_number, customer_name, customer_phone, total, created_at, call_attempts, booked_date";

  const [pendingRes, bookedRes, toSendRes, actRes] = await Promise.all([
    db.from("orders").select(cols).eq("status", "pending").is("deleted_at", null)
      .or(`is_booked.eq.false,is_booked.is.null,booked_date.lte.${today}`)
      .order("created_at", { ascending: true }).limit(40),
    db.from("orders").select(cols).eq("is_booked", true).lte("booked_date", today).is("deleted_at", null)
      .not("status", "in", "(delivered,cancelled,returned,shipped)")
      .order("booked_date", { ascending: true }).limit(40),
    db.from("orders").select(cols).eq("status", "confirmed").is("tracking_id", null).is("deleted_at", null)
      .order("created_at", { ascending: true }).limit(40),
    db.from("order_activity").select("action, detail, actor_email").gte("created_at", dayStart).limit(2000),
  ]);

  const pending = (pendingRes.data ?? []) as Row[];
  const booked = (bookedRes.data ?? []) as Row[];
  const toSend = (toSendRes.data ?? []) as Row[];
  const acts = ((actRes.error ? [] : actRes.data) ?? []).filter((a: any) => me.role === "owner" || a.actor_email === me.email) as any[];
  const count = (f: (a: any) => boolean) => acts.filter(f).length;
  const stats = [
    { k: "কল", v: count((a) => a.action === "call") },
    { k: "কনফার্ম", v: count((a) => a.action === "status" && a.detail?.to === "confirmed") },
    { k: "ক্যান্সেল", v: count((a) => a.action === "status" && a.detail?.to === "cancelled") },
    { k: "কুরিয়ারে পাঠানো", v: count((a) => a.action === "carrybee" && a.detail?.ok !== false) },
    { k: "নতুন অর্ডার তোলা", v: count((a) => a.action === "created") },
  ];

  const hour = Number(new Date(Date.now() + 6 * 3600000).toISOString().slice(11, 13));
  const hello = hour < 12 ? "শুভ সকাল" : hour < 17 ? "শুভ দুপুর" : "শুভ সন্ধ্যা";

  return (
    <div className="max-w-4xl">
      <AutoRefresh seconds={60} />
      <div className="mb-4 flex items-center gap-3">
        {me.avatarUrl && <img src={me.avatarUrl} alt={me.name} className="h-12 w-12 rounded-2xl object-cover" />}
        <div>
          <h1 className="text-2xl font-bold leading-tight">{hello}, {me.role === "owner" ? "" : me.name.split(" ")[0]}</h1>
          <p className="text-sm dc-muted">আজকের কাজ · {new Date().toLocaleDateString("bn-BD", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Dhaka" })}</p>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {stats.map((s) => (
          <div key={s.k} className="dc-card px-3.5 py-3">
            <div className="text-xs dc-muted">{me.role === "owner" ? "আজ সবাই · " : "আজ আপনি · "}{s.k}</div>
            <div className="mt-0.5 text-xl font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>{bn(s.v)}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4">
        <Section title="কল করতে হবে" hint="Pending অর্ডার — পুরনোটা আগে" icon="phone" rows={pending} empty="সব কল শেষ 🎉" showCalls />
        <Section title="আজকের Booked" hint="যেগুলোর তারিখ আজ বা পেরিয়ে গেছে" icon="clock" rows={booked} empty="আজ কোনো Booked অর্ডার নেই" showBooked />
        <Section title="কনফার্ম হয়েছে, কুরিয়ারে যায়নি" hint="CarryBee-তে পাঠাতে হবে" icon="truck" rows={toSend} empty="সব কনফার্ম অর্ডার পাঠানো হয়েছে" />
      </div>
    </div>
  );
}

function Section({ title, hint, icon, rows, empty, showCalls, showBooked }: {
  title: string; hint: string; icon: string; rows: Row[]; empty: string; showCalls?: boolean; showBooked?: boolean;
}) {
  return (
    <div className="dc-card p-4">
      <div className="mb-2 flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: "var(--a-coral-soft)", color: "var(--a-coral)" }}>
          <Icon name={icon} className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold leading-tight">{title} <span className="dc-muted font-normal">({bn(rows.length)})</span></h2>
          <p className="text-xs dc-muted">{hint}</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="py-3 text-sm dc-muted">{empty}</p>
      ) : (
        <div className="grid">
          {rows.map((o, i) => (
            <div key={o.id} className="flex items-center gap-3 py-2.5" style={{ borderTop: i ? "1px solid var(--a-border)" : undefined }}>
              <Link href={`/admin/orders/${o.id}`} className="min-w-0 flex-1">
                <p className="truncate text-sm">
                  <span className="font-bold" style={{ color: "var(--a-brand)" }}>{o.order_number}</span>
                  <span className="dc-muted"> · </span>
                  <span className="font-semibold">{o.customer_name || "নাম নেই"}</span>
                </p>
                <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs dc-muted">
                  <span>{o.customer_phone}</span>
                  <span>{taka(Number(o.total || 0))}</span>
                  <span>{ago(o.created_at)}</span>
                  {showCalls && Number(o.call_attempts || 0) > 0 && <span style={{ color: "#b45309" }}>{bn(Number(o.call_attempts))} বার কল</span>}
                  {showBooked && o.booked_date && <span style={{ color: "#b45309" }}>Booked {o.booked_date}</span>}
                </p>
              </Link>
              {telHref(o.customer_phone) && (
                <a href={telHref(o.customer_phone)} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: "var(--a-coral-soft)", color: "var(--a-coral)" }}>
                  <Icon name="phone" className="h-4 w-4" /> কল
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
