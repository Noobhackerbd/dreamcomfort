// app/api/cron/order-risk/route.ts — every 30 minutes: the advance-payment SMS for high-risk
// orders (lib/order-risk-sms.ts); once a month (or ?retrain=1): re-fit the return-risk model
// on the latest finished orders (lib/order-risk-train.ts).
// Auth: `Authorization: Bearer <CRON_SECRET>` (Vercel Cron) or `?secret=<CRON_SECRET>`.
import { NextRequest, NextResponse } from "next/server";
import { sweepRiskSms } from "@/lib/order-risk-sms";
import { trainRiskModel } from "@/lib/order-risk-train";
import { getRiskModelStats } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  if (req.headers.get("authorization") === `Bearer ${secret}`) return true;
  return req.nextUrl.searchParams.get("secret") === secret;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const out: Record<string, unknown> = {};
  try { out.sms = await sweepRiskSms(); } catch (e: any) { out.sms = { error: e?.message || String(e) }; }
  try {
    const stats = await getRiskModelStats();
    const last = Date.parse(stats?.checkedAt || stats?.fittedAt || "") || 0;
    if (req.nextUrl.searchParams.get("retrain") === "1" || Date.now() - last > 30 * 864e5) out.train = await trainRiskModel();
  } catch (e: any) { out.train = { error: e?.message || String(e) }; }
  return NextResponse.json({ ok: true, ...out });
}
