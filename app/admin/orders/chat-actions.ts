"use server";

// app/admin/orders/chat-actions.ts — the Messenger / WhatsApp chat behind an order,
// for the chat pop-up on order cards. Found by the inbox note that names the order
// ("🧾 অর্ডার তৈরি হয়েছে: DC-…"), else by the customer's phone number in the chat.
import { getServerSupabase } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/admin-auth";
import { splitPhotos } from "@/lib/chat-media";

export type OrderChatMessage = { id: string; from: "customer" | "ai" | "admin" | "note"; text: string; photos: string[]; at: string };
export type OrderChat =
  | { ok: true; found: false }
  | { ok: true; found: true; conversationId: string; name: string | null; avatar: string | null; messages: OrderChatMessage[]; matchedBy: "order" | "phone" }
  | { ok: false; error: string };

const BN = "০১২৩৪৫৬৭৮৯";
const toBn = (d: string) => d.replace(/\d/g, (c) => BN[Number(c)]);

export async function getOrderChat(orderId: string): Promise<OrderChat> {
  await requireStaff();
  const db = getServerSupabase();
  const { data: order } = await db.from("orders").select("order_number, customer_phone").eq("id", orderId).maybeSingle();
  if (!order) return { ok: false, error: "অর্ডার পাওয়া যায়নি।" };

  let conversationId: string | null = null;
  let matchedBy: "order" | "phone" = "order";
  // 1) The inbox note written when the chat created this order.
  const byNote = await db.from("chat_messages").select("conversation_id")
    .eq("sender", "admin").ilike("text", `%${order.order_number}%`)
    .order("created_at", { ascending: false }).limit(1);
  if (!byNote.error && byNote.data?.[0]) conversationId = byNote.data[0].conversation_id as string;

  // 2) A chat where the customer wrote this phone number (English or Bangla digits).
  if (!conversationId) {
    const core = String(order.customer_phone || "").replace(/\D/g, "").slice(-10);
    if (core.length === 10) {
      const byPhone = await db.from("chat_messages").select("conversation_id")
        .eq("direction", "in").or(`text.ilike.*${core}*,text.ilike.*${toBn(core)}*`)
        .order("created_at", { ascending: false }).limit(1);
      if (!byPhone.error && byPhone.data?.[0]) { conversationId = byPhone.data[0].conversation_id as string; matchedBy = "phone"; }
    }
  }
  if (!conversationId) return { ok: true, found: false };

  const [{ data: conv }, { data: rows, error }] = await Promise.all([
    db.from("chat_conversations").select("id, name, avatar").eq("id", conversationId).maybeSingle(),
    db.from("chat_messages").select("id, direction, sender, text, created_at")
      .eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(120),
  ]);
  if (error) return { ok: false, error: error.message };
  const messages: OrderChatMessage[] = (rows ?? []).reverse().map((m: any) => {
    const { text, photos } = splitPhotos(m.text || "");
    const note = m.sender === "admin" && /^(🧾|⚠️ অর্ডার|🙋)/.test(m.text || "");
    return { id: m.id, from: note ? "note" : m.direction === "in" ? "customer" : m.sender === "ai" ? "ai" : "admin", text, photos, at: m.created_at };
  });
  return { ok: true, found: true, conversationId, name: (conv as any)?.name ?? null, avatar: (conv as any)?.avatar ?? null, messages, matchedBy };
}
