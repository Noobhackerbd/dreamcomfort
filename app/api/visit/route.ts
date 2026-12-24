// app/api/visit/route.ts — records one lightweight visitor row per session and
// pings the admin "live-visitors" realtime channel so the dashboard updates
// instantly (no polling). The broadcast is fire-and-forget: it never delays or
// blocks the visitor's request.
//
// Visitor map (supabase-migration-visitor-map.sql): the first call of a session also saves
// where the visitor is (IP + city/region/map point from Vercel's request headers — see
// lib/geo.ts), their device and where they came from, and returns the row id. While the tab
// stays open VisitTracker sends a small "beat" with that id about once a minute (and on every
// page change), which keeps last_seen / last_path / pages current — that is "live now".
import { NextRequest, NextResponse } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { deviceFromUa, geoFromHeaders, isBot } from "@/lib/geo";

export const runtime = "nodejs";

function pingLive() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  // Minimal payload: just a timestamp. Each call is already one unique session
  // (VisitTracker fires once per session), so no visitor id is needed.
  fetch(`${url}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ topic: "live-visitors", event: "visit", payload: { t: Date.now() } }] }),
    keepalive: true,
  }).catch(() => {});
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v: unknown, n: number) => (typeof v === "string" && v ? v.slice(0, n) : null);

type Body = { visitorId?: string; path?: string; id?: string; pages?: number; referrer?: string; source?: string };

export async function POST(req: NextRequest) {
  try {
    const b = (await req.json()) as Body;
    const path = clip(b.path, 300);
    if (path && path.startsWith("/admin")) return NextResponse.json({ ok: true, skipped: true });
    const ua = req.headers.get("user-agent");
    if (isBot(ua)) return NextResponse.json({ ok: true, skipped: true });
    const supabase = getServerSupabase();
    const visitorId = clip(b.visitorId, 64);

    // Beat: the session is still open (or moved to another page).
    if (b.id) {
      if (!UUID.test(b.id)) return NextResponse.json({ ok: false });
      const pages = Math.max(1, Math.min(500, Math.floor(Number(b.pages) || 1)));
      let q = supabase.from("page_visits").update({ last_seen: new Date().toISOString(), last_path: path, pages }).eq("id", b.id);
      q = visitorId ? q.eq("visitor_id", visitorId) : q.is("visitor_id", null);
      await q;
      return NextResponse.json({ ok: true });
    }

    const geo = geoFromHeaders(req.headers);
    const row = {
      visitor_id: visitorId,
      path,
      ...geo,
      device: deviceFromUa(ua),
      source: clip(b.source, 60),
      referrer: clip(b.referrer, 300),
      last_path: path,
      pages: 1,
      last_seen: new Date().toISOString(),
    };
    let { data, error } = await supabase.from("page_visits").insert(row).select("id").single();
    if (error) {
      // Visitor-map columns not added yet — keep counting visits the old way.
      ({ data, error } = await supabase.from("page_visits").insert({ visitor_id: visitorId, path }).select("id").single());
      pingLive();
      return NextResponse.json({ ok: !error });
    }
    pingLive(); // fire-and-forget realtime ping to the admin counter
    return NextResponse.json({ ok: true, id: data?.id ?? null });
  } catch {
    // Never surface an error to the visitor (e.g. table not created yet).
    return NextResponse.json({ ok: false });
  }
}
