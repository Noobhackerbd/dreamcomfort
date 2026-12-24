"use client";

// Leaflet map for Admin → Visitor map. One circle per city: blue = visitors (size by count,
// darker ring while someone is live), green = orders placed from there. Basemap
// (the normal OpenStreetMap map, in its own colours). Loaded only in the browser.
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { Place } from "./data";

const BD_CENTER: [number, number] = [23.7, 90.35];

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

export default function VisitorMap({ places, mode }: { places: Place[]; mode: "visitors" | "orders" }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const layer = useRef<any>(null);
  const fitted = useRef(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const L = (await import("leaflet")).default;
      if (!alive || !box.current) return;
      if (!map.current) {
        map.current = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView(BD_CENTER, 7);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map.current);
        map.current.on("click", () => map.current.scrollWheelZoom.enable());
      }
      layer.current?.remove();
      layer.current = L.layerGroup().addTo(map.current);
      const pts = places.filter((p) => p.lat != null && p.lng != null && (mode === "orders" ? p.orders : p.visitors || p.orders));
      const max = Math.max(1, ...pts.map((p) => (mode === "orders" ? p.orders : p.visitors)));
      for (const p of pts) {
        const n = mode === "orders" ? p.orders : p.visitors;
        const r = 6 + Math.sqrt(n / max) * 26;
        const orderish = mode === "orders";
        const c = L.circleMarker([p.lat!, p.lng!], {
          radius: n ? r : 6,
          color: orderish ? "#067647" : p.live ? "#1d4ed8" : "#2563eb",
          weight: p.live && !orderish ? 3 : 1.5,
          fillColor: orderish ? "#12b76a" : "#2563eb",
          fillOpacity: orderish ? 0.35 : 0.22,
        }).addTo(layer.current);
        if (!orderish && p.orders) {
          L.circleMarker([p.lat!, p.lng!], { radius: 4, color: "#fff", weight: 1.5, fillColor: "#12b76a", fillOpacity: 1 }).addTo(layer.current);
        }
        const conv = p.visitors ? Math.round((p.orders / p.visitors) * 1000) / 10 : 0;
        c.bindPopup(
          `<div style="font:13px/1.45 'Plus Jakarta Sans','Hind Siliguri',system-ui,sans-serif;min-width:150px">` +
            `<b style="font-size:14px">${esc(p.name)}</b>${p.sub ? `<div style="color:#667085;font-size:12px">${esc(p.sub)}</div>` : ""}` +
            `<div style="margin-top:6px">ভিজিটর: <b>${p.visitors}</b>${p.live ? ` · <span style="color:#1d4ed8;font-weight:700">লাইভ ${p.live}</span>` : ""}</div>` +
            `<div>অর্ডার: <b>${p.orders}</b>${p.visitors && p.orders ? ` · ${conv}%` : ""}</div></div>`
        );
        c.bindTooltip(`${p.name} · ${n}`, { direction: "top", offset: [0, -4] });
      }
      if (!fitted.current && pts.length) {
        fitted.current = true;
        const b = L.latLngBounds(pts.map((p) => [p.lat!, p.lng!] as [number, number]));
        map.current.fitBounds(b.pad(0.25), { maxZoom: 9 });
      }
    })();
    return () => { alive = false; };
  }, [places, mode]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  return (
    <>
      <div ref={box} className="w-full rounded-xl overflow-hidden" style={{ height: "min(62vh, 520px)", background: "#f2f4f7", zIndex: 0 }} aria-label="ভিজিটর ম্যাপ" role="region" />
    </>
  );
}
