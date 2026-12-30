// lib/chat-engine.ts — what happens with a customer's message, for every channel
// (Facebook Messenger, WhatsApp): store it, ask the AI, act on its signal, send, log.
// Each channel only supplies how to send (ChatChannel); the rules live here once.
import "server-only";
import { getServerSupabase } from "@/lib/supabase/server";
import {
  aiReply, extractProductCards, extractPriceTag, extractOrderTag, extractNoMatchTag, extractGreetTag,
  extractMatchTag, extractConfirmTag, extractItemsTag, extractMaterialTag, extractFabricTag, extractBargainTag, extractHumanTag, pricePhotos, messengerText, personalize, usePriceReply, useGreetReply, useBargainReply, isPriceOffer, lowestProductPrice,
  isPriceAsk, offerAmount, extractPhotosTag, BARGAIN_FINAL_TEXT_DEFAULT,
  type ChatTurn, type ChatImage, type ChatbotSettings, type ProductCard,
} from "@/lib/chatbot";
import { withPhotos, splitPhotos } from "@/lib/chat-media";
import { transcribeAudio, type AudioData } from "@/lib/chat-voice";
import { parseConfirmDetails, createChatOrder, orderWhileAiPaused, addToChatOrder, agreedPriceFor, bdMobile, phonesIn, DISCOUNT_NOTE_PREFIX } from "@/lib/chat-orders";

export interface SendResult { ok: boolean; mid?: string; error?: string; code?: number }

export interface ChatChannel {
  name: "messenger" | "whatsapp";
  sendText(to: string, text: string): Promise<SendResult>;
  /** Several photos together (Messenger: one message, shown as a grid; WhatsApp: one by one, shown as an album). */
  sendImages(to: string, urls: string[]): Promise<SendResult>;
  /** Product photos with name + price under each. */
  sendCards(to: string, cards: ProductCard[]): Promise<SendResult>;
  typing?(to: string, mid: string | null): void;
}

export async function getOrCreateConversation(key: string, loadProfile: () => Promise<{ name: string | null; avatar: string | null }>) {
  const db = getServerSupabase();
  const { data: found } = await db.from("chat_conversations").select("*").eq("psid", key).maybeSingle();
  if (found) {
    // No name yet (Facebook refused before)? Try again — the name decides আপু / ভাইয়া.
    if (!(found as any).name) {
      const p = await loadProfile().catch(() => ({ name: null, avatar: null }));
      if (p.name) {
        await db.from("chat_conversations").update({ name: p.name, ...(p.avatar ? { avatar: p.avatar } : {}) }).eq("id", (found as any).id);
        return { ...(found as any), name: p.name, avatar: p.avatar ?? (found as any).avatar };
      }
    }
    return found as any;
  }
  const profile = await loadProfile();
  const { data: created, error } = await db
    .from("chat_conversations")
    .insert({ psid: key, name: profile.name, avatar: profile.avatar })
    .select("*")
    .single();
  if (error) {
    // Two messages arrived together and the other request created it first.
    const { data: again } = await db.from("chat_conversations").select("*").eq("psid", key).maybeSingle();
    return (again as any) ?? null;
  }
  return created as any;
}

/** What the inbox stores for product cards we sent: a short list (+ the photos). */
function cardsSummary(cards: { name: string; price: string }[]): string {
  return ["🛍️ পণ্যের ছবি ও দাম পাঠানো হয়েছে:", ...cards.map((c) => `• ${c.name}${c.price ? ` — ${c.price}` : ""}`)].join("\n");
}

/** What the inbox (and the AI's memory) says about photos we sent: numbered names, so
 *  "the 3rd one" can be understood later. */
function photoCaption(pics: { name: string }[]): string {
  const named = pics.filter((p) => p.name);
  return named.length
    ? ["🖼️ পণ্যের ছবি পাঠানো হয়েছে:", ...named.map((p, i) => `${i + 1}. ${p.name}`)].join("\n")
    : "🖼️ পণ্যের ছবি";
}

