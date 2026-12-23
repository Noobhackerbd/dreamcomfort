import { loadChatbotAdmin } from "./actions";
import { ChatbotAdmin } from "./ChatbotAdmin";
import { getServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // AI calls from the Test and Suggest buttons

export default async function AdminChatbotPage({
  searchParams,
}: {
  searchParams: { tab?: string; fb?: string; fbmsg?: string; c?: string };
}) {
  const [initial, health] = await Promise.all([
    loadChatbotAdmin(),
    getServerSupabase().from("settings").select("value").eq("key", "chatbot_health").maybeSingle().then((r) => (r.data as any)?.value ?? null, () => null),
  ]);
  const wa = health?.whatsapp as { ok: boolean; detail: string; number: string; checkedAt: string } | undefined;
  // Set when Facebook login sends the admin back here (see ./facebook/callback).
  const fb = searchParams.fb ? { status: String(searchParams.fb), message: String(searchParams.fbmsg || "") } : null;
  return (
    <div>
      <h1 className="text-2xl font-bold mb-1">AI Chat Bot</h1>
      <p className="text-sm dc-muted mb-5">
        Answers your Facebook Page messages with AI, trained on your products and replies. Read every chat here and reply by hand whenever you want.
      </p>
      {wa && !wa.ok && (
        <div className="mb-4 rounded-xl border p-3 text-sm" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "#991b1b" }}>
          <p className="font-bold">⚠️ WhatsApp বট এখন মেসেজ পাচ্ছে না</p>
          <p className="mt-0.5">
            {wa.number || "নম্বরটা"} WhatsApp Cloud API থেকে বিচ্ছিন্ন ({wa.detail})। সাধারণত হয় WhatsApp Business অ্যাপ ~২ সপ্তাহ না খুললে, অ্যাপ নতুন ফোনে/আবার রেজিস্টার করলে বা আনইনস্টল করলে।
            আবার চালু করতে Meta-তে নম্বরটা কানেক্ট করুন, অথবা শুধু বটের জন্য আলাদা একটা নম্বর নিন।
          </p>
          <p className="mt-1 text-xs opacity-80">শেষ চেক: {new Date(wa.checkedAt).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}</p>
        </div>
      )}
      <ChatbotAdmin initial={initial} startTab={searchParams.tab === "connect" ? "connect" : undefined} fb={fb} openChat={searchParams.c} />
    </div>
  );
}
