/**
 * Ranking for feed search — pure, no database. The server returns every post
 * that all the words match somewhere (`searchFeedPosts`); this decides the
 * order.
 *
 * The feed's switch picks the order (see `rankFeedSearch`): New = newest
 * first, Trending = most relevant first. Relevance: each word scores by its
 * best (tier weight x match quality): exact and neighborhood nicknames 1.0,
 * singular/plural and food synonyms 0.9, typo-fuzzy 0.6 (short fields only).
 * The words' scores add up, so a post matching more words in better fields
 * scores higher. Captions and comments match whole words ("deli" is not
 * "delicious"); the short fields match substrings.
 */

import type { Post } from "@/components/feed/types";
import type { FeedPlaces } from "@/lib/feedFilters";
import { FEED_SORT_DEFAULT, trendingScore, type FeedSort } from "@/lib/feedSort";

/** Search Trending: a band always outranks the next one (far beyond any feed score). */
const BAND_GAP = 10_000;
/** Search Trending: points per doubling of the feed's trending score, against MIX_COST. */
const HOT_POINTS = 40;
import {
  buildSearchTerms,
  FUZZY_MIN_SIMILARITY,
  MATCH_QUALITY,
  wholeWordRegex,
  type SearchTerm,
} from "@/lib/searchAliases";

/** Tier weights, strongest first. Cuisine ties dish: a chicken place's wings are as good an answer to "chicken" as a chicken dish. */
export const SEARCH_WEIGHTS = {
  /* Calvin's rule (2026-12-11): the feed is about the DISH. A word that only
     shows up in the restaurant's name is the last thing to rank on, unless the
     search is that restaurant's name (see NAMED_RESTAURANT_BONUS). */
  restaurant: 4,
  dish: 80,
  cuisine: 80,
  /** A side line of the place, not what it is known for: below a dish-name hit. */
  cuisineSecondary: 60,
  neighborhood: 60,
  author: 30,
  /** A labeled hit (lib/plateLabels.ts): the plate is the thing searched for. */
  labelCategory: 90,
  labelTrait: 70,
  labelOccasion: 70,
  caption: 20,
  comments: 5,
} as const;

/** Added once when the whole query equals a restaurant's name. */
export const EXACT_RESTAURANT_BONUS = 60;

/** What repeating a restaurant, a plate type or a poster costs the next pick, and the most it can cost. */
export const MIX_COST = { place: 12, type: 6, who: 4 } as const;
export const MIX_MAX_COST = 40;

/** Added when the search names the restaurant: its plates go first. */
export const NAMED_RESTAURANT_BONUS = 300;

/** Added to a word's score when it hits both the dish name and the cuisine (typo hits do not count). */
export const DISH_AND_CUISINE_BONUS = 10;

/** Most words of a query that count — the same cap `searchFeedPosts` applies. */
const MAX_WORDS = 6;

type Trigrams = { seq: string[]; starts: Set<number>; ends: Set<number> };

/**
 * pg_trgm's trigrams of `s`, in order: each word padded with two spaces before,
 * one after. `starts` / `ends` are the indexes of each word's first / last
 * trigram.
 */
function trigramsOf(s: string): Trigrams {
  const seq: string[] = [];
  const starts = new Set<number>();
  const ends = new Set<number>();
  for (const w of s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const padded = `  ${w} `;
    starts.add(seq.length);
    for (let i = 0; i + 3 <= padded.length; i++) seq.push(padded.slice(i, i + 3));
    ends.add(seq.length - 1);
  }
  return { seq, starts, ends };
}

/**
 * Port of pg_trgm `strict_word_similarity(word, text)`: the best trigram
 * similarity between `word` and any run of WHOLE words of `text` (the extent
 * starts at a word's first trigram and ends at a word's last), so "view" does
 * not reach "Vietnamese" the way plain `word_similarity` lets it.
 */
