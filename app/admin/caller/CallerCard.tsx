"use client";
// app/admin/caller/CallerCard.tsx — the call popup itself (see page.tsx). Talks to the app
// through window.DCCaller (the overlay window): layout() sizes/places the window, close()
// removes it, open() opens an admin page in the app, remind() sets a phone reminder.
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import type { CallerData, CallerOrder } from "./data";
import { callerConfirm, callerCancel, callerHold, callerSave, callerLogCall, callerNoAnswer } from "./actions";

type Bridge = { layout(json: string): void; close(): void; open(path: string): void; remind(at: number, text: string, path: string): void };
const bridge = (): Bridge | null => (typeof window !== "undefined" ? ((window as any).DCCaller as Bridge) ?? null : null);
const close = () => bridge()?.close();

const C = {
  text: "#0f172a", muted: "#64748b", border: "#e2e8f0", soft: "#f8fafc", blue: "#2563eb", blueSoft: "#eff6ff",
  green: "#16a34a", amber: "#b45309", red: "#dc2626",
};
const FONT = "var(--font-admin-latin), var(--font-admin-bn), system-ui, sans-serif";
const tk = (n: number) => `৳${Math.round(n).toLocaleString("en-US")}`;
const STATUS: Record<string, { label: string; bg: string; fg: string }> = {
  pending: { label: "Pending", bg: "#fef3c7", fg: "#92400e" },
  confirmed: { label: "Confirmed", bg: "#dbeafe", fg: "#1e40af" },
  processing: { label: "Processing", bg: "#dbeafe", fg: "#1e40af" },
  shipped: { label: "Shipped", bg: "#e0e7ff", fg: "#3730a3" },
  delivered: { label: "Delivered", bg: "#dcfce7", fg: "#166534" },
  cancelled: { label: "Cancelled", bg: "#f1f5f9", fg: "#475569" },
  returned: { label: "Returned", bg: "#fee2e2", fg: "#991b1b" },
};
const BADGE = {
  trusted: { label: "Trusted", bg: "#dcfce7", fg: "#166534", ring: "#22c55e" },
  risky: { label: "Returns before", bg: "#fee2e2", fg: "#991b1b", ring: "#ef4444" },
  new: { label: "New customer", bg: "#eff6ff", fg: "#1e40af", ring: "#3b82f6" },
  repeat: { label: "Repeat", bg: "#f1f5f9", fg: "#334155", ring: "#94a3b8" },
} as const;
const RISK = {
  safe: { label: "Safe", fg: "#067647", bg: "#ecfdf3", dot: "#12b76a" },
  normal: { label: "Normal", fg: "#344054", bg: "#f2f4f7", dot: "#98a2b3" },
  caution: { label: "Caution", fg: "#b54708", bg: "#fffaeb", dot: "#f79009" },
  risky: { label: "High risk", fg: "#b42318", bg: "#fef3f2", dot: "#f04438" },
} as const;
const CANCEL_REASONS = ["Customer refused", "Duplicate order", "Wrong number", "Price too high", "Ordered elsewhere"];

function when(iso: string) {
  const d = new Date(iso);
  const opt: Intl.DateTimeFormatOptions = { timeZone: "Asia/Dhaka" };
  const day = d.toLocaleDateString("en-GB", { ...opt, day: "numeric", month: "short" });
  const today = new Date().toLocaleDateString("en-GB", { ...opt, day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-US", { ...opt, hour: "numeric", minute: "2-digit" });
  return day === today ? `Today, ${time}` : `${day}, ${time}`;
}
function dhakaDate(addDays: number) {
  const d = new Date(Date.now() + addDays * 86400_000);
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }); // YYYY-MM-DD
}
const initials = (name: string) => {
  const w = name.replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "C") + (w[1]?.[0] ?? "")).toUpperCase();
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** No order for this number → never show anything. */
export function CloseNow() {
  useEffect(() => { close(); }, []);
  return null;
}

