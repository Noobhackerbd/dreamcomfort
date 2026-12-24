// lib/geo.ts — where a website visitor is, from the request alone.
//
// Vercel adds the visitor's approximate location to every request as headers
// (x-vercel-ip-city, -country-region, -country, -latitude, -longitude), so no outside
// IP-lookup service is needed. It is city-level only (never a house address), and mobile
// data in Bangladesh often shows up as Dhaka. Used by the visitor map (/admin/visitors)
// and to save where each website order came from (order_geo).
import "server-only";

export type Geo = {
  ip: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
};

function dec(v: string | null): string | null {
  if (!v) return null;
  try { return decodeURIComponent(v).trim().slice(0, 80) || null; } catch { return v.slice(0, 80); }
}

function num(v: string | null, max: number): number | null {
  const n = v == null ? NaN : Number(v);
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null;
}

export function clientIp(h: Headers): string | null {
  const fwd = h.get("x-forwarded-for");
  const ip = (fwd ? fwd.split(",")[0] : h.get("x-real-ip") || "").trim();
  return ip ? ip.slice(0, 64) : null;
}

// Vercel sends the region as an ISO 3166-2 code; Bangladesh's divisions are letters.
const BD_DIVISIONS: Record<string, string> = {
  A: "Barishal Division", B: "Chattogram Division", C: "Dhaka Division", D: "Khulna Division",
  E: "Rajshahi Division", F: "Rangpur Division", G: "Sylhet Division", H: "Mymensingh Division",
};

export function geoFromHeaders(h: Headers): Geo {
  const country = dec(h.get("x-vercel-ip-country"));
  const rc = dec(h.get("x-vercel-ip-country-region"));
  return {
    ip: clientIp(h),
    city: dec(h.get("x-vercel-ip-city")),
    region: rc && country === "BD" ? BD_DIVISIONS[rc.toUpperCase()] ?? rc : rc,
    country,
    lat: num(h.get("x-vercel-ip-latitude"), 90),
    lng: num(h.get("x-vercel-ip-longitude"), 180),
  };
}

/** "Android · Facebook app", "iPhone · Safari", "Windows · Chrome" … */
export function deviceFromUa(ua: string | null): string | null {
  if (!ua) return null;
  const os = /iPhone|iPad/i.test(ua) ? (/iPad/i.test(ua) ? "iPad" : "iPhone")
    : /Android/i.test(ua) ? "Android"
    : /Windows/i.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/i.test(ua) ? "Mac"
    : /Linux/i.test(ua) ? "Linux" : "Other";
  const br = /FBAN|FBAV|FB_IAB/i.test(ua) ? "Facebook app"
    : /Instagram/i.test(ua) ? "Instagram app"
    : /TikTok|musical_ly|BytedanceWebview/i.test(ua) ? "TikTok app"
    : /SamsungBrowser/i.test(ua) ? "Samsung"
    : /OPR\/|Opera/i.test(ua) ? "Opera"
    : /Edg\//i.test(ua) ? "Edge"
    : /UCBrowser/i.test(ua) ? "UC"
    : /Chrome|CriOS/i.test(ua) ? "Chrome"
    : /Safari/i.test(ua) ? "Safari"
    : /Firefox|FxiOS/i.test(ua) ? "Firefox" : "Browser";
  return `${os} · ${br}`;
}

export function isBot(ua: string | null): boolean {
  return !ua || /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|preview|headless|lighthouse|pagespeed|curl|wget|python|axios|node-fetch/i.test(ua);
}
