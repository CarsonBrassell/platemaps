/**
 * Ranking for feed search — pure, no database. The server returns every post
 * that all the words match somewhere (`searchFeedPosts`); this decides the
 * order.
 *
 * The feed's switch picks the order (see `rankFeedSearch`): New = newest
 * first, Trending = most relevant first. Relevance: each word scores by its
 * best (tier weight x match quality): exact substring and neighborhood
 * nicknames 1.0, singular/plural 0.9, typo-fuzzy 0.6 (short fields only). The
 * words' scores add up, so a post matching more words in better fields scores
 * higher.
 */

import type { Post } from "@/components/feed/types";
import type { FeedPlaces } from "@/lib/feedFilters";
import { FEED_SORT_DEFAULT, type FeedSort } from "@/lib/feedSort";
import {
  buildSearchTerms,
  FUZZY_MIN_SIMILARITY,
  MATCH_QUALITY,
  type SearchTerm,
} from "@/lib/searchAliases";

/** Tier weights, strongest first. */
export const SEARCH_WEIGHTS = {
  restaurant: 100,
  dish: 80,
  neighborhood: 60,
  cuisine: 45,
  author: 30,
  caption: 20,
  comments: 5,
} as const;

/** Added once when the whole query equals a restaurant's name. */
export const EXACT_RESTAURANT_BONUS = 60;

/** pg_trgm's trigrams of `s`, in order: each word padded with two spaces before, one after. */
function trigramSeq(s: string): string[] {
  const out: string[] = [];
  for (const w of s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const padded = `  ${w} `;
    for (let i = 0; i + 3 <= padded.length; i++) out.push(padded.slice(i, i + 3));
  }
  return out;
}

/**
 * Port of pg_trgm `word_similarity(word, text)`: the best trigram similarity
 * between `word` and any run of consecutive trigrams of `text`.
 */
export function wordSimilarity(word: string, text: string): number {
  const a = new Set(trigramSeq(word));
  const b = trigramSeq(text);
  if (a.size === 0 || b.length === 0) return 0;
  let best = 0;
  for (let i = 0; i < b.length; i++) {
    const seen = new Set<string>();
    let inter = 0;
    for (let j = i; j < b.length; j++) {
      if (!seen.has(b[j])) {
        seen.add(b[j]);
        if (a.has(b[j])) inter++;
      }
      const sim = inter / (a.size + seen.size - inter);
      if (sim > best) best = sim;
    }
  }
  return best;
}

/** How well `term` matches `text` (0 for no match); `short` fields also allow typos, `hood` ones nicknames. */
function quality(term: SearchTerm, text: string, short: boolean, hood: boolean): number {
  if (term.exact.some((e) => text.includes(e))) return MATCH_QUALITY.exact;
  if (hood && term.aliases.some((a) => text.includes(a))) return MATCH_QUALITY.alias;
  if (term.stems.some((e) => text.includes(e))) return MATCH_QUALITY.stem;
  if (short && term.fuzzy && wordSimilarity(term.fuzzy, text) >= FUZZY_MIN_SIMILARITY) {
    return MATCH_QUALITY.fuzzy;
  }
  return 0;
}

function scoreOf(post: Post, places: FeedPlaces, q: string): { total: number; strong: boolean } {
  const place = post.placeId ? places[post.placeId] : undefined;
  const low = (s: string | null | undefined) => (s ?? "").toLowerCase();
  const restaurant = `${low(post.restaurant)}   ${low(place?.name)}`;
  const dish = low(post.dishName);
  const hood = low(place?.neighborhood);
  const cuisine = `${low(place?.cuisine)}   ${low(place?.cuisineTags)}`;
  const author = low(post.authorName);
  const caption = `${low(post.text)}   ${low(post.locationLabel)}`;
  const comments = (post.comments ?? []).map((c) => low(c.text)).join("   ");

  /* [text, weight, fuzzy allowed (short fields only), nickname allowed]. The
     caption tier carries location_label, where a nickname's real neighborhood
     can also show up. */
  const tiers: [string, number, boolean, boolean][] = [
    [restaurant, SEARCH_WEIGHTS.restaurant, true, false],
    [dish, SEARCH_WEIGHTS.dish, true, false],
    [hood, SEARCH_WEIGHTS.neighborhood, true, true],
    [cuisine, SEARCH_WEIGHTS.cuisine, true, false],
    [author, SEARCH_WEIGHTS.author, false, false],
    [caption, SEARCH_WEIGHTS.caption, false, true],
    [comments, SEARCH_WEIGHTS.comments, false, false],
  ];
  let total = 0;
  let strong = true;
  for (const term of buildSearchTerms(q.split(/\s+/).filter(Boolean))) {
    let best = 0;
    /* Band 1 test: this word hits restaurant, dish, neighborhood or cuisine
       (the first four tiers) exact / nickname / plural, not fuzzy. Checked on
       its own because the scoring loop below stops early. */
    if (
      strong &&
      !tiers.slice(0, 4).some(([text, , short, hoodTier]) => quality(term, text, short, hoodTier) >= MATCH_QUALITY.stem)
    ) {
      strong = false;
    }
    for (const [text, weight, short, hoodTier] of tiers) {
      if (weight <= best) break;
      const hit = weight * quality(term, text, short, hoodTier);
      if (hit > best) best = hit;
    }
    total += best;
  }
  const names = [low(post.restaurant), low(place?.name)];
  if (q && names.includes(q)) total += EXACT_RESTAURANT_BONUS;
  return { total, strong };
}

/**
 * `posts` in search order for `sort`. Does not mutate the input.
 *
 * Calvin's rule (2026-12-09): the switch means something different inside a
 * search than on the plain feed.
 * - "new": every match, newest first. Relevance only breaks a same-instant tie.
 * - "trending": most relevant first. Strong band (every word's best hit in
 *   restaurant, dish, neighborhood or cuisine at exact / nickname / plural
 *   quality) before everything else, then the weighted relevance score, then
 *   has-a-photo, net votes, newest.
 * The feed's own `trendingScore` is deliberately not used here: it decays to
 * ~0 after a day, which made search's Trending indistinguishable from New.
 */
export function rankFeedSearch(
  posts: readonly Post[],
  places: FeedPlaces,
  query: string,
  sort: FeedSort = FEED_SORT_DEFAULT,
): Post[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  const scored = posts.map((post) => {
    const { total, strong } = scoreOf(post, places, q);
    return {
      post,
      band: strong ? 0 : 1,
      score: total,
      photo: post.media?.length ? 1 : 0,
      net: post.upvoteCount - post.downvoteCount,
      at: Date.parse(post.createdAt) || 0,
    };
  });
  scored.sort((a, b) =>
    sort === "trending"
      ? a.band - b.band || b.score - a.score || b.photo - a.photo || b.net - a.net || b.at - a.at
      : b.at - a.at || b.score - a.score,
  );
  return scored.map((s) => s.post);
}