export function CallerCard({ data, mode, dir, seconds }: { data: CallerData; mode: "ring" | "ended" | "noanswer"; dir: "in" | "out"; seconds: number }) {
  const [orders, setOrders] = useState(data.orders);
  const [idx, setIdx] = useState(data.activeIndex);
  const [view, setView] = useState<"card" | "edit" | "mini">("card");
  const root = useRef<HTMLDivElement>(null);
  const o = orders[idx];
  const patch = (p: Partial<CallerOrder>) => setOrders((list) => list.map((x, i) => (i === idx ? { ...x, ...p } : x)));

  // Size and place the overlay window to fit the card.
  const place = mode === "ended" ? "bottom" : "top";
  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    const send = () => bridge()?.layout(JSON.stringify({ g: place, h: Math.ceil(el.getBoundingClientRect().height) + 2, focus: view === "edit" || mode === "ended" }));
    send();
    const ro = new ResizeObserver(send); ro.observe(el);
    return () => ro.disconnect();
  }, [view, place, mode]);

  return (
    <div style={{ background: "transparent", fontFamily: FONT, color: C.text, padding: place === "top" ? "8px 10px 0" : "0" }}>
      <style>{`html,body{background:transparent!important;margin:0}*{-webkit-tap-highlight-color:transparent}`}</style>
      <div ref={root}>
        {mode === "noanswer" ? <NoAnswer data={data} o={o} />
          : mode === "ended" ? <AfterCall data={data} o={o} dir={dir} seconds={seconds} patch={patch} />
            : view === "mini" ? <Mini data={data} o={o} onOpen={() => setView("card")} />
              : view === "edit" ? <Edit data={data} o={o} patch={patch} onBack={() => setView("card")} />
                : <Card data={data} orders={orders} idx={idx} setIdx={setIdx} patch={patch} onEdit={() => setView("edit")} onMini={() => setView("mini")} />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

const shell: React.CSSProperties = { background: "#fff", borderRadius: 24, boxShadow: "0 18px 48px rgba(2,6,23,.38), 0 2px 6px rgba(2,6,23,.12)", overflow: "hidden" };
const btn = (kind: "primary" | "ghost" | "warn" | "danger", h = 46): React.CSSProperties => ({
  height: h, borderRadius: 13, fontWeight: 700, fontSize: 14.5, fontFamily: FONT, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%",
  border: kind === "primary" ? 0 : `1px solid ${C.border}`, background: kind === "primary" ? C.blue : "#fff",
  color: kind === "primary" ? "#fff" : kind === "warn" ? C.amber : kind === "danger" ? C.red : "#1e293b",
});
const chip = (on: boolean): React.CSSProperties => ({
  height: 34, padding: "0 12px", borderRadius: 999, fontSize: 13, fontWeight: on ? 700 : 600, fontFamily: FONT,
  border: on ? `1.5px solid ${C.blue}` : `1px solid ${C.border}`, background: on ? C.blueSoft : "#fff", color: on ? "#1d4ed8" : "#334155",
});
const pill = (bg: string, fg: string): React.CSSProperties => ({ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: bg, color: fg, whiteSpace: "nowrap" });

function IconBtn({ label, onClick, d }: { label: string; onClick: () => void; d: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} style={{ width: 34, height: 34, border: 0, borderRadius: 17, background: "#f1f5f9", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
    </button>
  );
}

function Header({ data, live }: { data: CallerData; live: string }) {
  const b = BADGE[data.badge];
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 10px 0 16px" }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: "#22c55e", boxShadow: "0 0 0 4px rgba(34,197,94,.18)" }} />
        <span style={{ fontSize: 12, fontWeight: 600, color: C.muted, flexGrow: 1 }}>DC Admin · {live}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "10px 16px 12px" }}>
        <div style={{ width: 50, height: 50, borderRadius: 25, background: b.bg, border: `2px solid ${b.ring}`, color: b.fg, fontWeight: 800, fontSize: 17, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{initials(data.name)}</div>
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-0.01em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{data.name}</div>
          <div style={{ fontSize: 13, color: C.muted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{data.phone}{data.orders[0]?.area ? ` · ${data.orders[0].area}` : ""}</div>
        </div>
        <span style={pill(b.bg, b.fg)}>{b.label}</span>
      </div>
    </>
  );
}

function Stats({ data }: { data: CallerData }) {
  const cell = (n: number, label: string, color: string, mid = false) => (
    <div style={{ padding: "8px 0", textAlign: "center", borderLeft: mid ? `1px solid ${C.border}` : undefined, borderRight: mid ? `1px solid ${C.border}` : undefined }}>
      <div style={{ fontSize: 17, fontWeight: 800, color }}>{n}</div>
      <div style={{ fontSize: 11, color: C.muted, fontWeight: 500 }}>{label}</div>
    </div>
  );
  return (
    <div style={{ margin: "0 16px", display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", border: `1px solid ${C.border}`, borderRadius: 14 }}>
      {cell(data.counts.orders, "Orders", C.text)}
      {cell(data.counts.delivered, "Delivered", C.green, true)}
      {cell(data.counts.returned, "Returned", data.counts.returned ? C.red : C.text)}
    </div>
  );
}

function Thumb({ src, size = 52 }: { src: string | null; size?: number }) {
  return src
    ? <img src={src} alt="" width={size} height={size} style={{ width: size, height: size, borderRadius: 12, objectFit: "cover", flex: "none", background: "#fde2e7" }} />
    : <div style={{ width: size, height: size, borderRadius: 12, background: "#fde2e7", flex: "none" }} />;
}

function OrderBox({ o }: { o: CallerOrder }) {
  const s = STATUS[o.status] ?? { label: o.status, bg: "#f1f5f9", fg: "#334155" };
  const it = o.items[0];
  const more = o.items.length - 1;
  return (
    <div style={{ background: C.soft, borderRadius: 18, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 800 }}>#{o.number}</span>
        <span style={pill(s.bg, s.fg)}>{s.label}</span>
        {o.booked && <span style={pill("#ede9fe", "#5b21b6")}>Booked{o.bookedDate ? ` · ${o.bookedDate.slice(5)}` : ""}</span>}
        <span style={{ marginLeft: "auto", fontSize: 12, color: C.muted, whiteSpace: "nowrap" }}>{when(o.createdAt)}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Thumb src={it?.image ?? null} />
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.3 }}>{it?.name ?? "—"}</div>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>Qty {it?.qty ?? 1}{more > 0 ? ` · +${more} more item${more > 1 ? "s" : ""}` : ""}</div>
        </div>
        <div style={{ textAlign: "right", flex: "none" }}>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{tk(o.total)}</div>
          <div style={{ fontSize: 11, color: C.muted, fontWeight: 600 }}>COD</div>
        </div>
      </div>
      {o.address && (
        <div style={{ display: "flex", gap: 8, fontSize: 13, color: "#334155", lineHeight: 1.45 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", marginTop: 2 }}><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>
          <span>{o.address}</span>
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {o.addressLevel === "ok" && <span style={pill("#dcfce7", "#166534")}>Address verified</span>}
        {o.addressLevel === "weak" && <span style={pill("#fef3c7", "#92400e")}>Address weak</span>}
        {o.addressLevel === "bad" && <span style={pill("#fee2e2", "#991b1b")}>Address incomplete</span>}
        {o.calls > 0 && <span style={pill("#fee2e2", "#991b1b")}>Called {o.calls}× · no answer</span>}
      </div>
      {o.risk && (() => {
        const k = RISK[o.risk.tier];
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 12, background: k.bg }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: k.dot, flex: "none" }} />
            <span style={{ fontSize: 12.5, fontWeight: 700, color: k.fg }}>{k.label} · {Math.round(o.risk.p * 100)}% return chance</span>
            {o.risk.reasons[0] && <span style={{ fontSize: 12, color: k.fg, opacity: 0.85, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>· {o.risk.reasons[0]}</span>}
          </div>
        );
      })()}
    </div>
  );
}

function useAct() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string, after?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error || "Something went wrong." });
        if (r.ok) after?.();
      } catch { setMsg({ ok: false, text: "No connection. Try again." }); }
    });
  return { pending, msg, setMsg, run };
}