/** The ready-made first message of click-to-chat ads, in the ways customers' phones send it. */
export function isAdOpener(text: string): boolean {
  const t = String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  return /\bi get (more )?(info|information|details)\b/.test(t) ||
    /^(more )?(info|information|details)( please| plz| pls)?[?.!]*$/.test(t) ||
    /^(hello|hi)?[!,. ]*i('m| am) interested in (this|your)/.test(t) ||
    /আরও তথ্য পেতে পারি|আরো তথ্য পেতে পারি/.test(t);
}

/** Only emoji (and spaces / punctuation) — "😍", "👍👍", "❤️ 🥰", "🙂!" — no words or digits. */
export function isEmojiOnly(text: string): boolean {
  const t = String(text || "").trim();
  if (!t || !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(t)) return false;
  // Remove emoji, their joiners / variation selectors / skin tones, then spaces and punctuation.
  const rest = t
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{E0020}-\u{E007F}\u200d\ufe0f\ufe0e\u20e3]/gu, "")
    .replace(/[\s\p{P}\p{S}]/gu, "");
  return rest.length === 0;
}

const namedCount = (s: ChatbotSettings) => s.products.filter((p) => p.name.trim()).length;
const freeDelivery = (s: ChatbotSettings) => !Number(s.confirmReply?.shippingInside) && !Number(s.confirmReply?.shippingOutside);

/** A saved reply, made comparable: no ম্যাম / স্যার / আপু / ভাইয়া, no spaces, emoji or punctuation. */
function core(text: string): string {
  return String(text || "")
    .replace(/(?:আপু|ভাইয়া|ভাইয়া|ভাই|ম্যাডাম|ম্যাম|স্যার)/gu, "")
    .replace(/[\s\p{P}\p{S}\p{Extended_Pictographic}\u200d\ufe0f]/gu, "");
}
/** Was this saved reply already sent in these messages? (compares its start) */
export function sentBefore(texts: string[], saved: string): boolean {
  const key = core(saved).slice(0, 30);
  return key.length >= 10 && texts.some((t) => core(t).includes(key));
}

/** Put the customer's own number into the AI's [[CONFIRM]] JSON when the AI's copy isn't one
 *  of the numbers the customer typed (newest wins). Pure — unit-tested. */
export function withCustomerPhone(json: string | null, customerTexts: string[]): string | null {
  if (!json) return json;
  const typed = customerTexts.flatMap((t) => phonesIn(t));
  if (!typed.length) return json;
  try {
    const j = JSON.parse(json);
    const ai = bdMobile(String(j?.phone || ""));
    if (ai && typed.includes(ai)) return json;
    j.phone = typed[typed.length - 1];
    return JSON.stringify(j);
  } catch {
    return json;
  }
}

/** "Order details incomplete" → ask for just what's missing (from the AI's [[CONFIRM]] JSON). */
export function missingDetailsAsk(json: string | null): string {
  let j: any = {};
  try { j = json ? JSON.parse(json) : {}; } catch { j = {}; }
  const miss: string[] = [];
  if (!String(j?.name || "").trim()) miss.push("নাম");
  if (!String(j?.address || "").trim()) miss.push("সম্পূর্ণ ঠিকানা (জেলা, থানা, এলাকা)");
  if (!bdMobile(String(j?.phone || ""))) miss.push(String(j?.phone || "").trim() ? "সঠিক ১১ ডিজিটের মোবাইল নম্বর (01…)" : "মোবাইল নম্বর");
  if (!miss.length) miss.push("নাম, সম্পূর্ণ ঠিকানা আর মোবাইল নম্বর");
  return `ধন্যবাদ ম্যাম! 😊 অর্ডারটি কনফার্ম করতে আপনার ${miss.join(" আর ")} দিন।`;
}

export interface IncomingMessage {
  conv: any;                 // the chat_conversations row
  to: string;                // the id to send replies to (Messenger PSID / WhatsApp number)
  text: string;              // stored text (with [img] lines for photos)
  baseText: string;          // the text without photo lines
  mid: string | null;        // the channel's message id (dedupes retries)
  photoUrls: string[];       // photos in this message (for the inbox)
  loadPhotos: () => Promise<ChatImage[]>; // the photos as data, for the AI
  isPlainText: boolean;      // text or button (not a sticker / file / voice)
  isSticker?: boolean;       // a sticker or the 👍 (like) button
  loadAudio?: () => Promise<AudioData | null>; // a voice message
  fromAd?: boolean;          // came from a click-to-WhatsApp / click-to-Messenger ad
}

const LIKE_NUDGE = "ধন্যবাদ ম্যাম 😊 পছন্দ হলে অর্ডার করতে আপনার নাম, সম্পূর্ণ ঠিকানা আর মোবাইল নম্বর দিন।";
const LIKE_THANKS = "ধন্যবাদ ম্যাম ❤️";