export function strictWordSimilarity(word: string, text: string): number {
  const a = new Set(trigramsOf(word).seq);
  const { seq: b, starts, ends } = trigramsOf(text);
  if (a.size === 0 || b.length === 0) return 0;
  let best = 0;
  for (const i of starts) {
    const seen = new Set<string>();
    let inter = 0;
    for (let j = i; j < b.length; j++) {
      if (!seen.has(b[j])) {
        seen.add(b[j]);
        if (a.has(b[j])) inter++;
      }
      if (!ends.has(j)) continue;
      const sim = inter / (a.size + seen.size - inter);
      if (sim > best) best = sim;
    }
  }
  return best;
}

/** A term with the whole-word regexes the long-text tiers use, built once per search. */
type Compiled = {
  term: SearchTerm;
  exact: RegExp | null;
  stems: RegExp | null;
  synonyms: RegExp | null;
  wholeSynonyms: RegExp | null;
};

function compile(term: SearchTerm): Compiled {
  return {
    term,
    exact: wholeWordRegex(term.exact),
    stems: wholeWordRegex(term.stems),
    synonyms: wholeWordRegex(term.synonyms),
    wholeSynonyms: wholeWordRegex(term.wholeSynonyms),
  };
}

/**
 * One searchable field group. `texts` are separate columns / comments (a match
 * never spans two); `long` ones match whole words, the rest substrings; `hood`
 * ones also take nickname targets, `cuisine` ones cuisine synonyms; `fuzzy`
 * ones allow typos; `strong` ones count for the strong band.
 */
type Tier = {
  texts: string[];
  weight: number;
  long: boolean;
  hood: boolean;
  cuisine: boolean;
  fuzzy: boolean;
  strong: boolean;
};

/** How close a hit is to the typed word: the whole word, the start of a longer word, or buried inside one. */
export const CLOSENESS = { whole: 1, prefix: 0.6, inside: 0.3 } as const;

const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * Calvin's rule (2026-12-10): grade a match by how close it is to what was
 * typed. "deli" is the word in "Ernie's Craft Deli", only the start of
 * "Delicias" and nothing like "Fidelity". A plural ending still counts as the
 * word. 0 when none of `needles` is in `text`.
 */
function closeness(needles: readonly string[], whole: RegExp | null, text: string): number {
  if (whole?.test(text)) return CLOSENESS.whole;
  let best = 0;
  for (const n of needles) {
    for (let i = text.indexOf(n); i !== -1; i = text.indexOf(n, i + 1)) {
      const startsWord = i === 0 || !WORD_CHAR.test(text[i - 1]);
      if (!startsWord) {
        best = Math.max(best, CLOSENESS.inside);
        continue;
      }
      const rest = text.slice(i + n.length).match(/^[\p{L}\p{N}]*/u)?.[0] ?? "";
      if (rest === "s" || rest === "es") return CLOSENESS.whole;
      best = Math.max(best, CLOSENESS.prefix);
    }
  }
  return best;
}

/** How well `c` matches `text` without typo tolerance (0 for no match). */
function solidQuality(c: Compiled, text: string, tier: Tier): number {
  const t = c.term;
  if (tier.long) {
    if (c.exact?.test(text)) return MATCH_QUALITY.exact;
    if (c.stems?.test(text)) return MATCH_QUALITY.stem;
    if (c.synonyms?.test(text) || c.wholeSynonyms?.test(text)) return MATCH_QUALITY.synonym;
    return 0;
  }
  /* Short fields: the best of each kind of hit, scaled by how close it is. */
  let best = MATCH_QUALITY.exact * closeness(t.exact, c.exact, text);
  if (tier.hood && t.aliases.some((a) => text.includes(a))) best = Math.max(best, MATCH_QUALITY.alias);
  best = Math.max(best, MATCH_QUALITY.stem * closeness(t.stems, c.stems, text));
  best = Math.max(best, MATCH_QUALITY.synonym * closeness(t.synonyms, c.synonyms, text));
  if (c.wholeSynonyms?.test(text)) best = Math.max(best, MATCH_QUALITY.synonym);
  if (best >= MATCH_QUALITY.synonym) return best;
  if (tier.cuisine && t.cuisineSynonyms.some((e) => text.includes(e))) return MATCH_QUALITY.synonym;
  return best;
}