function Note({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return <div role="status" style={{ margin: "0 12px", padding: "9px 12px", borderRadius: 12, fontSize: 13, fontWeight: 600, background: msg.ok ? "#ecfdf5" : "#fef2f2", color: msg.ok ? "#166534" : "#b91c1c" }}>{msg.text}</div>;
}

/* ------------------------------------------------------------------ ring: the card */

function Card({ data, orders, idx, setIdx, patch, onEdit, onMini }: { data: CallerData; orders: CallerOrder[]; idx: number; setIdx: (i: number) => void; patch: (p: Partial<CallerOrder>) => void; onEdit: () => void; onMini: () => void }) {
  const o = orders[idx];
  const { pending, msg, setMsg, run } = useAct();
  const [ask, setAsk] = useState<null | "hold" | "cancel">(null);
  const [reason, setReason] = useState("");
  const open = !["delivered", "cancelled", "returned", "shipped"].includes(o.status);

  return (
    <div style={shell}>
      <div style={{ position: "relative" }}>
        <Header data={data} live={o.status === "pending" ? "Customer calling" : "Customer"} />
        <div style={{ position: "absolute", right: 10, top: 6, display: "flex", gap: 6 }}>
          <IconBtn label="Minimize" onClick={onMini} d="M6 9l6 6 6-6" />
          <IconBtn label="Close" onClick={close} d="M18 6 6 18M6 6l12 12" />
        </div>
      </div>
      <Stats data={data} />

      {orders.length > 1 && (
        <div style={{ display: "flex", gap: 6, padding: "10px 12px 0", overflowX: "auto", scrollbarWidth: "none" }}>
          {orders.map((x, i) => (
            <button key={x.id} type="button" onClick={() => { setIdx(i); setAsk(null); setMsg(null); }} style={{ ...chip(i === idx), flex: "none", height: 30, fontSize: 12 }}>
              #{x.number.replace(/^DC-?/i, "")} · {STATUS[x.status]?.label ?? x.status}
            </button>
          ))}
        </div>
      )}

      <div style={{ padding: "10px 12px 0" }}><OrderBox o={o} /></div>
      <div style={{ height: 10 }} />
      <Note msg={msg} />

      {ask === "hold" && (
        <div style={{ padding: "10px 12px 0", display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Deliver on</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {[1, 2, 3, 5, 7].map((n) => (
              <button key={n} type="button" disabled={pending} style={chip(false)} onClick={() => run(() => callerHold(o.id, dhakaDate(n)), `Booked for ${dhakaDate(n)}`, () => { patch({ booked: true, bookedDate: dhakaDate(n) }); setAsk(null); })}>
                {n === 1 ? "Tomorrow" : `In ${n} days`}
              </button>
            ))}
          </div>
        </div>
      )}
      {ask === "cancel" && (
        <div style={{ padding: "10px 12px 0", display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Why cancel?</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {CANCEL_REASONS.map((r) => <button key={r} type="button" style={chip(reason === r)} onClick={() => setReason(r)}>{r}</button>)}
          </div>
          <button type="button" disabled={pending || reason.length < 3} style={{ ...btn("danger", 44), opacity: reason.length < 3 ? 0.5 : 1 }}
            onClick={() => run(() => callerCancel(o.id, reason), "Order cancelled", () => { patch({ status: "cancelled" }); setAsk(null); })}>
            Cancel order
          </button>
        </div>
      )}

      <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
        {open && o.status === "pending" && (
          <button type="button" disabled={pending} style={{ ...btn("primary", 50), opacity: pending ? 0.7 : 1 }}
            onClick={() => run(() => callerConfirm(o.id), "Order confirmed ✓", () => patch({ status: "confirmed" }))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
            {pending ? "Saving…" : "Confirm order"}
          </button>
        )}
        <div style={{ display: "grid", gridTemplateColumns: open ? "repeat(3, minmax(0,1fr))" : "repeat(1, minmax(0,1fr))", gap: 8 }}>
          {open && <button type="button" style={{ ...btn("warn", 44), ...(ask === "hold" ? { borderColor: C.amber } : {}) }} onClick={() => { setAsk(ask === "hold" ? null : "hold"); setMsg(null); }}>Hold</button>}
          {open && <button type="button" style={btn("ghost", 44)} onClick={onEdit}>Edit</button>}
          {open && <button type="button" style={{ ...btn("danger", 44), ...(ask === "cancel" ? { borderColor: C.red } : {}) }} onClick={() => { setAsk(ask === "cancel" ? null : "cancel"); setMsg(null); }}>Cancel</button>}
          {!open && <button type="button" style={btn("ghost", 44)} onClick={() => bridge()?.open(`/admin/orders/${o.id}`)}>Open order</button>}
        </div>
      </div>
    </div>
  );
}

function Mini({ data, o, onOpen }: { data: CallerData; o: CallerOrder; onOpen: () => void }) {
  const s = STATUS[o.status];
  return (
    <div style={{ ...shell, borderRadius: 999, display: "flex", alignItems: "center", gap: 10, padding: "6px 6px 6px 8px" }}>
      <button type="button" onClick={onOpen} style={{ display: "flex", alignItems: "center", gap: 10, flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontFamily: FONT, textAlign: "left", padding: 0 }}>
        <span style={{ width: 34, height: 34, borderRadius: 17, background: BADGE[data.badge].bg, color: BADGE[data.badge].fg, fontWeight: 800, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{initials(data.name)}</span>
        <span style={{ minWidth: 0, flexGrow: 1 }}>
          <span style={{ display: "block", fontSize: 14, fontWeight: 800, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{data.name}</span>
          <span style={{ display: "block", fontSize: 12, color: C.muted }}>#{o.number} · {tk(o.total)} · {s?.label ?? o.status}</span>
        </span>
      </button>
      <IconBtn label="Expand" onClick={onOpen} d="M6 15l6-6 6 6" />
      <IconBtn label="Close" onClick={close} d="M18 6 6 18M6 6l12 12" />
    </div>
  );
}

/* ------------------------------------------------------------------ edit during the call */

function Edit({ data, o, patch, onBack }: { data: CallerData; o: CallerOrder; patch: (p: Partial<CallerOrder>) => void; onBack: () => void }) {
  const it = o.items[0];
  const [qty, setQty] = useState(it?.qty ?? 1);
  const [pid, setPid] = useState(it?.productId ?? null);
  const [address, setAddress] = useState(o.addressLine);
  const [cn, setCn] = useState(o.courierNote);
  const { pending, msg, run } = useAct();
  const price = it?.price ?? 0;
  const total = Math.max(0, o.total + (qty - (it?.qty ?? 1)) * price);
  const addrLine = useRef(address);

  const save = (thenConfirm: boolean) => run(async () => {
    const r = await callerSave(o.id, { qty, productId: pid, address: address !== addrLine.current ? address : undefined, courierNote: cn !== o.courierNote ? cn : undefined });
    if (!r.ok || !thenConfirm) return r;
    return callerConfirm(o.id);
  }, thenConfirm ? "Saved and confirmed ✓" : "Saved ✓", () => {
    const chosen = data.colours.find((c) => c.productId === pid);
    patch({
      total, courierNote: cn, addressLine: address, address: address !== addrLine.current ? address : o.address,
      items: o.items.map((x, i) => (i === 0 ? { ...x, qty, productId: pid, image: chosen?.image ?? x.image, name: chosen && pid !== it?.productId ? x.name.replace(/\([^()]*\)\s*$/, `(${chosen.label})`) : x.name } : x)),
      ...(thenConfirm ? { status: "confirmed" } : {}),
    });
    setTimeout(onBack, 700);
  });

  const box: React.CSSProperties = { background: "#fff", border: `1px solid ${C.border}`, borderRadius: 18, padding: 14, display: "flex", flexDirection: "column", gap: 10 };
  const input: React.CSSProperties = { width: "100%", boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px", fontSize: 14, fontFamily: FONT, color: C.text, background: C.soft, outline: "none" };

  return (
    <div style={{ ...shell, background: C.soft }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 10px 10px 8px", background: "#fff", borderBottom: `1px solid ${C.border}` }}>
        <IconBtn label="Back" onClick={onBack} d="M15 18l-6-6 6-6" />
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Edit #{o.number}</div>
          <div style={{ fontSize: 12, color: C.muted }}>{data.name}</div>
        </div>
        <IconBtn label="Close" onClick={close} d="M18 6 6 18M6 6l12 12" />
      </div>

      <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, maxHeight: typeof window !== "undefined" ? Math.round(window.screen.height * 0.5) : 420, overflowY: "auto" }}>
        <div style={box}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Thumb src={data.colours.find((c) => c.productId === pid)?.image ?? it?.image ?? null} size={48} />
            <div style={{ flexGrow: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.3 }}>{it?.name ?? "—"}</div>
              <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{tk(price)} each</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", background: "#f1f5f9", borderRadius: 12 }}>
              <button type="button" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(1, q - 1))} style={{ width: 38, height: 38, border: 0, background: "transparent", fontSize: 20, color: "#475569" }}>−</button>
              <span style={{ width: 22, textAlign: "center", fontWeight: 800 }}>{qty}</span>
              <button type="button" aria-label="Increase quantity" onClick={() => setQty((q) => Math.min(20, q + 1))} style={{ width: 38, height: 38, border: 0, background: "transparent", fontSize: 20, color: C.blue }}>+</button>
            </div>
          </div>
          {data.colours.length > 1 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>Colour</span>
              <div style={{ display: "flex", gap: 8, overflowX: "auto", scrollbarWidth: "none", paddingBottom: 2 }}>
                {data.colours.map((c) => (
                  <button key={c.productId} type="button" onClick={() => setPid(c.productId)} aria-pressed={pid === c.productId}
                    style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, width: 64, border: 0, background: "transparent", fontFamily: FONT, padding: 0 }}>
                    <span style={{ padding: 2, borderRadius: 14, border: pid === c.productId ? `2px solid ${C.blue}` : "2px solid transparent" }}><Thumb src={c.image} size={52} /></span>
                    <span style={{ fontSize: 11, fontWeight: pid === c.productId ? 700 : 500, color: pid === c.productId ? "#1d4ed8" : "#334155", lineHeight: 1.2, textAlign: "center" }}>{c.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderTop: `1px dashed ${C.border}`, paddingTop: 10 }}>
            <span style={{ fontSize: 13, color: C.muted }}>Total (COD)</span>
            <span style={{ fontSize: 19, fontWeight: 800 }}>{tk(total)}</span>
          </div>
        </div>

        <div style={box}>
          <label htmlFor="dc-addr" style={{ fontSize: 13, fontWeight: 800 }}>Address</label>
          <textarea id="dc-addr" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} style={{ ...input, resize: "none", lineHeight: 1.45 }} />
        </div>

        <div style={box}>
          <label htmlFor="dc-cn" style={{ fontSize: 13, fontWeight: 800 }}>Courier note</label>
          <input id="dc-cn" value={cn} onChange={(e) => setCn(e.target.value)} placeholder="e.g. Deliver after 4 PM" style={input} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {["Call before coming", "Deliver after 4 PM", "Office hours", "Gift — no invoice"].map((t) => (
              <button key={t} type="button" style={{ ...chip(cn === t), height: 30, fontSize: 12 }} onClick={() => setCn(t)}>{t}</button>
            ))}
          </div>
        </div>
      </div>

      <Note msg={msg} />
      <div style={{ padding: 12, background: "#fff", borderTop: `1px solid ${C.border}`, display: "flex", flexDirection: "column", gap: 8, marginTop: msg ? 10 : 0 }}>
        {o.status === "pending" && <button type="button" disabled={pending} style={{ ...btn("primary", 50), opacity: pending ? 0.7 : 1 }} onClick={() => save(true)}>{pending ? "Saving…" : "Save & confirm order"}</button>}
        <button type="button" disabled={pending} style={btn(o.status === "pending" ? "ghost" : "primary", 46)} onClick={() => save(false)}>Save changes</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ after the call */

function AfterCall({ data, o, dir, seconds, patch }: { data: CallerData; o: CallerOrder; dir: "in" | "out"; seconds: number; patch: (p: Partial<CallerOrder>) => void }) {
  const [pick, setPick] = useState<null | "confirmed" | "later" | "callback" | "cancel">(null);
  const [days, setDays] = useState(1);
  const [cbAt, setCbAt] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const { pending, msg, run } = useAct();
  const pendingOrder = o.status === "pending";

  const callbackTimes = (() => {
    const now = Date.now(), BD = 6 * 3600_000; // Bangladesh: UTC+6, no DST
    const at = (h: number, addDay = 0) => { const d = new Date(now + BD); d.setUTCDate(d.getUTCDate() + addDay); d.setUTCHours(h, 0, 0, 0); return d.getTime() - BD; };
    const list = [{ label: "In 1 hour", at: now + 3600_000 }];
    const tonight = at(20);
    if (tonight - now > 3600_000) list.push({ label: "Tonight 8 PM", at: tonight });
    list.push({ label: "Tomorrow 10 AM", at: at(10, 1) });
    return list;
  })();

  const ready = pick === "confirmed" || (pick === "later" && days > 0) || (pick === "callback" && cbAt) || (pick === "cancel" && reason.length >= 3);

  const save = () => run(async () => {
    if (pick === "confirmed" && pendingOrder) { const r = await callerConfirm(o.id); if (!r.ok) return r; }
    if (pick === "later") { const r = await callerHold(o.id, dhakaDate(days)); if (!r.ok) return r; }
    if (pick === "cancel") { const r = await callerCancel(o.id, reason); if (!r.ok) return r; }
    if (pick === "callback" && cbAt) bridge()?.remind(cbAt, `Call back ${data.name} · #${o.number}`, `/admin/orders/${o.id}`);
    return callerLogCall(o.id, { outcome: pick!, seconds, dir, note, remindAt: pick === "callback" && cbAt ? new Date(cbAt).toISOString() : null });
  }, "Saved ✓", () => {
    if (pick === "confirmed") patch({ status: "confirmed" });
    if (pick === "cancel") patch({ status: "cancelled" });
    setTimeout(close, 650);
  });

  const tile = (key: NonNullable<typeof pick>, title: string, sub: string, color: string, d: string, danger = false) => {
    const on = pick === key;
    return (
      <button type="button" onClick={() => setPick(key)} aria-pressed={on}
        style={{ minHeight: 74, borderRadius: 16, border: on ? `2px solid ${danger ? C.red : C.blue}` : `1px solid ${danger ? "#fecaca" : C.border}`, background: on ? (danger ? "#fef2f2" : C.blueSoft) : "#fff", fontFamily: FONT, display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: 5, padding: "10px 12px", textAlign: "left" }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
        <span style={{ fontSize: 14, fontWeight: 800, color: danger ? "#b91c1c" : on ? "#1e3a8a" : C.text }}>{title}</span>
        <span style={{ fontSize: 11, fontWeight: 600, color: danger ? "#b91c1c" : on ? "#1d4ed8" : C.muted }}>{sub}</span>
      </button>
    );
  };

  return (
    <div style={{ ...shell, borderRadius: "26px 26px 0 0", boxShadow: "0 -10px 40px rgba(2,6,23,.3)" }}>
      <div style={{ display: "flex", justifyContent: "center", paddingTop: 8 }}><span style={{ width: 36, height: 4, borderRadius: 2, background: "#cbd5e1" }} /></div>
      <div style={{ padding: "8px 16px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 44, height: 44, borderRadius: 22, background: BADGE[data.badge].bg, border: `2px solid ${BADGE[data.badge].ring}`, color: BADGE[data.badge].fg, fontWeight: 800, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{initials(data.name)}</div>
          <div style={{ flexGrow: 1, minWidth: 0 }}>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em" }}>How did it go?</div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{data.name} · #{o.number} · {tk(o.total)} · {mmss(seconds)}</div>
          </div>
          <IconBtn label="Close" onClick={close} d="M18 6 6 18M6 6l12 12" />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10 }}>
          {tile("confirmed", pendingOrder ? "Confirmed" : "All good", pendingOrder ? "Confirms the order" : "Just log the call", C.blue, "M20 6 9 17l-5-5")}
          {tile("later", "Wants it later", "Book for a date", C.amber, "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z")}
          {tile("callback", "Call back", "Remind me", "#475569", "M3 12a9 9 0 1 0 3-6.7M3 4v5h5")}
          {tile("cancel", "Not buying", "Cancel with reason", C.red, "M18 6 6 18M6 6l12 12", true)}
        </div>

        {pick === "later" && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {[1, 2, 3, 5, 7].map((n) => <button key={n} type="button" style={chip(days === n)} onClick={() => setDays(n)}>{n === 1 ? "Tomorrow" : `In ${n} days`}</button>)}
          </div>
        )}
        {pick === "callback" && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {callbackTimes.map((t) => <button key={t.label} type="button" style={chip(cbAt === t.at)} onClick={() => setCbAt(t.at)}>{t.label}</button>)}
          </div>
        )}
        {pick === "cancel" && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {CANCEL_REASONS.map((r) => <button key={r} type="button" style={chip(reason === r)} onClick={() => setReason(r)}>{r}</button>)}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label htmlFor="dc-note" style={{ fontSize: 13, fontWeight: 700, color: "#334155" }}>Note</label>
          <input id="dc-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" style={{ height: 44, border: `1px solid ${C.border}`, borderRadius: 12, padding: "0 12px", fontSize: 14, fontFamily: FONT, color: C.text, background: C.soft, outline: "none" }} />
        </div>

        {msg && <div role="status" style={{ padding: "9px 12px", borderRadius: 12, fontSize: 13, fontWeight: 600, background: msg.ok ? "#ecfdf5" : "#fef2f2", color: msg.ok ? "#166534" : "#b91c1c" }}>{msg.text}</div>}
        <button type="button" disabled={!ready || pending} style={{ ...btn("primary", 52), opacity: !ready || pending ? 0.5 : 1 }} onClick={save}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ outgoing call, no answer */

function NoAnswer({ data, o }: { data: CallerData; o: CallerOrder }) {
  const [count, setCount] = useState<number | null>(null);
  const did = useRef(false);
  useEffect(() => {
    if (did.current) return; did.current = true;
    callerNoAnswer(o.id).then((r) => setCount(r.ok ? r.count ?? null : null)).catch(() => {});
    const t = setTimeout(close, 6000);
    return () => clearTimeout(t);
  }, [o.id]);
  return (
    <div style={{ ...shell, borderRadius: 20, display: "flex", alignItems: "center", gap: 12, padding: "12px 10px 12px 14px" }}>
      <span style={{ width: 36, height: 36, borderRadius: 18, background: "#fee2e2", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
      </span>
      <div style={{ flexGrow: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>No answer · {data.name}</div>
        <div style={{ fontSize: 12, color: C.muted }}>{count ? `Call attempt ${count} counted on #${o.number}` : `Counting the call on #${o.number}…`}</div>
      </div>
      <button type="button" onClick={() => bridge()?.open(`/admin/orders/${o.id}`)} style={{ height: 36, padding: "0 12px", borderRadius: 10, border: `1px solid ${C.border}`, background: "#fff", fontSize: 13, fontWeight: 700, fontFamily: FONT, color: C.text }}>Open</button>
    </div>
  );
}
