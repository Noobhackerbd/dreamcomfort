// lib/order-activity-labels.ts — one line of Bangla for an order_activity row. Pure, client-safe.
const STATUS: Record<string, string> = {
  pending: "Pending", confirmed: "Confirmed", processing: "Processing", shipped: "Shipped",
  delivered: "Delivered", cancelled: "Cancelled", returned: "Returned",
};
const FIELD: Record<string, string> = {
  customer_name: "নাম", customer_phone: "ফোন", customer_email: "ইমেইল", address_line: "ঠিকানা",
  area: "এলাকা", city: "শহর", district: "জেলা", postcode: "পোস্টকোড", notes: "নোট", courier_note: "কুরিয়ার নোট", created_at: "অর্ডারের সময়",
};
const tk = (n: unknown) => `৳${Math.round(Number(n) || 0)}`;

export function describeActivity(action: string, d: any = {}): string {
  switch (action) {
    case "status": return `${STATUS[d.from] ?? d.from ?? "—"} → ${STATUS[d.to] ?? d.to}${d.reason ? ` · কারণ: ${d.reason}` : ""}`;
    case "call": {
      if (d.via === "number") return "নম্বরে চাপ দিয়ে কল করেছে";
      if (d.via === "app") {
        const out: Record<string, string> = { confirmed: "কনফার্ম করেছে", later: "পরে নিবে", callback: "আবার কল দিতে হবে", cancel: "নিবে না" };
        const s = Number(d.seconds) || 0;
        return `ফোনে কথা হয়েছে (${d.dir === "out" ? "আউটগোয়িং" : "ইনকামিং"}, ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}) · ${out[d.outcome] ?? d.outcome ?? ""}${d.note ? ` · ${d.note}` : ""}`;
      }
      return `কল করেছে (${d.count ?? ""} বার)`;
    }
    case "call_reset": return "কলের সংখ্যা শূন্য করেছে";
    case "edit_info": {
      const addr = d.changed?.address_line as [string, string] | undefined;
      if (d.via === "ai_align" && addr) return `ঠিকানা সাজানো হয়েছে: “${addr[0] || "—"}” → “${addr[1]}”`;
      if (d.via === "ai_revert" && addr) return `AI-র আগের ঠিকানা ফেরত: “${addr[1]}”`;
      return `বদলেছে: ${Object.keys(d.changed ?? {}).map((k) => FIELD[k] ?? k).join(", ") || "তথ্য"}`;
    }
    case "edit_items": return Number(d.from_total) !== Number(d.to_total) ? `পণ্য/দাম বদলেছে: ${tk(d.from_total)} → ${tk(d.to_total)}` : "পণ্য বদলেছে";
    case "booked": return d.booked ? `Booked করেছে · ${d.date ?? ""}` : "Booked তুলে দিয়েছে";
    case "courier": return `কুরিয়ার: ${d.courier ?? "—"} ${d.tracking ?? ""}`.trim();
    case "carrybee":
      if (d.resend) return d.ok === false ? `আবার পাঠানো যায়নি${d.error ? " — " + d.error : ""}` : `${d.courier ?? "CarryBee"}-এ আবার পাঠিয়েছে ${d.consignment ?? ""} (আগের ${d.previous ?? "—"})`;
      return d.ok === false ? `${d.courier ?? "CarryBee"}-এ পাঠানো যায়নি${d.error ? " — " + d.error : ""}` : `${d.courier ?? "CarryBee"}-এ পাঠিয়েছে ${d.consignment ?? ""}`.trim();
    case "sms": return "SMS পাঠিয়েছে";
    case "trash": return "ট্র্যাশে ফেলেছে";
    case "restore": return "ট্র্যাশ থেকে ফিরিয়েছে";
    case "created": return `অর্ডার তুলেছে · ${tk(d.total)}`;
    default: return action;
  }
}