/** Best of `solidQuality` over the tier's texts. */
function tierSolid(c: Compiled, tier: Tier): number {
  let best = 0;
  for (const text of tier.texts) best = Math.max(best, solidQuality(c, text, tier));
  return best;
}

function tierFuzzy(c: Compiled, tier: Tier): number {
  const w = c.term.fuzzy;
  if (!w || !tier.fuzzy) return 0;
  return tier.texts.some((text) => strictWordSimilarity(w, text) >= FUZZY_MIN_SIMILARITY) ? MATCH_QUALITY.fuzzy : 0;
}

function scoreOf(
  post: Post,
  places: FeedPlaces,
  q: string,
  terms: readonly Compiled[],
): { total: number; band: 0 | 1 | 2; pool: 0 | 1 | 2 } {
  const place = post.placeId ? places[post.placeId] : undefined;
  const low = (s: string | null | undefined) => (s ?? "").toLowerCase();
  const tier = (
    texts: string[],
    weight: number,
    o: Partial<Pick<Tier, "long" | "hood" | "cuisine" | "fuzzy" | "strong">> = {},
  ): Tier => ({
    texts,
    weight,
    long: false,
    hood: false,
    cuisine: false,
    fuzzy: false,
    strong: false,
    ...o,
  });

  /* Each text is one database column (or one comment), as in the SQL match.
     Captions and comments are long free text: whole words only. The
     location label is short, and is where a nickname's real neighborhood can
     also show up. */
  const dishTier = tier([low(post.dishName)], SEARCH_WEIGHTS.dish, { fuzzy: true, strong: true });
  const cuisineTier = tier(
    [low(place?.cuisine), low(place?.cuisineTags)],
    SEARCH_WEIGHTS.cuisine,
    { cuisine: true, fuzzy: true, strong: true },
  );
  const secondaryTier = tier(
    [low(place?.cuisineSecondary?.join(" "))],
    SEARCH_WEIGHTS.cuisineSecondary,
    { cuisine: true, fuzzy: true, strong: true },
  );
  const hoodTier = tier([low(place?.neighborhood)], SEARCH_WEIGHTS.neighborhood, { hood: true, fuzzy: true, strong: true });
  const captionTier = tier([low(post.text)], SEARCH_WEIGHTS.caption, { long: true });
  const tiers: Tier[] = [
    tier([low(post.restaurant), low(place?.name)], SEARCH_WEIGHTS.restaurant, { fuzzy: true }),
    dishTier,
    cuisineTier,
    secondaryTier,
    hoodTier,
    tier([low(post.authorName)], SEARCH_WEIGHTS.author),
    captionTier,
    tier([low(post.locationLabel)], SEARCH_WEIGHTS.caption, { hood: true }),
    tier((post.comments ?? []).map((c) => low(c.text)), SEARCH_WEIGHTS.comments, { long: true }),
  ];

  /* Labels: a hit is a strong, full-quality match; a post labeled for the
     kind but not hitting scores 0 from word tiers (mirrors searchFeedPosts). */
  const occasions = place?.occasions;
  const labelHit = (c: Compiled): number => {
    const l = c.term.labels;
    if (!l) return 0;
    let w = 0;
    if (post.category && l.categories.includes(post.category)) w = SEARCH_WEIGHTS.labelCategory;
    if (post.traits?.some((x) => l.traits.includes(x))) w = Math.max(w, SEARCH_WEIGHTS.labelTrait);
    if (occasions?.some((x) => l.occasions.includes(x))) w = Math.max(w, SEARCH_WEIGHTS.labelOccasion);
    return w;
  };

  let total = 0;
  let allPrimary = true;
  let allText = true;
  let strong = true;
  let solid = true;
  for (const c of terms) {
    let best = 0;
    let termStrong = false;
    let termSolid = false;
    let dishHit = false;
    let cuisineHit = false;
    const hit = labelHit(c);
    if (hit > 0) {
      best = hit;
      termStrong = true;
      termSolid = true;
    }
    let termPrimary = hit > 0;
    let termText = false;
    for (const t of tiers) {
      const exactQ = tierSolid(c, t);
      const q = exactQ > 0 ? exactQ : tierFuzzy(c, t);
      if (exactQ > 0) termSolid = true;
      if (t.strong && exactQ >= MATCH_QUALITY.stem) termStrong = true;
      if (exactQ > 0 && t === dishTier) dishHit = true;
      /* A labeled plate is judged by its label, not by a word in its name
         ("2 Slices & Beer" is a pizza). The name only speaks for unlabeled plates
         and for words that are not labels. */
      if (exactQ >= MATCH_QUALITY.synonym && (t === hoodTier || (t === dishTier && !(c.term.labels && post.category)))) termPrimary = true;
      if (exactQ > 0 && t === captionTier) termText = true;
      if (exactQ > 0 && (t === cuisineTier || t === secondaryTier)) cuisineHit = true;
      best = Math.max(best, t.weight * q);
    }
    if (dishHit && cuisineHit) best += DISH_AND_CUISINE_BONUS;
    if (!termStrong) strong = false;
    if (!termSolid) solid = false;
    if (!termPrimary) allPrimary = false;
    if (!termPrimary && !termText) allText = false;
    total += best;
  }
  const names = [low(post.restaurant), low(place?.name)];
  if (q && names.includes(q)) total += EXACT_RESTAURANT_BONUS;
  /* The search is the restaurant's name: the whole query, as whole words, in
     the name. One plain food word ("pizza" in "Pizza On Pearl") is a craving,
     not a name, unless it is the entire name. */
  const phrase = wholeWordRegex([q]);
  const foodWord =
    terms.length === 1 &&
    (!!terms[0].term.labels || terms[0].term.synonyms.length > 0 || terms[0].term.cuisineSynonyms.length > 0);
  const named =
    !!q && names.some((n) => !!n && (n === q || (!foodWord && !!phrase && phrase.test(n))));
  if (named) return { total: total + NAMED_RESTAURANT_BONUS, band: 0, pool: 0 };
  return { total, band: strong ? 0 : solid ? 1 : 2, pool: allPrimary ? 0 : allText ? 1 : 2 };
}

