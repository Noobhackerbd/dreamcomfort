"use client";

// app/admin/chatbot/WhatsAppSignup.tsx — "Connect with Facebook" for WhatsApp (Embedded Signup).
//
// Opens Meta's signup popup with the WhatsApp Business app option, so the number keeps
// working in the phone app while the bot answers too (coexistence). The popup posts the
// chosen WhatsApp account / number to this window; FB.login returns a one-time code that
// the server swaps for the business's token (finishWhatsAppSignup).
import { useEffect, useRef, useState } from "react";
import { finishWhatsAppSignup, saveWaEsConfig } from "./actions";

declare global {
  interface Window { FB?: any; fbAsyncInit?: () => void }
}

const SDK_VERSION = "v23.0";
type Session = { wabaId?: string; phoneNumberId?: string; event?: string; step?: string; error?: string };
type Result = Awaited<ReturnType<typeof finishWhatsAppSignup>>;

function loadSdk(appId: string): Promise<any> {
  return new Promise((resolve, reject) => {
    if (window.FB) { resolve(window.FB); return; }
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: SDK_VERSION });
      resolve(window.FB);
    };
    if (!document.getElementById("facebook-jssdk")) {
      const sc = document.createElement("script");
      sc.id = "facebook-jssdk";
      sc.src = "https://connect.facebook.net/en_US/sdk.js";
      sc.async = true; sc.defer = true; sc.crossOrigin = "anonymous";
      sc.onerror = () => reject(new Error("Could not load Facebook's script (ad blocker?)."));
      document.body.appendChild(sc);
    }
  });
}

export default function WhatsAppSignup({ appId, configId: initialConfig, onDone }: {
  appId: string; configId: string; onDone: (r: Extract<Result, { ok: true }>) => void;
}) {
  const [configId, setConfigId] = useState(initialConfig);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const session = useRef<Session>({});

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      let host = "";
      try { host = new URL(e.origin).hostname; } catch { return; }
      if (host !== "facebook.com" && !host.endsWith(".facebook.com")) return;
      let d: any = e.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch { return; } }
      if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
      const x = d.data || {};
      session.current = {
        event: String(d.event || ""),
        wabaId: x.waba_id ? String(x.waba_id) : session.current.wabaId,
        phoneNumberId: x.phone_number_id ? String(x.phone_number_id) : session.current.phoneNumberId,
        step: x.current_step ? String(x.current_step) : undefined,
        error: x.error_message ? String(x.error_message) : undefined,
      };
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  async function start() {
    setNote(null);
    const id = configId.replace(/\D/g, "");
    if (!id) { setNote({ ok: false, text: "Paste the Embedded Signup configuration ID first." }); return; }
    if (id !== initialConfig) await saveWaEsConfig(id);
    setBusy(true);
    session.current = {};
    let FB: any;
    try { FB = await loadSdk(appId); } catch (e: any) { setBusy(false); setNote({ ok: false, text: e.message }); return; }
    FB.login((resp: any) => {
      const code = resp?.authResponse?.code;
      if (!code) {
        setBusy(false);
        const s = session.current;
        setNote({ ok: false, text: s.error ? `Facebook: ${s.error}` : s.step ? `Stopped at step "${s.step}". Nothing was changed.` : "The popup was closed. Nothing was changed." });
        return;
      }
      // The popup's message with the account id can arrive just after the code.
      const finish = (tries: number) => {
        const s = session.current;
        if (!s.wabaId && tries > 0) { setTimeout(() => finish(tries - 1), 500); return; }
        finishWhatsAppSignup({ code, wabaId: s.wabaId, phoneNumberId: s.phoneNumberId }).then((r) => {
          setBusy(false);
          if (!r.ok) { setNote({ ok: false, text: r.error }); return; }
          setNote(r.warnings.length
            ? { ok: false, text: "Connected, but some steps need a look:\n• " + r.warnings.join("\n• ") }
            : { ok: true, text: "WhatsApp connected ✓ The phone app keeps working. Message the number from another phone to try the bot." });
          onDone(r);
        }).catch((e) => { setBusy(false); setNote({ ok: false, text: e?.message || "Failed." }); });
      };
      finish(6);
    }, {
      config_id: id,
      response_type: "code",
      override_default_response_type: true,
      // Exactly as App Dashboard → WhatsApp → Embedded Signup Builder generates it (ES v4).
      extras: { version: "v4", featureType: "whatsapp_business_app_onboarding" },
    });
  }

  return (
    <div className="mb-4 rounded-xl border p-3" style={{ borderColor: "rgba(37,211,102,.45)", background: "rgba(37,211,102,.06)" }}>
      <p className="text-sm font-semibold">Connect your WhatsApp Business app number</p>
      <p className="mt-0.5 text-xs dc-muted">
        You keep replying from the WhatsApp Business app on your phone; the bot answers the same chats. Log in with the Facebook account that manages the number, choose
        <b> &quot;Connect your existing WhatsApp Business app&quot;</b>, then scan the QR code / confirm on the phone.
      </p>
      {note && (
        <p className="mt-2 rounded-lg px-3 py-2 text-sm whitespace-pre-wrap"
          style={{ background: note.ok ? "rgba(22,163,74,.1)" : "rgba(220,38,38,.08)", color: note.ok ? "var(--a-ok)" : "rgb(185,28,28)" }}>
          {note.text}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="min-w-[12rem] flex-1">
          <label htmlFor="wa-es-config" className="block text-xs font-medium dc-muted mb-1">Embedded Signup configuration ID</label>
          <input id="wa-es-config" inputMode="numeric" value={configId} onChange={(e) => setConfigId(e.target.value)} className="dc-input font-mono" placeholder="from Facebook Login for Business → Configurations" />
        </div>
        <button type="button" onClick={start} disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 font-semibold text-white disabled:opacity-60" style={{ background: "#1877F2" }}>
          {busy ? "Waiting for Facebook…" : "Continue with Facebook"}
        </button>
      </div>
    </div>
  );
}
