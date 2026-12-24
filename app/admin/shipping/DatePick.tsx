"use client";
// Pick a day → open the shipped list for that day.
import { useRouter } from "next/navigation";

export function DatePick({ value, max, base }: { value: string; max: string; base: string }) {
  const router = useRouter();
  return (
    <input type="date" value={value} max={max} aria-label="তারিখ"
      className="dc-input !py-1 !px-2 text-[13px] w-[9.5rem]"
      onChange={(e) => { const v = e.target.value; if (!v) return; const u = new URL(base, location.origin); if (v === max) u.searchParams.delete("d"); else u.searchParams.set("d", v); router.push(u.pathname + u.search); }} />
  );
}