/** Relevance score and band of one post for `query` (what `rankFeedSearch` sorts on); 0 means a word matched nowhere. */
export function scoreFeedPost(
  post: Post,
  places: FeedPlaces,
  query: string,
): { total: number; band: 0 | 1 | 2; pool: 0 | 1 | 2 } {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  const terms = buildSearchTerms(q.split(" ").filter(Boolean).slice(0, MAX_WORDS)).map(compile);
  return scoreOf(post, places, q, terms);
}

/**
 * `posts` in search order for `sort`. Does not mutate the input.
 *
 * Calvin's rule (2026-12-09): the switch means something different inside a
 * search than on the plain feed.
 * - "new": every match, newest first. Relevance only breaks a same-instant tie.
 * - "trending": most relevant first, in three bands. 0: every word's best hit
 *   is in restaurant, dish, neighborhood or cuisine at exact / nickname /
 *   plural / synonym quality. 1: every word has a non-typo hit somewhere
 *   (author, caption, comments too). 2: some word matched only by typo, so a
 *   typo never outranks an exact hit. Within a band, the feed's own
 *   `trendingScore` (votes over age), exactly as the plain Trending feed
 *   orders them.
 * Changed 2026-12-14 (Calvin): within a band this used to be relevance, then
 * photo, then votes, with age only breaking ties, so searching "breakfast"
 * put Carson's 55-day-old Madi plates above Ruby's 13-day-old Kensington Cafe
 * plates with more votes. Relevance still decides the pools and bands; inside
 * them a plate is ranked the way the feed ranks it.
 */
