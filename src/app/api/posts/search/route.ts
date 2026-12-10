import type { NextRequest } from "next/server";
import { searchFeedPosts, FEED_SEARCH_MAX_CHARS, type FeedSearchScope } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { resolvePostRefs } from "@/lib/discover";
import { rankFeedSearch } from "@/lib/feedSearchRank";
import { cachedJson } from "@/lib/httpCache";
import { parseFeedSort } from "@/lib/feedSort";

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
 * typo matches. See rankFeedSearch. GET only; it reads, so no limiter.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, FEED_SEARCH_MAX_CHARS);
  const raw = req.nextUrl.searchParams.get("scope");
  const scope: FeedSearchScope = raw === "friends" || raw === "saved" ? raw : "discover";
  if (!q) return cachedJson(req, { posts: [], places: {}, nextCursor: null }, { scope: "private" });

  const sort = parseFeedSort(req.nextUrl.searchParams.get("sort"));
  const found = await searchFeedPosts(user?.id ?? null, q, scope);
  const { posts, places } = await resolvePostRefs(found);
  const ranked = rankFeedSearch(posts, places, q, sort).slice(0, RESULT_LIMIT);
  return cachedJson(req, { posts: ranked, places, nextCursor: null }, { scope: "private" });
}