/**
 * The customer sent 👍, a sticker or only emoji. Many chats from ads start like this.
 *  - nothing about the product sent yet → the saved hello (once) + the price message with photos
 *  - price already sent → "like it? send name, address, phone" (once), afterwards just thanks
 *  - order already made → thanks
 * Never answers a like with another reply twice in a row (no 👍 ping-pong).
 */
async function reactToLike(s: ChatbotSettings, ch: ChatChannel, conv: any, to: string, mid: string | null) {
  const db = getServerSupabase();
  const { data } = await db.from("chat_messages").select("sender, text")
    .eq("conversation_id", conv.id).eq("direction", "out")
    .order("created_at", { ascending: false }).limit(40);
  const all = ((data ?? []) as { sender: string; text: string }[]).map((r) => String(r.text || ""));
  const said = all.filter((t) => !/^(🧾|⚠️|🙋|💸|🤖)/.test(t));
  const gender = conv.gender === "F" || conv.gender === "M" ? conv.gender : "U";
  const say = (t: string) => messengerText(personalize(t, gender));
  if (said[0] && (sentBefore([said[0]], LIKE_NUDGE) || core(said[0]) === core(LIKE_THANKS))) return;

  const send = async (body: string) => {
    const r = await ch.sendText(to, body);
    if (!r.ok) { console.error(`[${ch.name}] like reply failed:`, r.error); return false; }
    await db.from("chat_messages").insert({ conversation_id: conv.id, direction: "out", sender: "ai", text: body, mid: r.mid ?? null });
    await db.from("chat_conversations").update({ last_message: body.split("\n")[0].slice(0, 200), last_message_at: new Date().toISOString() }).eq("id", conv.id);
    return true;
  };

  const ordered = all.some((t) => t.startsWith("🧾")) || (useConfirmReplyText(s) && sentBefore(said, s.confirmReply.text));
  const priceSent = usePriceReply(s) && sentBefore(said, s.priceReply.text);
  ch.typing?.(to, mid);
  if (ordered) { await send(say(LIKE_THANKS)); return; }
  if (priceSent) { await send(say(sentBefore(said, LIKE_NUDGE) ? LIKE_THANKS : LIKE_NUDGE)); return; }

  if (useGreetReply(s) && !sentBefore(said, s.greetReply.text)) await send(say(s.greetReply.text));
  if (!usePriceReply(s)) return;
  const pics = pricePhotos(s);
  if (pics.length) {
    const shown = await ch.sendImages(to, pics.map((p) => p.url));
    if (shown.ok) {
      await db.from("chat_messages").insert({
        conversation_id: conv.id, direction: "out", sender: "ai",
        text: withPhotos(photoCaption(pics), pics.map((p) => p.url)), mid: shown.mid ?? null,
      });
    } else console.error(`[${ch.name}] price picture failed:`, shown.error);
  }
  await send(say(s.priceReply.text));
}
const useConfirmReplyText = (s: ChatbotSettings) => !!s.confirmReply?.text?.trim();

/**
 * A chat where the AI is paused gets it back when nobody from the shop has written there for
 * `aiResumeHours` (the person who took over is done, or never answered the hand-over).
 * Chats paused for a negative comment stay with you. Leaves a 🤖 note in the inbox.
 */
async function resumeAiIfIdle(s: ChatbotSettings, conv: any): Promise<boolean> {
  const hours = Number(s.aiResumeHours ?? 3);
  if (!(hours > 0)) return false;
  const db = getServerSupabase();
  const { data } = await db.from("chat_messages").select("sender, text, created_at")
    .eq("conversation_id", conv.id).eq("direction", "out")
    .order("created_at", { ascending: false }).limit(40);
  const outs = (data ?? []) as { sender: string; text: string; created_at: string }[];
  const week = Date.now() - 7 * 86400000;
  if (outs.some((m) => /^🙋 নেগেটিভ/.test(m.text || "") && Date.parse(m.created_at) > week)) return false;
  const person = outs.find((m) => m.sender === "admin" && !/^(🧾|⚠️|🙋|💸|🤖)/.test(m.text || ""));
  const handOver = outs.find((m) => /^🙋/.test(m.text || ""));
  // No trace of who paused it (turned off in the inbox): count from their previous message.
  const since = person?.created_at ?? handOver?.created_at ?? conv.last_customer_at ?? null;
  if (since && Date.now() - Date.parse(since) < hours * 3600000) return false;
  await db.from("chat_conversations").update({ ai_enabled: true }).eq("id", conv.id);
  await db.from("chat_messages").insert({
    conversation_id: conv.id, direction: "out", sender: "admin", mid: null,
    text: `🤖 AI আবার চালু হলো — ${hours} ঘণ্টার বেশি দোকান থেকে কেউ উত্তর দেয়নি। (কাস্টমারকে পাঠানো হয়নি)`,
  });
  return true;
}

