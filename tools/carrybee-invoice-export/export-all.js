// CarryBee Invoices — সব একসাথে (Dream Comfort)
//
// Adds a button to merchant.carrybee.com → Invoices. It goes through every page of the list,
// presses each invoice's own "Export → CSV" (so CarryBee's page does the signed-in download
// itself — this script never touches your login or token). Each invoice's CSV downloads as
// usual AND is read along the way; when every page is done it also saves ONE combined CSV
// with "Invoice ID" and "Invoice Date" columns added in front of every consignment row.
// Progress is kept in this tab (sessionStorage) while it moves from page to page.
(() => {
  "use strict";
  if (window.__dcInvoiceExport) return;
  window.__dcInvoiceExport = true;

  const KEY = "dcInvoiceExport.v1";
  // "I1012262DC96M" — in the row it runs straight into "Breakdown", so no \b at the end.
  const INVOICE_RE = /I\d{6}[A-Z0-9]{6}/;
  const DATE_RE = /\d{2}-\d{2}-\d{4}/;

  // ---------------------------------------------------------------- catching the page's CSV
  let capturing = false;
  let waiter = null;
  const blobText = new Map();
  const deliver = (text) => { if (waiter) { const w = waiter; waiter = null; w(text); } };

  function decodeDataUrl(href) {
    const comma = href.indexOf(",");
    const meta = href.slice(5, comma);
    const body = href.slice(comma + 1);
    if (/;base64/i.test(meta)) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder("utf-8").decode(bytes);
    }
    try { return decodeURIComponent(body); } catch { return body; }
  }

  const origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (obj) {
    const url = origCreate(obj);
    if (capturing && obj instanceof Blob) blobText.set(url, obj.text());
    return url;
  };

  function grab(a) {
    const href = a.href || a.getAttribute("href") || "";
    if (href.startsWith("blob:") && blobText.has(href)) { blobText.get(href).then(deliver); return true; }
    if (href.startsWith("data:")) { deliver(decodeDataUrl(href)); return true; }
    return false;
  }

  const origClick = HTMLAnchorElement.prototype.click;
  // Read the CSV the page is saving, then let the normal download go ahead.
  HTMLAnchorElement.prototype.click = function () {
    if (capturing && this.hasAttribute("download")) grab(this);
    return origClick.apply(this, arguments);
  };
  const origDispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (ev) {
    if (capturing && this instanceof HTMLAnchorElement && ev && ev.type === "click" && this.hasAttribute("download")) grab(this);
    return origDispatch.apply(this, arguments);
  };
  const origOpen = window.open;
  window.open = function (url) {
    if (capturing && typeof url === "string" && url.startsWith("data:")) deliver(decodeDataUrl(url));
    if (capturing && typeof url === "string" && url.startsWith("blob:") && blobText.has(url)) blobText.get(url).then(deliver);
    return origOpen.apply(this, arguments);
  };

  // ---------------------------------------------------------------- CSV helpers
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = "", q = false;
    text = text.replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.some((x) => x !== "")) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some((x) => x !== "")) rows.push(row);
    return rows;
  }
  const esc = (v) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

  function combine(items) {
    const header = ["Invoice ID", "Invoice Date"];
    const records = [];
    for (const it of items) {
      const rows = parseCsv(it.csv || "");
      if (!rows.length) continue;
      const h = rows[0].map((x) => x.trim());
      for (const col of h) if (!header.includes(col)) header.push(col);
      for (const r of rows.slice(1)) {
        const rec = { "Invoice ID": it.id, "Invoice Date": it.date };
        h.forEach((col, i) => { rec[col] = r[i] ?? ""; });
        records.push(rec);
      }
    }
    return "﻿" + [header.map(esc).join(","), ...records.map((rec) => header.map((col) => esc(rec[col])).join(","))].join("\r\n");
  }

  function saveFile(name, text) {
    const url = origCreate(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a);
    origClick.call(a);
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 2000);
  }

  // ---------------------------------------------------------------- state across pages
  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; } };
  const save = (s) => { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { alertPanel("জায়গা শেষ — এখন পর্যন্ত যা হয়েছে তা নামানো হচ্ছে।"); finish(s); } };
  const clear = () => { try { sessionStorage.removeItem(KEY); } catch {} };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, ms = 20000, step = 250) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(step); }
    return null;
  }
  // The page's menus (Radix) open on pointer events, not on a bare .click().
  function press(el) {
    const o = { bubbles: true, cancelable: true, pointerType: "mouse", button: 0, isPrimary: true };
    el.dispatchEvent(new PointerEvent("pointerdown", o));
    el.dispatchEvent(new PointerEvent("pointerup", o));
    el.click();
  }
  const visible = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const exportButtons = () => Array.from(document.querySelectorAll("button")).filter((b) => b.textContent.trim().startsWith("Export") && visible(b));
  function rowOf(btn) {
    const tr = btn.closest("tr");
    if (tr) return tr;
    let el = btn;
    for (let i = 0; i < 8 && el; i++) { el = el.parentElement; if (el && INVOICE_RE.test(el.textContent) && (el.textContent.match(new RegExp(INVOICE_RE.source, "g")) || []).length === 1) return el; }
    return null;
  }
  const totalInvoices = () => { const m = document.body.innerText.match(/of\s+([\d,]+)/i); return m ? Number(m[1].replace(/,/g, "")) : null; };
  const pageNo = () => Number(new URL(location.href).searchParams.get("page") || "1");
  function gotoPage(n) { const u = new URL(location.href); u.searchParams.set("page", String(n)); location.href = u.toString(); }

  // ---------------------------------------------------------------- panel
  let panel, statusEl, btnStart, btnStop;
  function alertPanel(t) { if (statusEl) statusEl.textContent = t; }
  function makePanel() {
    panel = document.createElement("div");
    panel.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;background:#111827;color:#fff;border-radius:14px;padding:12px 14px;width:300px;font:13px/1.45 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35)";
    panel.innerHTML = '<div style="font-weight:700;margin-bottom:6px">📦 সব ইনভয়েস একসাথে</div><div data-s style="opacity:.85;margin-bottom:8px">এই তারিখের সব পেজের সব ইনভয়েস আলাদা আলাদা নামবে, শেষে সব জোড়া দিয়ে একটা ফাইলও।</div>';
    statusEl = panel.querySelector("[data-s]");
    const row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px";
    btnStart = document.createElement("button");
    btnStart.textContent = "শুরু করুন";
    btnStart.style.cssText = "flex:1;background:#f5c518;color:#111;border:0;border-radius:9px;padding:7px 10px;font-weight:700;cursor:pointer";
    btnStop = document.createElement("button");
    btnStop.textContent = "থামান";
    btnStop.style.cssText = "background:#374151;color:#fff;border:0;border-radius:9px;padding:7px 10px;cursor:pointer;display:none";
    row.append(btnStart, btnStop); panel.append(row);
    document.body.appendChild(panel);
    btnStart.onclick = start;
    btnStop.onclick = () => { const s = load(); if (s) { s.stop = true; save(s); } alertPanel("থামানো হচ্ছে… এখন পর্যন্ত যা হয়েছে নামবে।"); };
  }

  function start() {
    const s = { running: true, total: totalInvoices(), startedAt: Date.now(), items: [], failed: [], done: {}, pagesSeen: 0 };
    save(s);
    if (pageNo() !== 1) gotoPage(1);
    else if (!running) { running = true; run().finally(() => { running = false; }); }
  }

  function finish(s) {
    clear();
    const ok = s.items.length;
    if (ok) {
      const u = new URL(location.href);
      const a = u.searchParams.get("dateRange.startDate") || "start", b = u.searchParams.get("dateRange.endDate") || "end";
      saveFile(`carrybee-invoices_${a}_${b}_${ok}টা.csv`, combine(s.items));
    }
    alertPanel(`শেষ ✓ ${ok}টা ইনভয়েস নামানো হয়েছে, আর সব জোড়া দিয়ে একটা ফাইলও${s.failed.length ? ` · ${s.failed.length}টা হয়নি: ${s.failed.join(", ")}` : ""}.`);
    btnStart.style.display = ""; btnStop.style.display = "none"; btnStart.textContent = "আবার শুরু";
  }

  async function run() {
    let s = load();
    if (!s || !s.running) return;
    btnStart.style.display = "none"; btnStop.style.display = "";
    const buttons = await waitFor(() => { const b = exportButtons(); return b.length ? b : null; }, 25000);
    if (!buttons) { finish(s); return; }
    s.pagesSeen++; save(s);

    for (let i = 0; i < exportButtons().length; i++) {
      s = load();
      if (!s || s.stop) { finish(s || { items: [], failed: [] }); return; }
      const btn = exportButtons()[i];
      const row = rowOf(btn);
      const firstCell = row && row.children[0] ? row.children[0].textContent : row ? row.textContent : "";
      const id = (firstCell.match(INVOICE_RE) || [])[0] || null;
      if (!id || s.done[id]) continue;
      const date = row && row.children[1] ? (row.children[1].textContent.match(DATE_RE) || [""])[0] : row ? (row.textContent.match(DATE_RE) || [""])[0] : "";
      alertPanel(`পেজ ${pageNo()} · ${id} (${s.items.length + 1}${s.total ? "/" + s.total : ""})`);

      capturing = true;
      const got = new Promise((res) => { waiter = res; setTimeout(() => res(null), 25000); });
      press(btn);
      const csvItem = await waitFor(() => Array.from(document.querySelectorAll('[role="menuitem"]'))
        .find((el) => el.textContent.trim() === "CSV" && visible(el)), 6000, 150);
      if (csvItem) press(csvItem);
      const csv = csvItem ? await got : null;
      capturing = false; waiter = null;
      if (btn.getAttribute("aria-expanded") === "true") (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await sleep(300);

      s = load() || s;
      s.done[id] = true;
      if (csv && csv.trim()) s.items.push({ id, date, csv });
      else s.failed.push(id);
      save(s);
    }

    s = load();
    if (!s) return;
    const perPage = Math.max(1, exportButtons().length);
    const lastPage = s.total ? Math.ceil(s.total / perPage) : pageNo() + 1;
    if (!s.stop && pageNo() < lastPage && s.pagesSeen < 200) gotoPage(pageNo() + 1);
    else finish(s);
  }

  // ---------------------------------------------------------------- boot
  // CarryBee is a single-page app: Invoices is often opened from the menu without a page load,
  // and the page can redraw <body> after loading. So keep checking: on the Invoices page the
  // panel is (re)attached; elsewhere it is hidden.
  const onInvoices = () => /\/businesses\/[^/]+\/invoices/.test(location.pathname);
  let running = false;
  function tick() {
    if (!document.body) return;
    if (!panel) makePanel();
    if (onInvoices()) {
      if (!document.body.contains(panel)) document.body.appendChild(panel);
      panel.style.display = "";
      const s = load();
      if (s && s.running && !running) { running = true; run().finally(() => { running = false; }); }
    } else if (panel) {
      panel.style.display = "none";
    }
  }
  setInterval(tick, 1000);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tick); else tick();
})();
