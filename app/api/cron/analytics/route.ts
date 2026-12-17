// app/api/cron/analytics/route.ts — keeps the admin analytics data ready (every 5 minutes).
//  • fills the daily rollups (visitors + pixel events) for any finished day not saved yet
//  • refreshes today's numbers and the cached orders / order lines
// so the Dashboard and Analytics pages only read pre-computed data.
//
// Auth: `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends it) or `?secret=<CRON_SECRET>`.
import { NextRequest, NextResponse } from "next/server";
import { cachedItems, cachedOrders, cachedToday, fillRollups, historyStartMs } from "@/lib/analytics-store";
import { todayDhaka } from "@/lib/analytics";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const bearer = req.headers.get("authorization");
  if (bearer && bearer === `Bearer ${secret}`) return true;
  return req.nextUrl.searchParams.get("secret") === secret;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const t0 = Date.now();
  const hist = historyStartMs();
  const [fill] = await Promise.all([
    fillRollups(35000).catch((e) => ({ error: String(e?.message ?? e) })),
    cachedOrders(hist).then((r) => r.rows.length).catch(() => null),
    cachedItems(hist).then((r) => r.rows.length).catch(() => null),
    cachedToday(todayDhaka()).catch(() => null),
  ]);
  return NextResponse.json({ ok: true, fill, ms: Date.now() - t0 });
}
