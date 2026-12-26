"use client";

// Order card → IP chip → this popup: only that order's location on the map (where the order was
// placed from, by its IP — Vercel's estimate, usually the city, not the house).
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

export type IpGeo = { ip: string | null; city: string | null; region: string | null; country: string | null; lat: number | null; lng: number | null };

export default function IpLocationPopup({ geo, orderNumber, onClose }: { geo: IpGeo; orderNumber: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const hasPoint = geo.lat != null && geo.lng != null && Number.isFinite(geo.lat) && Number.isFinite(geo.lng);
  const place = [geo.city, geo.region, geo.country].filter(Boolean).join(", ");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!hasPoint) return;
    let map: any = null;
    let alive = true;
    (async () => {
      const L = (await import("leaflet")).default;
      if (!alive || !box.current) return;
      const at: [number, number] = [geo.lat!, geo.lng!];
      map = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: true }).setView(at, 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      // The IP location is only accurate to the area → a soft circle, plus a dot in the middle.
      L.circle(at, { radius: 4000, color: "#2563eb", weight: 1.5, fillColor: "#2563eb", fillOpacity: 0.12 }).addTo(map);
      L.circleMarker(at, { radius: 7, color: "#fff", weight: 2, fillColor: "#2563eb", fillOpacity: 1 }).addTo(map);
      setTimeout(() => map && map.invalidateSize(), 50);
    })();
    return () => { alive = false; if (map) map.remove(); };
  }, [hasPoint, geo.lat, geo.lng]);

  return (
    <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="dc-card w-full max-w-lg overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 p-4 pb-3">
          <div className="min-w-0">
            <h3 className="font-bold text-base">{orderNumber} — কোথা থেকে অর্ডার</h3>
            <p className="text-sm mt-0.5" style={{ color: "var(--a-muted, #475467)" }}>
              {place || "এলাকা জানা যায়নি"}
              {geo.ip && <span className="ml-1 font-mono text-xs" style={{ color: "var(--a-faint, #667085)" }}>· IP {geo.ip}</span>}
            </p>
          </div>
          <button type="button" onClick={onClose} className="dc-act dc-act-sm shrink-0" aria-label="বন্ধ করুন">✕</button>
        </div>
        {hasPoint ? (
          <div ref={box} style={{ height: 320, width: "100%" }} />
        ) : (
          <p className="px-4 pb-4 text-sm" style={{ color: "var(--a-faint, #667085)" }}>এই অর্ডারের ম্যাপে দেখানোর মতো লোকেশন সেভ হয়নি।</p>
        )}
        <p className="px-4 py-2.5 text-[11.5px]" style={{ color: "var(--a-faint, #667085)" }}>
          IP থেকে আনুমানিক এলাকা — সাধারণত শহর/জেলা পর্যন্ত ঠিক থাকে, বাসার ঠিকানা না। মোবাইল ডাটায় কাছের বড় শহর দেখাতে পারে।
        </p>
      </div>
    </div>
  );
}
