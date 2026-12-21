import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isCrossSiteRequest } from "@/lib/originCheck";
import { isPublicPath, signInHrefFor } from "@/lib/signInGate";

/**
 * Sign-in gate, whole app.
 *
 * Calvin's decision, 2026-09-17: the app requires a signed-in session
 * everywhere. Before this, PlateMaps was browsable signed out — the sign-in
 * forms already existed at `/account` and `/m/account` for whoever chose to
 * use them, but nothing forced the choice. This is what forces it.
 *
 * **This checks cookie presence only, never the database.** Proxy (formerly
 * "middleware" — see `node_modules/next/dist/docs/.../proxy.md`) runs on
 * every matched request and cannot afford a query per request, so it only
 * asks "is there a `platemap_session` cookie at all". A present-but-stale or
 * forged cookie sails through here and is caught two layers deeper: every
 * route already calls `getCurrentUser()` (src/lib/session.ts), and
 * `src/components/RequireSignIn.tsx` bounces the client the moment
 * `/api/auth/me` answers `{ user: null }`. Those two layers are load-bearing,
 * not redundant — do not remove either one on the assumption this file makes
 * them unnecessary.
 *
 * Demo mode (2026-10-24): `OPEN_BROWSING` in src/lib/signInGate.ts opens
 * browsing to everyone; only posting, settings and profiles still redirect
 * here. Flip it to false to restore the everywhere-gate.
 */

/** Excludes `_next/*` at the matcher level; the dot-suffix rule below catches
 *  the rest (favicon, manifest, robots.txt, the maplibre worker, logos). */
export const config = {
  matcher: ["/((?!_next/).*)"],
};

/** Must match `SESSION_COOKIE` in `src/lib/session.ts`. Not imported from
 *  there: that module also imports `next/headers`' `cookies()`, which is for
 *  Server Components and Route Handlers, not Proxy — pulling it in here is
 *  the kind of cross-runtime import the Next docs warn against. */
const SESSION_COOKIE_NAME = "platemap_session";

/** True for a static asset or well-known file — anything whose last path
 *  segment contains a dot (`favicon.ico`, `manifest.webmanifest`,
 *  `logo-192.webp`, the maplibre worker `.mjs`, etc). The matcher above only
 *  excludes `_next/*`; this in-code check covers everything under `public/`
 *  and top-level metadata files that path-to-regexp can't cleanly express
 *  alongside the rest of the rule. */
function isStaticAsset(pathname: string): boolean {
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  return lastSegment.includes(".");
}

/** Phones only — iPads report a Mac user agent and stay on the web version,
 *  which is the point: a tablet has the room for it. */
const PHONE_UA = /\b(iPhone|iPod)\b|Android.+Mobile|Windows Phone/i;

/** Web pages that have a phone twin under /m. Prefix entries cover their
 *  `/[id]` children. Anything not listed (drafts, API) is left alone. */
const PHONE_TWIN_EXACT = new Set([
  "/", "/feed", "/account", "/account/settings", "/post", "/friends",
  "/terms", "/privacy", "/forgot-password", "/reset-password", "/verify-email",
]);
const PHONE_TWIN_PREFIXES = ["/restaurant/", "/u/"];

/** Calvin, 2026-10-24: one version on a phone. A phone opening platemaps.com
 *  (or any shared web link) lands on the /m phone app — the same screens the
 *  iOS app loads — instead of the desktop site squeezed onto a phone.
 *  Desktop keeps the web version. Query string rides along so reset and
 *  verify tokens survive the hop. */
function phoneTwinFor(request: NextRequest): string | null {
  const { pathname } = request.nextUrl;
  if (pathname === "/m" || pathname.startsWith("/m/")) return null;
  const ua = request.headers.get("user-agent") ?? "";
  if (!PHONE_UA.test(ua)) return null;
  const hasTwin =
    PHONE_TWIN_EXACT.has(pathname) ||
    PHONE_TWIN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!hasTwin) return null;
  return pathname === "/" ? "/m" : `/m${pathname}`;
}

/** Calvin, 2026-11-19: the printed Pizza on Pearl flyer's QR code points at
 *  platemaps.com, but the free-slice ticket can only be claimed in the iOS
 *  app. A signed-out iPhone opening the bare domain goes to the App Store
 *  listing instead of the web sign-up.
 *
 *  The QR itself encodes /m/feed — which is also the URL the iOS app boots
 *  on (capacitor.config.ts). The two are told apart by user agent: a real
 *  browser (Safari, Chrome) ends its UA with a `Safari/` token, the app's
 *  WKWebView does not. Sending the app's own signed-out WebView to the App
 *  Store would lock people out of sign-up, so /m/feed and /m redirect only
 *  with that token; the bare root is never requested by the app and
 *  redirects for any iPhone. Every deeper link (shared posts, reset and
 *  verify emails) still opens the phone site. */
