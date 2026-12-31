"use server";
// app/admin/risk/actions.ts — Admin → রিটার্ন ঝুঁকি: the switches and "learn again now".
import { requireAdmin } from "@/lib/admin-auth";
import { saveSetting } from "@/lib/settings";
import { trainRiskModel } from "@/lib/order-risk-train";
import { DEFAULT_RISK_SETTINGS, type RiskSettings } from "@/lib/order-risk";
import { revalidatePath } from "next/cache";

export async function saveRiskSettings(input: Partial<RiskSettings>) {
  await requireAdmin();
  const pct = (v: unknown, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(0.9, Math.max(0.1, n)) : d; };
  const bkash = String(input.bkash ?? "").replace(/\D/g, "").slice(-11);
  if (input.smsOn && !/^01\d{9}$/.test(bkash)) return { ok: false as const, error: "bKash নম্বর ঠিক নেই (01XXXXXXXXX)।" };
  const text = String(input.smsText ?? DEFAULT_RISK_SETTINGS.smsText).trim().slice(0, 320) || DEFAULT_RISK_SETTINGS.smsText;
  const v: RiskSettings = {
    smsOn: !!input.smsOn, smsAbove: pct(input.smsAbove, 0.3), bkash,
    advance: Math.max(0, Math.min(2000, Math.round(Number(input.advance) || 0))), smsText: text,
    suppressOn: !!input.suppressOn, suppressAbove: pct(input.suppressAbove, 0.3),
  };
  await saveSetting("order_risk", v);
  revalidatePath("/admin/risk");
  return { ok: true as const };
}

export async function retrainRiskNow() {
  await requireAdmin();
  try {
    const r = await trainRiskModel();
    revalidatePath("/admin/risk");
    revalidatePath("/admin/orders");
    return r;
  } catch (e: any) {
    return { ok: false, saved: false, message: e?.message || "Failed." };
  }
}
