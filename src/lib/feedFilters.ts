/**
 * Types for the restaurant a feed post resolved to. Searching itself is
 * server-side now: see searchFeedPosts in lib/db.ts and lib/feedSearchRank.ts.
 */

/**
 * What a post's restaurant contributes to a search, as the feed routes send it.
 *
 * Five fields, not a `RestaurantView`: this is per-restaurant payload on every
 * feed response, and the reader is a substring match. The rest of the row —
 * hours, ratings, photos, the price band — answers questions the feed does not
 * ask.
 */
export type FeedPlace = {
  id: string;
  name: string;
  cuisine: string | null;
  /** The specific labels behind the canonical cuisine — see data/cuisines.ts. */
  cuisineTags?: string;
  /** The other cuisines the restaurant is filed under (a pizza bar's "Bars"). */
  cuisineSecondary?: string[];
  /** Occasions the restaurant suits (lib/plateLabels.ts); absent when unlabeled. Search only. */
  occasions?: string[];
  neighborhood: string;
};

/** Every restaurant the loaded feed touches, by id. */
export type FeedPlaces = Record<string, FeedPlace>;