export function rankFeedSearch(
  posts: readonly Post[],
  places: FeedPlaces,
  query: string,
  sort: FeedSort = FEED_SORT_DEFAULT,
): Post[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  const terms = buildSearchTerms(q.split(" ").filter(Boolean).slice(0, MAX_WORDS)).map(compile);
  const now = Date.now();
  const scored = posts.map((post) => {
    const { total, band, pool } = scoreOf(post, places, q, terms);
    const hot = trendingScore({
      up: post.upvoteCount,
      down: post.downvoteCount,
      ageHours: (now - (Date.parse(post.createdAt) || now)) / 3_600_000,
    });
    return {
      post,
      band,
      pool,
      /* What takeTurns picks on. Trending: the band as a hard tier, then
         HOT_POINTS per doubling of the feed's score, so the mix costs (12 for
         a repeat restaurant ...) only let a plate jump one that is less than
         about twice as hot. New never reads it past the sort below. */
      score: sort === "trending" ? -BAND_GAP * band + HOT_POINTS * Math.log2(hot) : total,
      photo: post.media?.length ? 1 : 0,
      net: post.upvoteCount - post.downvoteCount,
      at: Date.parse(post.createdAt) || 0,
    };
  });
  scored.sort((a, b) =>
    sort === "trending"
      ? b.score - a.score || b.photo - a.photo || b.at - a.at
      : b.at - a.at || b.score - a.score,
  );
  /* Three pools. 0: the plate IS what was searched (its label, or the word in
     its dish name). 1: the caption says the word. 2: anything looser (the
     restaurant's name or cuisine, a comment, a typo). Each keeps the switch's
     order: newest first for New, most relevant first for Trending (taking
     turns between restaurants, plate types and posters). */
  const pools: (typeof scored)[] = [[], [], []];
  for (const x of scored) pools[x.pool].push(x);
  if (sort === "trending") {
    for (let p = 0; p < pools.length; p++) pools[p] = takeTurns(pools[p]);
  }
  /* In order, never dealt together (Calvin, 2026-12-11): a search for
     sandwiches shows every sandwich, whatever it is called, before any plate
     that merely mentions the word. The looser pools only fill in underneath. */
  return pools.flat().map((x) => x.post);
}

type Scored = { post: Post; score: number };

/**
 * Most relevant first, but each pick costs the next plate from the same
 * restaurant, of the same type or by the same person a little, so they take
 * turns. The cost is capped, so a much better match is never passed over.
 */
function takeTurns<T extends Scored>(sorted: T[]): T[] {
  const out: T[] = [];
  const seen = { place: new Map<string, number>(), type: new Map<string, number>(), who: new Map<string, number>() };
  const key = (p: Post) => [p.placeId ?? p.restaurant ?? "", p.category ?? "", p.authorName ?? ""] as const;
  const cost = (p: Post) => {
    const [a, b, c] = key(p);
    return Math.min(
      MIX_MAX_COST,
      MIX_COST.place * (seen.place.get(a) ?? 0) + MIX_COST.type * (seen.type.get(b) ?? 0) + MIX_COST.who * (seen.who.get(c) ?? 0),
    );
  };
  const pool = [...sorted];
  while (pool.length > 0) {
    let best = 0;
    for (let i = 1; i < pool.length; i++) {
      if (pool[i].score - cost(pool[i].post) > pool[best].score - cost(pool[best].post)) best = i;
    }
    const [pick] = pool.splice(best, 1);
    out.push(pick);
    const [a, b, c] = key(pick.post);
    seen.place.set(a, (seen.place.get(a) ?? 0) + 1);
    seen.type.set(b, (seen.type.get(b) ?? 0) + 1);
    seen.who.set(c, (seen.who.get(c) ?? 0) + 1);
  }
  return out;
}
