// lib/chat-voice.ts — voice messages: fetch the audio and turn it into text (Gemini), so the
// chat bot can answer what the customer said. Claude can't hear audio; Gemini can (Bangla too).
import "server-only";
import { getGeminiSettings } from "@/lib/settings";

export interface AudioData { mime: string; data: string } // base64

const MAX_BYTES = 12 * 1024 * 1024;
const OK_HOSTS = /(^|\.)(fbsbx\.com|fbcdn\.net|facebook\.com|whatsapp\.net)$/;

/** Download a voice message from Facebook's / WhatsApp's media server. */
export async function fetchAudio(url: string, headers: Record<string, string> = {}): Promise<AudioData | null> {
  try {
    if (!OK_HOSTS.test(new URL(url).hostname)) return null;
    const r = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) return null;
    const mime = (r.headers.get("content-type") || "audio/mp4").split(";")[0].trim().toLowerCase();
    return { mime, data: buf.toString("base64") };
  } catch {
    return null;
  }
}

/** Gemini's names for the formats Messenger / WhatsApp send. */
function geminiMime(m: string): string {
  if (/ogg|opus/.test(m)) return "audio/ogg";
  if (/mpeg|mp3/.test(m)) return "audio/mp3";
  if (/wav/.test(m)) return "audio/wav";
  if (/aac/.test(m)) return "audio/aac";
  if (/mp4|m4a|3gp|video/.test(m)) return "audio/mp4";
  return m.startsWith("audio/") ? m : "audio/mp4";
}

const PROMPT =
  "This is a voice message from a Bangladeshi customer to an online shop (Dream Comfort, pregnancy pillows). " +
  "Write down exactly what the customer says, in Bangla script (English words like price, order, colour may stay in English). " +
  "Do not translate into English, do not summarise, do not add anything. " +
  "If there is no clear speech (silence, noise, music), reply with exactly: [unclear]";

/** The words in a voice message, or null when it can't be understood / no Gemini key. */
export async function transcribeAudio(a: AudioData): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const g = await getGeminiSettings();
  const key = (g.apiKey || "").trim();
  if (!key) return { ok: false, error: "no Gemini key (Admin → Settings)" };
  // The shop's model first; when Google says it is busy (503) or gone (404), the next one.
  // (Tested Dec 29: 3.6-flash was busy, 3.1-flash-lite and 3-flash-preview transcribed
  // Bangla correctly; flash-lite-latest returned "[unclear]".)
  let first = (g.model || "gemini-3.6-flash").trim();
  if (/gemini-(1\.5|2\.0|2\.5)/.test(first)) first = "gemini-3.6-flash";
  const models = Array.from(new Set([first, "gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-flash-latest"]));
  const call = (model: string, mime: string) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mime, data: a.data } }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 600 },
      }),
      signal: AbortSignal.timeout(15_000),
    });
  const started = Date.now();
  let lastError = "Gemini failed";
  for (const model of models) {
    if (Date.now() - started > 22_000) break; // keep the webhook well inside its time limit
    try {
      let mime = geminiMime(a.mime);
      let r = await call(model, mime);
      if (r.status === 400 && mime !== "audio/aac") { mime = "audio/aac"; r = await call(model, mime); } // AAC in an mp4 box
      const j: any = await r.json().catch(() => null);
      if (!r.ok) {
        lastError = `${model}: ${j?.error?.message || r.status}`;
        if ([404, 429, 500, 503].includes(r.status)) continue;
        return { ok: false, error: lastError };
      }
      const text = String(j?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || "").join("") || "").trim();
      if (!text || /^\[?unclear\]?/i.test(text)) return { ok: false, error: "unclear" };
      return { ok: true, text: text.slice(0, 1500) };
    } catch (e: any) {
      lastError = `${model}: ${e?.name === "TimeoutError" ? "took too long" : e?.message || "failed"}`;
    }
  }
  return { ok: false, error: lastError };
}
