import type { NextRequest } from "next/server";
import { searchFeedPosts, FEED_SEARCH_MAX_CHARS, type FeedSearchScope } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { resolvePostRefs } from "@/lib/discover";
import { rankFeedSearch } from "@/lib/feedSearchRank";
import { cachedJson } from "@/lib/httpCache";
import { parseFeedSort } from "@/lib/feedSort";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/loginThrottle";
import { limitOrReject } from "@/lib/rateLimit";
import type { Coords } from "@/lib/geo";
import { parseMarket } from "@/lib/market";

/** Most ranked results sent back. */
const RESULT_LIMIT = 60;

/**
 * Feed search over every post, not the rolling window. `?q=` is the term and
 * `?scope=discover|friends|saved` is the tab it is searched within (saved and
 * friends need a signed-in viewer and answer empty otherwise). Same audience,
 * block and photo rules as the feed each scope mirrors — see searchFeedPosts.
 * Answers the feed shape (`posts`, `places`, `nextCursor: null`) so the
 * existing cards render unchanged. `?sort=new|trending` (the feed's switch,
 * default new) orders results within two relevance bands: strong
 * name/dish/neighborhood/cuisine matches first, then author/caption/comment/
 * typo matches. See rankFeedSearch. `?market=` is the city, as on the feeds
 * (saved spans every city). GET reads and needs no limiter; POST (Nearby) carries coordinates and is limited.
 */
async function searchFeed(req: NextRequest, here: Coords | null) {
  const user = await getCurrentUser();
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, FEED_SEARCH_MAX_CHARS);
  const raw = req.nextUrl.searchParams.get("scope");
  const scope: FeedSearchScope = raw === "friends" || raw === "saved" ? raw : "discover";
  if (!q) return { posts: [], places: {}, nextCursor: null };

  const sort = parseFeedSort(req.nextUrl.searchParams.get("sort"));
  const found = await searchFeedPosts(user?.id ?? null, q, scope, undefined, here, parseMarket(req.nextUrl.searchParams.get("market")));
  const { posts, places } = await resolvePostRefs(found, true);
  const ranked = rankFeedSearch(posts, places, q, sort).slice(0, RESULT_LIMIT);
  return { posts: ranked, places, nextCursor: null };
}

export async function GET(req: NextRequest) {
  return cachedJson(req, await searchFeed(req, null), { scope: "private" });
}

/**
 * The Nearby filter on a search: same query params as GET, plus the viewer's
 * position as `{ coords: { lat, lng } }` in the body - coordinates never go in
 * a URL (see api/posts/discover/route.ts, whose limiter and validation this
 * copies). Never cached: the answer depends on exactly where the viewer is.
 */
export async function POST(req: NextRequest) {
  const limited = await limitOrReject({
    scope: "feed-nearby:ip",
    key: clientIp(req),
    max: 240,
    windowMinutes: 10,
  });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  }

  const { coords } = (body ?? {}) as { coords?: unknown };
  const position =
    typeof coords === "object" && coords !== null
      ? (coords as { lat?: unknown; lng?: unknown })
      : null;
  const lat = Number(position?.lat);
  const lng = Number(position?.lng);
  const here: Coords | null =
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
      ? { lat, lng }
      : null;

  return NextResponse.json(await searchFeed(req, here));
}
