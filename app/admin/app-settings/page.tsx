"use client";
// app/admin/app-settings/page.tsx — "Calls & alerts" for the DC Admin phone app: the call
// popup, the new-order sound and the phone permissions they need. Everything here lives on
// the phone (window.DCApp); in a browser the page only says to open it in the app.
import { useCallback, useEffect, useState } from "react";

type Status = {
  phone: boolean; overlay: boolean; battery: boolean; notify: boolean;
  prefs: { caller: boolean; after: boolean; outgoing: boolean; silent: boolean; sound: "cash" | "classic" };
};
const app = () => (typeof window !== "undefined" ? (window as any).DCApp : null);

function read(): Status | null {
  try { const a = app(); return a?.callerStatus ? JSON.parse(a.callerStatus()) : null; } catch { return null; }
}

export default function AppSettingsPage() {
  const [s, setS] = useState<Status | null>(null);
  const [ready, setReady] = useState(false);
  const refresh = useCallback(() => setS(read()), []);

  useEffect(() => {
    refresh(); setReady(true);
    const on = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", on);
    window.addEventListener("focus", on);
    const t = setInterval(on, 1500);
    return () => { document.removeEventListener("visibilitychange", on); window.removeEventListener("focus", on); clearInterval(t); };
  }, [refresh]);

  if (!ready) return null;
  if (!s) {
    return (
      <div className="max-w-xl">
        <h1>Calls &amp; alerts</h1>
        <p className="mt-2 dc-muted">Open this page in the DC Admin phone app. The call popup and the order sound are set on the phone.</p>
      </div>
    );
  }

  const set = (k: string, v: string | boolean) => { try { app().setPref(k, String(v)); } catch {} refresh(); };
  const needPerm = !s.phone || !s.overlay;

  return (
    <div className="max-w-xl" style={{ fontFamily: "var(--font-admin-latin), system-ui, sans-serif" }}>
      <h1>Calls &amp; alerts</h1>
      <p className="mt-1 text-[13px] dc-muted">When a customer with an order calls, their order card floats over the call screen.</p>

      {needPerm && s.prefs.caller && (
        <div className="mt-4 rounded-2xl p-4" style={{ background: "#eff6ff", border: "1px solid #bfdbfe" }}>
          <p className="font-semibold" style={{ color: "#1e3a8a" }}>Two permissions to turn on the call popup</p>
          <p className="text-[13px] mt-1" style={{ color: "#1d4ed8" }}>Allow them below — it takes 20 seconds, once.</p>
        </div>
      )}

      <Section title="Caller popup">
        <Toggle label="Show order card on calls" sub="Only when the number has an order" on={s.prefs.caller} onChange={(v) => set("caller", v)} />
        <Toggle label="“How did it go?” after the call" sub="Confirm, hold or cancel in one tap" on={s.prefs.after} onChange={(v) => set("after", v)} />
        <Toggle label="Also when I call them" sub="After-call card and no-answer counter on outgoing calls" on={s.prefs.outgoing} onChange={(v) => set("outgoing", v)} last />
      </Section>

      <Section title="New order sound">
        <Radio label="Cha-ching" sub="Cash register · recommended" on={s.prefs.sound === "cash"} onPick={() => set("sound", "cash")} onPlay={() => app().previewSound("cash")} />
        <Radio label="Current DC sound" on={s.prefs.sound === "classic"} onPick={() => set("sound", "classic")} onPlay={() => app().previewSound("classic")} />
        <Toggle label="Ring even on silent" sub="New orders only — plays at alarm volume" on={s.prefs.silent} onChange={(v) => set("silent", v)} last />
      </Section>

      <Section title="Phone permissions">
        <Perm label="Notifications" ok={s.notify} onAllow={() => app().askNotify()} />
        <Perm label="Caller ID" sub="Phone state and call log — to see who is calling" ok={s.phone} onAllow={() => app().askPhone()} />
        <Perm label="Display over other apps" sub="To float the card over the call screen" ok={s.overlay} onAllow={() => app().askOverlay()} />
        <Perm label="Ignore battery saver" sub="Some phones delay the popup without it" ok={s.battery} onAllow={() => app().askBattery()} last />
      </Section>

      <button type="button" onClick={() => app().testPopup()} disabled={needPerm}
        className="mt-4 w-full h-12 rounded-xl font-semibold text-[14px] disabled:opacity-50"
        style={{ background: "#eff6ff", border: "1px solid #bfdbfe", color: "#1d4ed8" }}>
        Show a test popup
      </button>
      <p className="mt-3 text-[12px] dc-muted">Numbers are looked up only on your own admin. Calls are never recorded.</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5">
      <p className="px-1 text-[11.5px] font-bold tracking-[0.06em] dc-muted uppercase">{title}</p>
      <div className="mt-2 dc-card px-4">{children}</div>
    </div>
  );
}

function Row({ children, last }: { children: React.ReactNode; last?: boolean }) {
  return <div className="flex items-center gap-3 py-3" style={{ borderBottom: last ? 0 : "1px solid var(--a-border-2)" }}>{children}</div>;
}

function Toggle({ label, sub, on, onChange, last }: { label: string; sub?: string; on: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <Row last={last}>
      <div className="flex-1 min-w-0">
        <p className="text-[14px] font-semibold">{label}</p>
        {sub && <p className="text-[12px] dc-muted mt-0.5">{sub}</p>}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
        className="relative shrink-0 rounded-full transition-colors" style={{ width: 46, height: 28, background: on ? "#2563eb" : "#cbd5e1" }}>
        <span className="absolute top-[3px] rounded-full bg-white transition-all" style={{ width: 22, height: 22, left: on ? 21 : 3, boxShadow: "0 1px 2px rgba(0,0,0,.2)" }} />
      </button>
    </Row>
  );
}

function Radio({ label, sub, on, onPick, onPlay }: { label: string; sub?: string; on: boolean; onPick: () => void; onPlay: () => void }) {
  return (
    <Row>
      <button type="button" role="radio" aria-checked={on} onClick={onPick} className="flex flex-1 items-center gap-3 min-w-0 text-left">
        <span className="shrink-0 rounded-full" style={{ width: 20, height: 20, border: on ? "6px solid #2563eb" : "2px solid #cbd5e1", boxSizing: "border-box" }} />
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold">{label}</span>
          {sub && <span className="block text-[12px] dc-muted mt-0.5">{sub}</span>}
        </span>
      </button>
      <button type="button" aria-label={`Play ${label}`} onClick={onPlay} className="shrink-0 h-10 w-10 rounded-full flex items-center justify-center" style={{ background: on ? "#eff6ff" : "#f1f5f9" }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill={on ? "#2563eb" : "#475569"} aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
      </button>
    </Row>
  );
}

function Perm({ label, sub, ok, onAllow, last }: { label: string; sub?: string; ok: boolean; onAllow: () => void; last?: boolean }) {
  return (
    <Row last={last}>
      <span className="shrink-0 h-[22px] w-[22px] rounded-full flex items-center justify-center text-[12px] font-extrabold"
        style={{ background: ok ? "#dcfce7" : "#fee2e2", color: ok ? "#166534" : "#991b1b" }}>{ok ? "✓" : "!"}</span>
      <div className="flex-1 min-w-0">
        <p className="text-[14px] font-semibold">{label}</p>
        {sub && <p className="text-[12px] dc-muted mt-0.5">{sub}</p>}
      </div>
      {!ok && <button type="button" onClick={onAllow} className="shrink-0 h-9 px-4 rounded-lg text-[13px] font-bold text-white" style={{ background: "#2563eb" }}>Allow</button>}
    </Row>
  );
}