const APP_STORE_URL = "https://apps.apple.com/us/app/platemaps/id6808829983";
const IOS_PHONE_UA = /\b(iPhone|iPod)\b/;
const BROWSER_UA = /\bSafari\//;
/** Browsers inside other apps. They drop the `Safari/` token like our own
 *  WebView does, but name themselves — an allowlist, so an unknown WebView is
 *  still treated as possibly ours and left alone. */
const IN_APP_BROWSER_UA =
  /Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|Bytedance|Snapchat|Twitter|LinkedInApp|Pinterest|Line\/|MicroMessenger|GSA\//;
const APP_STORE_BROWSER_PATHS = new Set(["/m", "/m/feed"]);

/** True when the page was opened from outside the site — a QR scan, a typed
 *  address, a tapped link in another app — rather than by moving around
 *  inside it. Safari sends `Sec-Fetch-Site: none` for those; older iOS sends
 *  neither that header nor a Referer. */
function isDirectEntry(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "none";
  return !request.headers.get("referer");
}

function appStoreFor(request: NextRequest): string | null {
  const { pathname } = request.nextUrl;
  const browserOnly = APP_STORE_BROWSER_PATHS.has(pathname);
  if (pathname !== "/" && !browserOnly) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const ua = request.headers.get("user-agent") ?? "";
  if (!IOS_PHONE_UA.test(ua)) return null;
  const isBrowser = BROWSER_UA.test(ua) || IN_APP_BROWSER_UA.test(ua);
  if (request.cookies.has(SESSION_COOKIE_NAME)) {
    // Someone already signed in on the web who scans the flyer: the ticket
    // is still app-only, so the scan goes to the App Store too. Moving
    // around inside the site (sign-in landing on /m/feed, the tab bar) is
    // not a direct entry and keeps working.
    return isBrowser && isDirectEntry(request) ? APP_STORE_URL : null;
  }
  if (browserOnly && !isBrowser) return null;
  return APP_STORE_URL;
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Flood brake for `/api/*`, in memory and per server instance.
 *
 * Most read routes have no per-user limit, and each one costs database compute
 * and a function run. A database-backed counter would double that cost per
 * request, so this one is a plain Map: it is not exact (every instance counts
 * separately, and an idle instance forgets) and it does not have to be. It
 * exists so one address hammering the API is cut off at the door, before any
 * query, at 200 calls a minute — an order of magnitude over real use (a page
 * makes a handful). The spend that can only be capped by the platform is
 * capped there, see probe/COST-GUARD.md.
 */
const API_BURST_PER_MINUTE = 200;
const apiHits = new Map<string, { windowStart: number; count: number }>();

function apiFloodBrake(request: NextRequest): NextResponse | null {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";
  const now = Date.now();
  let entry = apiHits.get(ip);
  if (!entry || now - entry.windowStart >= 60_000) {
    if (apiHits.size > 5000) {
      for (const [key, value] of apiHits) {
        if (now - value.windowStart >= 60_000) apiHits.delete(key);
      }
      if (apiHits.size > 5000) apiHits.clear();
    }
    entry = { windowStart: now, count: 0 };
    apiHits.set(ip, entry);
  }
  entry.count += 1;
  if (entry.count <= API_BURST_PER_MINUTE) return null;
  return NextResponse.json(
    { error: "Too many requests. Slow down." },
    { status: 429, headers: { "Retry-After": "60" } },
  );
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Ahead of the static-asset rule, which waves through any path with a dot.
  if (
    pathname.startsWith("/api/") &&
    WRITE_METHODS.has(request.method) &&
    isCrossSiteRequest(request)
  ) {
    return NextResponse.json({ error: "Bad request." }, { status: 403 });
  }

  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/cron/")) {
    const braked = apiFloodBrake(request);
    if (braked) return braked;
  }

  if (isStaticAsset(pathname)) return NextResponse.next();

  const store = appStoreFor(request);
  if (store) {
    const res = NextResponse.redirect(store, 307);
    res.headers.set("Vary", "User-Agent, Cookie, Sec-Fetch-Site, Referer");
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  const twin = phoneTwinFor(request);
  if (twin) {
    const res = NextResponse.redirect(new URL(twin + search, request.url), 307);
    res.headers.set("Vary", "User-Agent");
    return res;
  }

  if (isPublicPath(pathname)) return NextResponse.next();

  const hasSession = request.cookies.has(SESSION_COOKIE_NAME);
  if (hasSession) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }

  const dest = signInHrefFor(pathname, search);
  return NextResponse.redirect(new URL(dest, request.url), 307);
}
