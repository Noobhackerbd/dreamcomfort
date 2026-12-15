// app/admin/analytics/page.tsx — owner-only deep analytics.
// The header and range picker show at once; every section streams in on its own (Suspense),
// so slow numbers never hold up the rest. Data loaders: ./data.ts · sections: ./sections.tsx
import { Suspense } from "react";
import { RangeTabs } from "@/components/admin/RangeTabs";
import { resolveRange } from "./data";
import { Skeleton } from "./ui";
import { ScoreSection, HealthSection, KpiSection, DailySection, MonthlySection, FunnelSection, WeekdaySection, BreakdownSection } from "./sections";

export const dynamic = "force-dynamic";
export const metadata = { title: "Analytics" };

export default function AnalyticsPage({ searchParams }: { searchParams?: { range?: string; from?: string; to?: string } }) {
  const r = resolveRange(searchParams);
  const active = r.custom ? "custom" : String(r.rangeDays);
  const label = r.startDay === r.endDay ? r.startDay : `${r.startDay} → ${r.endDay}`;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Analytics</h1>
        <p className="text-[13px] dc-muted mt-0.5">{label} · {r.days} দিন · আগের সমান সময়ের সাথে তুলনা</p>
      </div>
      <RangeTabs active={active} from={searchParams?.from} to={searchParams?.to} basePath="/admin/analytics" tabs={["1", "7", "30", "90"]} />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Suspense fallback={<Skeleton title="আজকের স্কোর" h={200} />}><ScoreSection /></Suspense>
        <Suspense fallback={<Skeleton title="ওয়েবসাইট হেলথ" h={200} />}><HealthSection r={r} /></Suspense>
      </div>
      <Suspense fallback={<Skeleton h={170} />}><KpiSection r={r} /></Suspense>
      <Suspense fallback={<Skeleton title="দিন অনুযায়ী অর্ডার" h={300} />}><DailySection r={r} /></Suspense>
      <Suspense fallback={<Skeleton title="কনভার্শন ফানেল" h={280} />}><FunnelSection r={r} /></Suspense>
      <Suspense fallback={<Skeleton title="মাসিক রিপোর্ট" h={320} />}><MonthlySection r={r} /></Suspense>
      <Suspense fallback={<Skeleton title="সপ্তাহের কোন দিন সেরা" h={260} />}><WeekdaySection r={r} /></Suspense>
      <Suspense fallback={<Skeleton h={300} />}><BreakdownSection r={r} /></Suspense>
    </div>
  );
}