/** Store a customer's message and, if the AI is on for this chat, answer it. */
export async function handleCustomerMessage(s: ChatbotSettings, ch: ChatChannel, m: IncomingMessage) {
  const db = getServerSupabase();
  const { conv, to, text, mid, photoUrls, loadPhotos, fromAd, isSticker, loadAudio } = m;
  let { baseText, isPlainText } = m;

  // Customer message. A duplicate mid means Facebook is retrying — already handled.
  const { data: inserted, error: insErr } = await db.from("chat_messages").insert({
    conversation_id: conv.id, direction: "in", sender: "customer", text, mid,
  }).select("id").maybeSingle();
  if (insErr) return;

  const now = new Date().toISOString();
  await db.from("chat_conversations").update({
    last_message: baseText.slice(0, 200),
    last_message_at: now,
    last_customer_at: now,
    unread: (conv.unread ?? 0) + 1,
  }).eq("id", conv.id);
  // The customer wrote back: follow-ups start again from the first one. (Separate update —
  // harmless if supabase-migration-chat-followup.sql hasn't been run yet.)
  await db.from("chat_conversations").update({ followup_step: 0 }).eq("id", conv.id);

  // AI paused in this chat (someone replied by hand, or the AI handed it over) and nobody
  // from the shop has answered for a while → the AI takes the chat again.
  if (!conv.ai_enabled && s.autoReply && Number(s.aiResumeHours ?? 3) > 0) {
    if (await resumeAiIfIdle(s, conv).catch(() => false)) conv.ai_enabled = true;
  }

  // Voice message → text (Gemini), shown in the inbox and answered like a typed message.
  if (loadAudio && s.voiceReply !== false) {
    const audio = await loadAudio().catch(() => null);
    const heard = audio ? await transcribeAudio(audio) : ({ ok: false, error: "could not download the voice message" } as const);
    if (heard.ok) {
      baseText = heard.text;
      isPlainText = true;
      if (inserted?.id) await db.from("chat_messages").update({ text: `🎤 ভয়েস মেসেজ: ${heard.text}` }).eq("id", (inserted as any).id);
      await db.from("chat_conversations").update({ last_message: `🎤 ${heard.text}`.slice(0, 200) }).eq("id", conv.id);
    } else {
      console.error(`[${ch.name}] voice message not understood:`, heard.error);
      if (s.autoReply && conv.ai_enabled) {
        const g = conv.gender === "F" || conv.gender === "M" ? conv.gender : "U";
        const ask = messengerText(personalize("ম্যাম, ভয়েস মেসেজটা ঠিকমতো শুনতে পারিনি 🙏 একটু লিখে জানাবেন?", g));
        const r = await ch.sendText(to, ask);
        if (r.ok) await db.from("chat_messages").insert({ conversation_id: conv.id, direction: "out", sender: "ai", text: ask, mid: r.mid ?? null });
      }
      return;
    }
  }

  // 👍, a sticker or only emoji ("❤️", "😍") → answered without the AI (see reactToLike).
  if (s.autoReply && conv.ai_enabled && !photoUrls.length && (isSticker || (isPlainText && isEmojiOnly(baseText)))) {
    await reactToLike(s, ch, conv, to, mid).catch((e) => console.error(`[${ch.name}] like reply failed:`, e?.message || e));
    return;
  }

  // Videos, voice and files wait for a human. Photos go to the AI (if on).
  const aiCanRead = isPlainText || (photoUrls.length > 0 && s.photoMatch !== false);
  if (!s.autoReply || !conv.ai_enabled || !aiCanRead) {
    // The AI won't answer (someone is replying by hand, or the bot is off) — but if the
    // customer has just sent their name, address and phone, still add the order.
    if (isPlainText && baseText.trim()) {
      const r = await orderWhileAiPaused(s, conv, baseText).catch((e) => `error: ${e?.message || e}`);
      if (r === "created" || r === "failed" || r.startsWith("error")) console.log(`[${ch.name}] order while AI paused:`, r);
    }
    return;
  }

  ch.typing?.(to, mid);

  const { data: rows } = await db
    .from("chat_messages")
    .select("direction, text")
    .eq("conversation_id", conv.id)
    .order("created_at", { ascending: false })
    .limit(12);
  // Notes left for you in the inbox (order created / failed) are not part of the chat.
  const history: ChatTurn[] = (rows ?? []).reverse().filter((r: any) => !/^(🧾|⚠️|🙋|💸|🤖)/.test(r.text || "")).map((r: any) => ({
    role: r.direction === "in" ? "customer" : "shop",
    text: splitPhotos(r.text).text,
  }));

  // Attach this message's photos to the newest customer turn.
  if (photoUrls.length) {
    const imgs = await loadPhotos();
    const lastCustomer = [...history].reverse().find((t) => t.role === "customer");
    if (imgs.length && lastCustomer) lastCustomer.images = imgs;
    if (!imgs.length && !isPlainText) {
      console.error(`[${ch.name}] could not download the customer's photo`);
      return; // left for a human
    }
  }

  let ai = await aiReply(history, s, conv.name);
  if (ai.seen) console.log(`[${ch.name}] photo check:`, ai.seen);
  // Remember আপু / ভাইয়া for this chat (follow-ups are sent without asking the AI again).
  if (ai.gender && ai.gender !== conv.gender) await db.from("chat_conversations").update({ gender: ai.gender }).eq("id", conv.id);

  // A customer who tapped one of your ads opens the chat with the ad's ready-made message
  // ("Can I get more info on this?"). As the FIRST message of a chat, that is a price
  // question: send the saved price reply. (The AI call above only decides আপু / ভাইয়া.)
  const firstMessage = history.filter((t) => t.role === "customer").length <= 1;
  if (firstMessage && usePriceReply(s) && (fromAd || isAdOpener(baseText))) {
    ai = { ...ai, ok: true, reply: "[[PRICE]]" };
  } else if (!photoUrls.length && useBargainReply(s) && isPriceOffer(baseText, lowestProductPrice(s))) {
    // "900", "৮৫০ দিবো" — a lower price offer gets the saved "price is fixed" reply, every time
    // (never handed to you, never the AI's own wording).
    ai = { ...ai, ok: true, reply: "[[BARGAIN]]" };
  } else if (!photoUrls.length && usePriceReply(s) && isPriceAsk(baseText)) {
    // "Pp", "pp koto", "price?", "দাম কত" — always the saved price reply.
    ai = { ...ai, ok: true, reply: "[[PRICE]]" };
  } else if (!photoUrls.length && isEmojiOnly(baseText) && useGreetReply(s)) {
    // A chat that opens with only an emoji ("😍", "👍", "❤️") is a hello: send the saved
    // greeting. Checked against the whole chat, not just the last 12 messages.
    const { count } = await db.from("chat_messages").select("id", { count: "exact", head: true })
      .eq("conversation_id", conv.id).eq("direction", "in");
    if ((count ?? 0) <= 1) ai = { ...ai, ok: true, reply: "[[GREET]]" };
  }
  if (!ai.ok || !ai.reply) {
    console.error(`[${ch.name}] AI reply failed:`, ai.error);
    // Leave it unanswered for you rather than send something wrong — but say so in the inbox,
    // so a silent chat is never a mystery.
    await db.from("chat_messages").insert({
      conversation_id: conv.id, direction: "out", sender: "admin", mid: null,
      text: `⚠️ AI উত্তর দিতে পারেনি (${String(ai.error || "AI error").slice(0, 120)}) — আপনি উত্তর দিন। (কাস্টমারকে পাঠানো হয়নি)`,
    });
    return;
  }

  const usage = {
    input_tokens: (ai.usage?.input ?? 0) + (ai.usage?.cacheWrite ?? 0) + (ai.usage?.cacheRead ?? 0),
    output_tokens: ai.usage?.output ?? 0,
    cost_usd: ai.costUsd ?? 0,
  };

  // [[GREET]] → saved greeting; [[MATCH]] → saved "yes, we have it" for a matching photo.
  // [[HUMAN]] → the AI doesn't know. Say nothing, pause the AI in this chat and leave a
  // note so you answer it yourself (turn AI back on from the inbox when done).
  const hu = extractHumanTag(ai.reply, s);
  if (hu.human) {
    await db.from("chat_messages").insert({
      conversation_id: conv.id, direction: "out", sender: "admin", mid: null, ...usage,
      text: "🙋 AI এই প্রশ্নের উত্তর জানে না — কিছু পাঠায়নি। আপনি উত্তর দিন। এই চ্যাটে AI বন্ধ করা হলো। (কাস্টমারকে পাঠানো হয়নি)",
    });
    await db.from("chat_conversations").update({ ai_enabled: false }).eq("id", conv.id);
    return;
  }

  const shopSaid = history.filter((t) => t.role === "shop").map((t) => t.text);
  const sendSaved = async (body: string, logUsage = true) => {
    const sent = await ch.sendText(to, body);
    if (!sent.ok) {
      console.error(`[${ch.name}] saved reply failed:`, sent.error);
      return false;
    }
    await db.from("chat_messages").insert({
      conversation_id: conv.id, direction: "out", sender: "ai", text: body, mid: sent.mid ?? null, ...(logUsage ? usage : {}),
    });
    await db.from("chat_conversations").update({
      last_message: body.split("\n")[0].slice(0, 200),
      last_message_at: new Date().toISOString(),
    }).eq("id", conv.id);
    return true;
  };
  const note = (text: string) =>
    db.from("chat_messages").insert({ conversation_id: conv.id, direction: "out", sender: "admin", text, mid: null });
  const say = (t: string) => messengerText(personalize(t, ai.gender));

  let gr = extractGreetTag(hu.text, s);
  // Greeted already in this chat? Don't say hello twice — ask what they need instead.
  if (gr.greet && sentBefore(shopSaid, s.greetReply.text)) {
    gr = { text: "জি ম্যাম, বলুন কীভাবে সাহায্য করতে পারি? 😊", greet: false };
  }
  const mt = extractMatchTag(gr.text, s);
  const cf = extractConfirmTag(mt.text, s);
  const it = extractItemsTag(cf.text, s);
  const ma = extractMaterialTag(it.text, s);
  const fb = extractFabricTag(ma.text, s);
  const bg = extractBargainTag(fb.text, s);

  // [[CONFIRM {…}]] → make the order FIRST; the thank-you goes only when it is really saved.
  if (cf.confirm) {
    // The mobile number is taken from what the customer actually typed (Bangla digits
    // "০১৭…", "+880", spaces) — the AI sometimes copies Bangla digits wrong.
    const d = parseConfirmDetails(withCustomerPhone(cf.json, history.filter((t) => t.role === "customer").map((t) => t.text)));
    if (!d) { await sendSaved(say(missingDetailsAsk(cf.json))); return; }
    if (s.confirmReply.createOrder === false) { await sendSaved(say(s.confirmReply.text)); return; }
    const res = await createChatOrder(s, d, conv.name, (await agreedPriceFor(conv.id)) || undefined);
    if (res.ok && res.duplicate) {
      // They wrote again after ordering (often the colour) → add it to that order, short reply.
      const added = await addToChatOrder(res.orderId, d).catch(() => false);
      await sendSaved(say(d.color
        ? `জি ম্যাম, ${d.color} কালারটি আপনার অর্ডারে নোট করে নিলাম ✅`
        : "জি ম্যাম, আপনার অর্ডারটি আমাদের কাছে আছে ✅ আমাদের টিম কল করে কনফার্ম করে কুরিয়ারে পাঠিয়ে দেবে।"));
      await note(`🧾 এই নম্বরে আগেই অর্ডার আছে: ${res.orderNumber} · ৳${res.total}${added ? " — কাস্টমারের নতুন কালার/নোট অর্ডারে যোগ করা হলো" : ""} — Admin → Orders (কাস্টমারকে পাঠানো হয়নি)`);
      return;
    }
    if (!res.ok) {
      console.error(`[${ch.name}] chat order failed:`, res.error);
      await sendSaved(say("ধন্যবাদ ম্যাম, আপনার তথ্য পেয়েছি ✅ আমাদের টিম কিছুক্ষণের মধ্যে আপনার অর্ডারটি কনফার্ম করে দেবে।"));
      await note(`⚠️ অর্ডার তৈরি হয়নি: ${res.error}. নিজে অর্ডার তুলুন। (কাস্টমারকে পাঠানো হয়নি)`);
      return;
    }
    if (!(await sendSaved(say(s.confirmReply.text)))) return;
    await note(`🧾 অর্ডার তৈরি হয়েছে: ${res.orderNumber} · ৳${res.total} — Admin → Orders (কাস্টমারকে পাঠানো হয়নি)`);
    // No colour chosen yet (and there is more than one) → ask, so nobody has to chase it.
    if (!d.color && namedCount(s) > 1) await sendSaved(say("ম্যাম, কোন কালারটি নিবেন জানাবেন? ছবি থেকে বেছে বললেই অর্ডারে নোট করে নেব 😊"), false);
    return;
  }

  // [[BARGAIN]] → first time: "the price is fixed". Again: the last price (if one is set).
  // After that: "can't go lower than that". The offer is noted in the chat so the order
  // is made at that price.
  if (bg.bargain && !(gr.greet || mt.match || it.items || ma.material || fb.fabric)) {
    const br = s.bargainReply;
    const normal = Number(s.confirmReply?.productPrice) || lowestProductPrice(s);
    const fp = Math.floor(Number(br.finalPrice) || 0);
    let body = br.text;
    let offered = 0;
    if (fp > 0 && fp < normal) {
      const { data: past } = await db.from("chat_messages").select("sender, text")
        .eq("conversation_id", conv.id).eq("direction", "out")
        .order("created_at", { ascending: false }).limit(60);
      const outs = (past ?? []) as { sender: string; text: string }[];
      const alreadyOffered = outs.some((m) => m.sender === "admin" && String(m.text || "").startsWith("💸"));
      const held = sentBefore(outs.filter((m) => m.sender === "ai").map((m) => m.text), br.text);
      const offer = offerAmount(baseText);
      if (alreadyOffered) {
        body = `দুঃখিত ম্যাম, ৳${fp}-এর নিচে দেওয়া সম্ভব হচ্ছে না 🙏 এই দামে নিতে চাইলে আপনার নাম, সম্পূর্ণ ঠিকানা আর মোবাইল নম্বর দিন — অর্ডার কনফার্ম করে দিচ্ছি 😊`;
      } else if (held || (offer >= fp && offer < normal)) {
        offered = offer >= fp && offer < normal ? offer : fp;
        body = (br.finalText?.trim() || BARGAIN_FINAL_TEXT_DEFAULT).replace(/\{price\}/g, String(offered));
      }
    }
    if (!(await sendSaved(say(body)))) return;
    if (offered) await note(`${DISCOUNT_NOTE_PREFIX}${offered} — এই চ্যাটের অর্ডার এই দামে উঠবে (কাস্টমারকে পাঠানো হয়নি)`);
    return;
  }

  if (gr.greet || mt.match || it.items || ma.material || fb.fabric) {
    const saved = gr.greet ? s.greetReply.text : mt.match ? s.matchReply.text : it.items ? s.itemsReply.text : ma.material ? s.materialReply.text : s.fabricReply.text;
    await sendSaved(say(saved));
    return;
  }

  // [[NOMATCH:n]] → saved "we don't have that one" message, then the similar product's photo
  // (or the price picture when nothing is similar).
  const nm = extractNoMatchTag(bg.text, s);
  if (nm.noMatch) {
    const body = messengerText(personalize(s.noMatchReply.text, ai.gender));
    const sentNm = await ch.sendText(to, body);
    if (!sentNm.ok) {
      console.error(`[${ch.name}] no-match text failed:`, sentNm.error);
      return;
    }
    await db.from("chat_messages").insert({
      conversation_id: conv.id, direction: "out", sender: "ai", text: body, mid: sentNm.mid ?? null, ...usage,
    });
    // All our colours (not just the closest one) — then they can pick right away.
    const all = pricePhotos(s);
    const pics = all.length > 1 || !nm.similar ? all : [{ url: nm.similar.image, name: nm.similar.name }];
    if (pics.length) {
      const shown = await ch.sendImages(to, pics.map((p) => p.url));
      if (shown.ok) {
        await db.from("chat_messages").insert({
          conversation_id: conv.id, direction: "out", sender: "ai",
          text: withPhotos(pics.length === 1 && nm.similar ? `🖼️ ${nm.similar.name}${nm.similar.price ? ` — ${nm.similar.price}` : ""}` : photoCaption(pics), pics.map((p) => p.url)),
          mid: shown.mid ?? null,
        });
      } else {
        console.error(`[${ch.name}] similar product photo failed:`, shown.error);
      }
    }
    await db.from("chat_conversations").update({
      last_message: body.split("\n")[0].slice(0, 200),
      last_message_at: new Date().toISOString(),
    }).eq("id", conv.id);
    return;
  }

  // [[PRICE]] → the shop's saved price message: one picture of all products, then the text.
  const priceTag = extractPriceTag(nm.text, s);
  if (priceTag.price) {
    const pr = s.priceReply;
    let costLogged = false;
    const pics = pricePhotos(s);
    if (pics.length) {
      const pic = await ch.sendImages(to, pics.map((p) => p.url));
      if (pic.ok) {
        await db.from("chat_messages").insert({
          conversation_id: conv.id, direction: "out", sender: "ai",
          text: withPhotos(photoCaption(pics), pics.map((p) => p.url)), mid: pic.mid ?? null, ...usage,
        });
        costLogged = true;
      } else {
        console.error(`[${ch.name}] price picture failed:`, pic.error);
      }
    }
    // Price already told in this chat → just the photos and one short line, not the whole message again.
    const body = sentBefore(shopSaid, pr.text)
      ? say(`এগুলোই আমাদের সব কালার 👆 সেটের দাম ৳${Number(s.confirmReply?.productPrice) || lowestProductPrice(s)}${freeDelivery(s) ? ", সারা দেশে ফ্রি হোম ডেলিভারি" : ""}। কোন কালারটি পছন্দ, ম্যাম? 😊`)
      : messengerText(personalize(pr.text, ai.gender));
    const sentPrice = await ch.sendText(to, body);
    if (!sentPrice.ok) {
      console.error(`[${ch.name}] price text failed:`, sentPrice.error);
      return;
    }
    await db.from("chat_messages").insert({
      conversation_id: conv.id, direction: "out", sender: "ai", text: body, mid: sentPrice.mid ?? null,
      ...(costLogged ? {} : usage),
    });
    await db.from("chat_conversations").update({
      last_message: body.split("\n")[0].slice(0, 200),
      last_message_at: new Date().toISOString(),
    }).eq("id", conv.id);
    return;
  }

  // [[ORDER]] → the shop's saved order form, exactly as written.
  const orderTag = extractOrderTag(priceTag.text, s);
  if (orderTag.order) {
    const form = messengerText(personalize(s.orderReply.text, ai.gender));
    const sentForm = await ch.sendText(to, form);
    if (!sentForm.ok) {
      console.error(`[${ch.name}] order form failed:`, sentForm.error);
      return;
    }
    await db.from("chat_messages").insert({
      conversation_id: conv.id, direction: "out", sender: "ai", text: form, mid: sentForm.mid ?? null, ...usage,
    });
    await db.from("chat_conversations").update({
      last_message: form.split("\n")[0].slice(0, 200),
      last_message_at: new Date().toISOString(),
    }).eq("id", conv.id);
    return;
  }

  // [[SHOW:…]] in the reply → product photos with prices after the text.
  const ph = extractPhotosTag(orderTag.text);
  const { text: replyText, cards } = extractProductCards(ph.text, s);
  const allPics = ph.photos ? pricePhotos(s) : [];
  const out = personalize(replyText, ai.gender) || (cards.length ? "আমাদের পণ্যগুলোর ছবি আর দাম নিচে দিলাম 👇" : allPics.length ? "আমাদের সব কালারের ছবি দিলাম 👇" : "");
  if (!out) return;

  const sent = await ch.sendText(to, out);
  if (!sent.ok) {
    console.error(`[${ch.name}] send failed:`, sent.error);
    return;
  }
  await db.from("chat_messages").insert({
    conversation_id: conv.id, direction: "out", sender: "ai", text: out, mid: sent.mid ?? null, ...usage,
  });
  let last = out;

  if (allPics.length) {
    const shown = await ch.sendImages(to, allPics.map((p) => p.url));
    if (shown.ok) {
      await db.from("chat_messages").insert({
        conversation_id: conv.id, direction: "out", sender: "ai",
        text: withPhotos(photoCaption(allPics), allPics.map((p) => p.url)), mid: shown.mid ?? null,
      });
    } else {
      console.error(`[${ch.name}] colour photos failed:`, shown.error);
    }
  }

  if (cards.length) {
    const shown = await ch.sendCards(to, cards);
    if (shown.ok) {
      last = cardsSummary(cards);
      await db.from("chat_messages").insert({
        conversation_id: conv.id, direction: "out", sender: "ai",
        text: withPhotos(last, cards.map((c) => c.image)), mid: shown.mid ?? null,
      });
    } else {
      console.error(`[${ch.name}] product photos failed:`, shown.error);
    }
  }
  await db.from("chat_conversations").update({
    last_message: last.split("\n")[0].slice(0, 200),
    last_message_at: new Date().toISOString(),
  }).eq("id", conv.id);
}
