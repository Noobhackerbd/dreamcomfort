"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/admin/icons";
import { uploadInvoice, removeInvoiceFile, type UploadResult } from "./actions";

const bn = (n: number | string) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

/** Drop or pick one or more courier invoice CSV files. */
export function UploadBox() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);

  async function send(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => /\.csv$/i.test(f.name) || f.type.includes("csv") || f.type === "text/plain");
    if (!list.length) { setResults([{ ok: false, error: "CSV ফাইল দিন (কুরিয়ারের invoice export)।" }]); return; }
    setBusy(true);
    const out: UploadResult[] = [];
    for (const f of list) {
      try { out.push(await uploadInvoice(f.name, await f.text())); }
      catch (e: any) { out.push({ ok: false, file: f.name, error: e?.message || "আপলোড হয়নি" }); }
      setResults([...out]);
    }
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="dc-card p-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files?.length) send(e.dataTransfer.files); }}
        onClick={() => !busy && input.current?.click()}
        role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") input.current?.click(); }}
        className="rounded-xl border-2 border-dashed px-4 py-6 text-center cursor-pointer transition"
        style={{ borderColor: over ? "var(--a-primary, #2563eb)" : "var(--a-border)", background: over ? "var(--a-accent-soft, #eef4ff)" : "transparent" }}
      >
        <Icon name="copy" className="h-6 w-6 mx-auto mb-2" style={{ color: "var(--a-primary, #2563eb)" }} />
        <p className="font-semibold text-sm">{busy ? "চেক হচ্ছে…" : "কুরিয়ারের invoice CSV এখানে ছেড়ে দিন, বা চাপ দিয়ে বাছুন"}</p>
        <p className="text-xs dc-muted mt-1">Pathao (paid invoice) আর CarryBee invoice — একসাথে কয়েকটা দেওয়া যায়। একই ফাইল আবার দিলে দুইবার গোনা হবে না।</p>
        <input ref={input} type="file" accept=".csv,text/csv" multiple hidden onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ""; }} />
      </div>
      {results.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {results.map((r, i) => (
            <li key={i} className="text-[13px] rounded-lg px-3 py-2" style={{ background: r.ok ? "#ecfdf3" : "#fef3f2", color: r.ok ? "#067647" : "#b42318" }}>
              <b>{r.file}</b>{" — "}
              {r.ok
                ? <>{bn(r.lines ?? 0)} লাইন · নতুন {bn(r.added ?? 0)}{r.already ? ` · আগেই ছিল ${bn(r.already)}` : ""}{r.notFound ? ` · সিস্টেমে নেই ${bn(r.notFound)}` : ""} · পেআউট ৳{bn(Math.round(r.payout ?? 0).toLocaleString("en-IN"))}</>
                : r.error}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RemoveFileButton({ file }: { file: string }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!ask) return <button type="button" onClick={() => setAsk(true)} className="dc-act dc-act-sm" title="এই ফাইলের লাইনগুলো মুছুন"><Icon name="trash" className="h-4 w-4" /></button>;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      মুছবেন?
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); await removeInvoiceFile(file); setBusy(false); setAsk(false); router.refresh(); }} className="dc-btn text-xs" style={{ color: "#b42318" }}>হ্যাঁ</button>
      <button type="button" onClick={() => setAsk(false)} className="dc-btn text-xs">না</button>
    </span>
  );
}
