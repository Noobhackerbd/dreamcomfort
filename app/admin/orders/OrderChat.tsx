"use client";

// The "চ্যাট" chip on an order card: opens the customer's Messenger / WhatsApp chat in a
// pop-up (full screen on a phone), so the team can see what was agreed before calling.
import { useEffect, useRef, useState } from "react";
import { getOrderChat, type OrderChat } from "./chat-actions";

const fmt = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 6 * 3600 * 1000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`;
};

export function OrderChatButton({ orderId, orderNumber }: { orderId: string; orderNumber: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="কাস্টমারের চ্যাট দেখুন"
        className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
        style={{ background: "#e7f0ff", color: "#0064e0" }}
      >
        <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="currentColor" aria-hidden><path d="M12 2C6.4 2 2 6.1 2 11.3c0 2.9 1.4 5.5 3.7 7.2V22l3.4-1.9c.9.3 1.9.4 2.9.4 5.6 0 10-4.1 10-9.3S17.6 2 12 2zm1 12.5-2.5-2.7-4.9 2.7 5.4-5.8 2.6 2.7 4.8-2.7-5.4 5.8z" /></svg>
        চ্যাট
      </button>
      {open && <ChatModal orderId={orderId} orderNumber={orderNumber} onClose={() => setOpen(false)} />}
    </>
  );
}

function ChatModal({ orderId, orderNumber, onClose }: { orderId: string; orderNumber: string; onClose: () => void }) {
  const [data, setData] = useState<OrderChat | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    getOrderChat(orderId).then((r) => { if (alive) setData(r); }).catch((e) => alive && setData({ ok: false, error: String(e?.message || e) }));
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { alive = false; window.removeEventListener("keydown", onKey); };
  }, [orderId, onClose]);
  useEffect(() => { boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight }); }, [data]);

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4" style={{ background: "rgba(15,15,20,.45)" }} onClick={onClose}>
      <div
        role="dialog"
        aria-label={`${orderNumber} — চ্যাট`}
        className="dc-card w-full sm:max-w-md h-[88vh] sm:h-[80vh] flex flex-col rounded-b-none sm:rounded-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b" style={{ borderColor: "var(--a-border)" }}>
          {data?.ok && data.found && data.avatar
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={data.avatar} alt="" className="h-8 w-8 rounded-full object-cover" />
            : <span className="h-8 w-8 rounded-full grid place-items-center text-white text-sm font-bold" style={{ background: "#0064e0" }}>💬</span>}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold truncate">{data?.ok && data.found ? data.name || "কাস্টমার" : "চ্যাট"}</p>
            <p className="text-[11px] dc-muted">{orderNumber}{data?.ok && data.found && data.matchedBy === "phone" ? " · ফোন নম্বর মিলিয়ে পাওয়া" : ""}</p>
          </div>
          {data?.ok && data.found && (
            <a href={`/admin/chatbot?c=${data.conversationId}`} className="text-[12px] font-semibold whitespace-nowrap" style={{ color: "var(--a-violet)" }}>Inbox-এ খুলুন</a>
          )}
          <button type="button" onClick={onClose} aria-label="বন্ধ করুন" className="ml-1 h-8 w-8 grid place-items-center rounded-full text-lg" style={{ background: "var(--a-surface-2)" }}>×</button>
        </div>

        <div ref={boxRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-2" style={{ background: "var(--a-surface-2)" }}>
          {!data && <p className="text-center text-sm dc-muted py-10">চ্যাট খোঁজা হচ্ছে…</p>}
          {data && !data.ok && <p className="text-center text-sm py-10" style={{ color: "#dc2626" }}>{data.error}</p>}
          {data?.ok && !data.found && <p className="text-center text-sm dc-muted py-10 px-6">এই অর্ডারের সাথে মেলে এমন কোনো Messenger/WhatsApp চ্যাট পাওয়া যায়নি।</p>}
          {data?.ok && data.found && data.messages.map((m) => {
            if (m.from === "note") {
              return <p key={m.id} className="mx-auto max-w-[90%] text-center text-[11px] rounded-lg px-2.5 py-1.5" style={{ background: "#fef3c7", color: "#92400e" }}>{m.text}</p>;
            }
            const mine = m.from !== "customer";
            return (
              <div key={m.id} className={"flex " + (mine ? "justify-end" : "justify-start")}>
                <div className="max-w-[80%]">
                  <div
                    className="rounded-2xl px-3 py-2 text-[13.5px] leading-snug whitespace-pre-wrap break-words"
                    style={mine ? { background: m.from === "ai" ? "#0064e0" : "#111827", color: "#fff", borderBottomRightRadius: 6 } : { background: "var(--a-surface)", color: "var(--a-text)", borderBottomLeftRadius: 6 }}
                  >
                    {m.photos.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-1">
                        {m.photos.map((p) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <a key={p} href={p} target="_blank" rel="noreferrer"><img src={p} alt="ছবি" className="h-24 w-24 rounded-lg object-cover" /></a>
                        ))}
                      </div>
                    )}
                    {m.text}
                  </div>
                  <p className={"text-[10px] dc-muted mt-0.5 " + (mine ? "text-right" : "")}>{m.from === "ai" ? "AI · " : m.from === "admin" ? "আপনি · " : ""}{fmt(m.at)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
