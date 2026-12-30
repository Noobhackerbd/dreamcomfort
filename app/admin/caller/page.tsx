// app/admin/caller/page.tsx — the card the DC Admin phone app floats over a call.
// Opened by the app only (in its call overlay), with ?phone=…&mode=ring|ended|noanswer.
// No order for the number → the card closes itself; nothing is shown.
import { callerData } from "./data";
import { CallerCard, CloseNow } from "./CallerCard";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export default async function CallerPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireStaff();
  let phone = String(searchParams.phone || "");
  // "Show a test popup" in the app: the newest order's customer.
  if (phone === "test") {
    const { data } = await getServerSupabase().from("orders").select("customer_phone").is("deleted_at", null).order("created_at", { ascending: false }).limit(1);
    phone = String((data as any)?.[0]?.customer_phone || "");
  }
  const data = await callerData(phone);
  if (!data) return <CloseNow />;
  const mode = searchParams.mode === "ended" || searchParams.mode === "noanswer" ? searchParams.mode : "ring";
  return (
    <CallerCard
      data={data}
      mode={mode}
      dir={searchParams.dir === "out" ? "out" : "in"}
      seconds={Math.max(0, Number(searchParams.sec) || 0)}
    />
  );
}
