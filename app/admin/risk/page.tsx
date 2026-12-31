// app/admin/risk/page.tsx — Admin → রিটার্ন ঝুঁকি: how well the return-risk estimate works,
// what it looks at, and the two things it can do on its own (advance SMS, ad gate).
import { requireAdmin } from "@/lib/admin-auth";
import { getRiskModel, getRiskModelStats, getRiskSettings, getSmsConfigSafe } from "./data";
import { RiskAdmin } from "./RiskAdmin";
import { FEATURES } from "@/lib/order-risk";

export const dynamic = "force-dynamic";

// The first fit (31 Dec 2026), tested on 941 orders from 15 Nov – 24 Dec it never saw.
const FIRST_STATS = {
  fittedAt: "2026-12-31", n: 2948, testN: 941, testFrom: "2026-11-15", testTo: "2026-12-24", auc: 0.718,
  tiers: [
    { tier: "safe", n: 382, predicted: 0.058, actual: 0.076 },
    { tier: "normal", n: 273, predicted: 0.104, actual: 0.132 },
    { tier: "caution", n: 182, predicted: 0.193, actual: 0.269 },
    { tier: "risky", n: 104, predicted: 0.377, actual: 0.423 },
  ],
};

export default async function RiskPage() {
  await requireAdmin();
  const [model, stats, settings, sms] = await Promise.all([getRiskModel(), getRiskModelStats(), getRiskSettings(), getSmsConfigSafe()]);
  const signs = Object.keys(FEATURES)
    .filter((k) => model.w[k] != null)
    .map((k) => ({ key: k, label: FEATURES[k], w: model.w[k] }))
    .sort((a, b) => b.w - a.w);
  return <RiskAdmin stats={stats?.tiers ? stats : FIRST_STATS} signs={signs} settings={settings} smsOn={sms} hiProducts={model.hiProducts.length} />;
}
