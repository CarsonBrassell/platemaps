/**
 * Ranking for feed search — pure, no database. The server returns every post
 * that all the words match somewhere (`searchFeedPosts`); this decides the
 * order.
 *
 * Each word scores by the STRONGEST field it hit; the words' scores add up, so
 * a post matching more words in better fields wins. Ties break on: has a
 * visible photo, net votes, then newer.
 */

import type { Post } from "@/components/feed/types";
import type { FeedPlaces } from "@/lib/feedFilters";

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

function scoreOf(post: Post, places: FeedPlaces, q: string): number {
  const place = post.placeId ? places[post.placeId] : undefined;
  const low = (s: string | null | undefined) => (s ?? "").toLowerCase();
  const restaurant = `${low(post.restaurant)}   ${low(place?.name)}`;
  const dish = low(post.dishName);
  const hood = low(place?.neighborhood);
  const cuisine = `${low(place?.cuisine)}   ${low(place?.cuisineTags)}`;
  const author = low(post.authorName);
  const caption = `${low(post.text)}   ${low(post.locationLabel)}`;
  const comments = (post.comments ?? []).map((c) => low(c.text)).join("   ");

  const tiers: [string, number][] = [
    [restaurant, SEARCH_WEIGHTS.restaurant],
    [dish, SEARCH_WEIGHTS.dish],
    [hood, SEARCH_WEIGHTS.neighborhood],
    [cuisine, SEARCH_WEIGHTS.cuisine],
    [author, SEARCH_WEIGHTS.author],
    [caption, SEARCH_WEIGHTS.caption],
    [comments, SEARCH_WEIGHTS.comments],
  ];
  let total = 0;
  for (const word of q.split(/\s+/).filter(Boolean)) {
    for (const [text, weight] of tiers) {
      if (text.includes(word)) {
        total += weight;
        break;
      }
    }
  }
  const names = [low(post.restaurant), low(place?.name)];
  if (q && names.includes(q)) total += EXACT_RESTAURANT_BONUS;
  return total;
}

/** `posts` best match first. Does not mutate the input. */
export function rankFeedSearch(posts: readonly Post[], places: FeedPlaces, query: string): Post[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  const scored = posts.map((post) => ({
    post,
    score: scoreOf(post, places, q),
    photo: post.media?.length ? 1 : 0,
    net: post.upvoteCount - post.downvoteCount,
    at: Date.parse(post.createdAt) || 0,
  }));
  scored.sort(
    (a, b) => b.score - a.score || b.photo - a.photo || b.net - a.net || b.at - a.at,
  );
  return scored.map((s) => s.post);
}
