/**
 * Group Challenges: the card catalog, the per-round decks and the slot engine.
 *
 * Pure and client-safe (no server imports). Every card has a checker that is
 * worked out from posts only, so nothing here is stored except how far each
 * member has got (see lib/groups.ts). The agreed list lives in
 * `group-challenge-list.md`; card numbers below match it.
 *
 * #7 "Fresh opening" is NOT here: restaurants carry no opening date, so it
 * cannot be checked and is left out rather than faked.
 */

export type Tier = "E" | "M" | "H";
export const TIERS: readonly Tier[] = ["E", "M", "H"];
export const TIER_POINTS: Record<Tier, number> = { E: 10, M: 15, H: 25 };
export const TIER_LABEL: Record<Tier, string> = { E: "Easy", M: "Medium", H: "Hard" };
export const SKIPS_PER_ROUND = 3;
/** A themed tier with fewer cards than this is topped up with the other cards of its tier. */
export const MIN_THEMED_DECK = 6;

export type ThemeId = "mixed" | "taco-week" | "hidden-gems" | "late-night";
export const THEMES: readonly { id: ThemeId; label: string }[] = [
  { id: "mixed", label: "Mixed" },
  { id: "taco-week", label: "Taco Week" },
  { id: "hidden-gems", label: "Hidden Gems" },
  { id: "late-night", label: "Late Night" },
];
export const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);
export const isTier = (v: unknown): v is Tier => v === "E" || v === "M" || v === "H";

/* ---------------- Los Angeles time ---------------- */

const TZ = "America/Los_Angeles";
const DAY_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const HOUR_FMT = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", hour: "numeric" });
const WEEKDAY_FMT = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" });
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** The Los Angeles calendar day (YYYY-MM-DD) an instant falls on. */
export function laDay(d: Date): string {
  return DAY_FMT.format(d);
}

/** 00:00 Los Angeles on the day after `d`'s Los Angeles day: the instant that day ends. */
export function endOfLaDay(d: Date): Date {
  const [y, m, day] = laDay(d).split("-").map(Number);
  for (const offset of [7, 8]) {
    const t = new Date(Date.UTC(y, m - 1, day + 1, offset));
    if (Number(HOUR_FMT.format(t)) === 0) return t;
  }
  return new Date(Date.UTC(y, m - 1, day + 1, 8));
}

export function laHour(d: Date): number {
  return Number(HOUR_FMT.format(d)) % 24;
}
export function laDow(d: Date): number {
  return DOW[WEEKDAY_FMT.format(d)] ?? 0;
}

/* ---------------- Posts the checkers read ---------------- */

export type DeckPost = {
  id: string;
  userId: string;
  /** Epoch ms. */
  t: number;
  rid: string;
  cuisine: string | null;
  hood: string | null;
  dish: string;
  category: string;
  /** Restaurant price band: "$" .. "$$$$", or null when unknown. */
  band: string | null;
  /** Dish rating, 0-100. */
  rating: number | null;
  day: string;
  hour: number;
  /** 0 = Sunday. */
  dow: number;
};

export type Suggestion = { rid: string; userId: string; t: number };

type Sets = { rest: Set<string>; cuisine: Set<string>; hood: Set<string>; words: Set<string> };

/** What a checker sees at one moment: only what had happened by then. */
export type Ctx = {
  /** The member's posts since the card became active, up to this moment. */
  mine: DeckPost[];
  /** Everything the member posted before the card became active, summarized. */
  prior: Sets;
  /** Other members' posts, all time, up to this moment. */
  others: DeckPost[];
  /** The member who was first in the group (not the member), their posts this round. */
  leader: DeckPost[];
  /** Spots someone else suggested in the chat this round, up to this moment. */
  suggested: Suggestion[];
  roundStart: number;
};

/* ---------------- Text rules ---------------- */

const text = (p: DeckPost) => `${p.dish} ${p.category}`.toLowerCase();
const TACO = /\btacos?\b|al pastor|adobada/;
const isTaco = (p: DeckPost) => p.category === "taco" || TACO.test(text(p));
const isBurrito = (p: DeckPost) => p.category === "burrito" || /burrito/.test(text(p));
const isDessert = (p: DeckPost) =>
  ["dessert", "ice cream", "pastry"].includes(p.category) ||
  /\b(cake|cookie|churros?|gelato|brownie|tiramisu|flan|pie|donuts?|doughnuts?|cheesecake|pudding|sundae|mochi|cannoli|crepe)\b/.test(text(p));
const PASTA_PIZZA = /\b(pasta|pizza|spaghetti|lasagna|ravioli|gnocchi|linguine|fettuccine|penne|rigatoni|carbonara|bolognese)\b/;
const STOP = new Set(["with", "and", "the", "from", "plate", "bowl", "combo", "special", "side", "order", "large", "small", "half", "whole", "house", "style", "extra", "grilled", "fried"]);
const wordsOf = (p: DeckPost) => (p.dish.toLowerCase().match(/[a-zà-ÿ]{4,}/g) ?? []).filter((w) => !STOP.has(w));

const COASTAL = ["Ocean Beach", "Pacific Beach", "La Jolla", "Encinitas"];
const SOUTH = ["Chula Vista", "National City", "Barrio Logan"];
const NORTH = ["Oceanside", "South Oceanside", "Carlsbad", "Escondido", "Vista", "San Marcos", "Fallbrook", "Bonsall", "Valley Center"];

const count = <T>(xs: T[], f: (x: T) => boolean) => xs.filter(f).length;
const uniq = (xs: (string | null)[]) => new Set(xs.filter((x): x is string => !!x));
const newRest = (c: Ctx) => uniq(c.mine.filter((p) => !c.prior.rest.has(p.rid)).map((p) => p.rid)).size;
const newCuisines = (c: Ctx) => uniq(c.mine.filter((p) => p.cuisine && !c.prior.cuisine.has(p.cuisine)).map((p) => p.cuisine)).size;
const hoods = (c: Ctx) => uniq(c.mine.map((p) => p.hood)).size;
const bestHood = (c: Ctx) => {
  const by = new Map<string, Set<string>>();
  for (const p of c.mine) if (p.hood) by.set(p.hood, (by.get(p.hood) ?? new Set()).add(p.rid));
  return Math.max(0, ...[...by.values()].map((s) => s.size));
};
const inHoods = (names: string[]) => (c: Ctx) => count(c.mine, (p) => !!p.hood && names.includes(p.hood)) > 0 ? 1 : 0;
const any = (f: (p: DeckPost) => boolean) => (c: Ctx) => (c.mine.some(f) ? 1 : 0);
const streak = (c: Ctx) => {
  const days = [...new Set(c.mine.map((p) => p.day))].sort();
  let best = 0;
  let run = 0;
  let prev = NaN;
  for (const d of days) {
    const n = Date.parse(`${d}T00:00:00Z`) / 86_400_000;
    run = n - prev === 1 ? run + 1 : 1;
    prev = n;
    best = Math.max(best, run);
  }
  return best;
};
const roundOthers = (c: Ctx) => c.others.filter((p) => p.t >= c.roundStart);

/* ---------------- The catalog ---------------- */

export type Card = {
  /** Number in the agreed list. */
  n: number;
  id: string;
  tier: Tier;
  title: string;
  desc: string;
  themes: ThemeId[];
  target: number;
  /** Unit for the progress line when target > 1 ("spots"). */
  unit: string;
  check: (c: Ctx) => number;
};

function mk(n: number, id: string, tier: Tier, title: string, desc: string, target: number, unit: string, check: (c: Ctx) => number, themes: ThemeId[] = []): Card {
  return { n, id, tier, title, desc, themes, target, unit, check };
}
const HG: ThemeId[] = ["hidden-gems"];
const TW: ThemeId[] = ["taco-week"];
const LN: ThemeId[] = ["late-night"];

export const CARDS: readonly Card[] = [
  mk(1, "new_spot", "E", "New spot", "Try a restaurant you've never posted from", 1, "spots", newRest, HG),
  mk(2, "three_new_spots", "M", "Three new spots", "Try 3 new restaurants", 3, "spots", newRest, HG),
  mk(3, "five_new_spots", "H", "Five new spots", "Try 5 new restaurants", 5, "spots", newRest, HG),
  mk(4, "new_cuisine", "M", "New cuisine", "Post a cuisine you've never posted before", 1, "cuisines", newCuisines, HG),
  mk(5, "two_new_cuisines", "H", "Two new cuisines", "Post 2 cuisines you've never posted", 2, "cuisines", newCuisines, HG),
  mk(6, "new_word", "M", "New word", "Order a dish with a word you've never posted, like birria, khao soi or tagine", 1, "dishes", (c) => count(c.mine, (p) => wordsOf(p).some((w) => !c.prior.words.has(w))) > 0 ? 1 : 0),
  mk(8, "uncharted", "M", "Uncharted", "Try a spot nobody in the group has posted from", 1, "spots", (c) => {
    const seen = new Set(c.others.map((p) => p.rid));
    return uniq(c.mine.filter((p) => !seen.has(p.rid)).map((p) => p.rid)).size;
  }, HG),
  mk(9, "new_neighborhood", "M", "New neighborhood", "Eat in a neighborhood you've never posted from", 1, "neighborhoods", (c) => uniq(c.mine.filter((p) => p.hood && !c.prior.hood.has(p.hood)).map((p) => p.hood)).size),
  mk(10, "double_up", "E", "Double up", "Eat at 2 spots in the same neighborhood", 2, "spots", bestHood),
  mk(11, "triple_up", "M", "Triple up", "Eat at 3 spots in the same neighborhood", 3, "spots", bestHood),
  mk(12, "three_hoods", "M", "Three hoods", "Eat in 3 different neighborhoods", 3, "neighborhoods", hoods),
  mk(13, "five_hoods", "H", "Five hoods", "Eat in 5 different neighborhoods", 5, "neighborhoods", hoods),
  mk(14, "convoy_run", "E", "Convoy run", "Eat at any spot on Convoy or in Kearny Mesa", 1, "spots", inHoods(["Kearny Mesa"])),
  mk(15, "little_italy", "E", "Little Italy", "Post pasta or pizza in Little Italy", 1, "dishes", any((p) => p.hood === "Little Italy" && (["pasta", "pizza"].includes(p.category) || PASTA_PIZZA.test(text(p))))),
  mk(16, "go_coastal", "E", "Go coastal", "Eat in OB, PB, La Jolla or Encinitas", 1, "spots", inHoods(COASTAL)),
  mk(17, "go_south", "M", "Go south", "Eat in Chula Vista, National City or Barrio Logan", 1, "spots", inHoods(SOUTH)),
  mk(18, "north_county", "M", "North County trip", "Eat in Oceanside, Carlsbad, Escondido or farther north", 1, "spots", inHoods(NORTH)),
  mk(19, "taco", "E", "Taco", "Post a taco", 1, "tacos", any(isTaco), TW),
  mk(20, "fish_taco", "E", "Fish taco", "Post a fish taco", 1, "tacos", any((p) => isTaco(p) && /fish|baja|pescado|shrimp|camar/.test(text(p))), TW),
  mk(21, "burrito", "E", "Burrito", "Post a burrito", 1, "burritos", any(isBurrito), TW),
  mk(22, "noodle_soup", "E", "Noodle soup", "Post ramen or pho", 1, "bowls", any((p) => /\b(ramen|pho)\b/.test(text(p)))),
  mk(23, "sushi", "E", "Sushi", "Post sushi", 1, "dishes", any((p) => p.category === "sushi" || /sushi|nigiri|sashimi|maki/.test(text(p)))),
  mk(24, "dumplings", "E", "Dumplings", "Post dumplings", 1, "dishes", any((p) => /dumpling|gyoza|potsticker|xiao long|\bbao\b|\bmomos?\b|jiaozi|wonton/.test(text(p)))),
  mk(25, "something_sweet", "E", "Something sweet", "Post a dessert", 1, "desserts", any(isDessert), LN),
  mk(26, "sandwich", "E", "Sandwich", "Post a sandwich", 1, "sandwiches", any((p) => p.category === "sandwich" || /sandwich|\bsub\b|hoagie|banh mi|torta|panini/.test(text(p)))),
  mk(27, "taco_flight", "M", "Taco flight", "Post 3 different kinds of taco", 3, "tacos", (c) => new Set(c.mine.filter(isTaco).map((p) => p.dish.toLowerCase().trim())).size, TW),
  mk(28, "two_course", "M", "Two-course", "Post a main and a dessert at the same spot on the same day", 1, "meals", (c) => {
    const sweet = new Set(c.mine.filter(isDessert).map((p) => `${p.rid}|${p.day}`));
    return c.mine.some((p) => !isDessert(p) && sweet.has(`${p.rid}|${p.day}`)) ? 1 : 0;
  }),
  mk(29, "breakfast_burrito", "M", "Breakfast burrito", "Post a burrito before 11am", 1, "burritos", any((p) => isBurrito(p) && p.hour >= 4 && p.hour < 11), TW),
  mk(30, "bring_the_heat", "E", "Bring the heat", "Order a dish with spicy, hot or chili in the name", 1, "dishes", any((p) => /\b(spicy|hot|chili|chile)\b/i.test(p.dish))),
  mk(31, "early_bird", "E", "Early bird", "Post before 10am", 1, "posts", any((p) => p.hour >= 5 && p.hour < 10)),
  mk(32, "late_night", "M", "Late night", "Post after 10pm", 1, "posts", any((p) => p.hour >= 22 || p.hour < 4), LN),
  mk(33, "lunch_break", "E", "Lunch break", "Post on a weekday between 11am and 2pm", 1, "posts", any((p) => p.dow >= 1 && p.dow <= 5 && p.hour >= 11 && p.hour < 14)),
  mk(34, "brunch", "E", "Brunch", "Post on a weekend before 1pm", 1, "posts", any((p) => (p.dow === 0 || p.dow === 6) && p.hour >= 5 && p.hour < 13)),
  mk(35, "two_meals", "M", "Two meals", "Post lunch and dinner on the same day", 1, "days", (c) => {
    const lunch = new Set(c.mine.filter((p) => p.hour >= 11 && p.hour < 15).map((p) => p.day));
    return c.mine.some((p) => p.hour >= 17 && lunch.has(p.day)) ? 1 : 0;
  }),
  mk(36, "three_day_streak", "M", "Three-day streak", "Post 3 days in a row", 3, "days", streak),
  mk(37, "five_day_streak", "H", "Five-day streak", "Post 5 days in a row", 5, "days", streak),
  mk(38, "cheap_eats", "E", "Cheap eats", "Eat at a $ spot", 1, "spots", any((p) => p.band === "$")),
  mk(39, "treat_yourself", "M", "Treat yourself", "Eat at a $$$ or higher spot", 1, "spots", any((p) => p.band === "$$$" || p.band === "$$$$")),
  mk(40, "high_and_low", "H", "High and low", "Eat at a $ spot and a $$$ spot", 2, "spots", (c) =>
    (c.mine.some((p) => p.band === "$") ? 1 : 0) + (c.mine.some((p) => p.band === "$$$" || p.band === "$$$$") ? 1 : 0)),
  mk(41, "eat_together", "M", "Eat together", "You and another member post from the same restaurant on the same day", 1, "meals", (c) => {
    const key = new Set(c.others.map((p) => `${p.rid}|${p.day}`));
    return c.mine.some((p) => key.has(`${p.rid}|${p.day}`)) ? 1 : 0;
  }),
  mk(42, "squad_meal", "H", "Squad meal", "3 or more members post from the same spot on the same day", 1, "meals", (c) => {
    const who = new Map<string, Set<string>>();
    for (const p of [...c.others, ...c.mine]) who.set(`${p.rid}|${p.day}`, (who.get(`${p.rid}|${p.day}`) ?? new Set()).add(p.userId));
    return c.mine.some((p) => (who.get(`${p.rid}|${p.day}`)?.size ?? 0) >= 3) ? 1 : 0;
  }),
  mk(43, "eat_where_a_friend_ate", "M", "Eat where a friend ate", "Eat somewhere a group member posted from this round", 1, "spots", (c) => {
    const seen = new Set(roundOthers(c).map((p) => p.rid));
    return uniq(c.mine.filter((p) => seen.has(p.rid)).map((p) => p.rid)).size;
  }),
  mk(44, "follow_the_leader", "H", "Follow the leader", "Eat at a spot the person in 1st place posted from this round", 1, "spots", (c) => {
    const seen = new Set(c.leader.map((p) => p.rid));
    return uniq(c.mine.filter((p) => seen.has(p.rid)).map((p) => p.rid)).size;
  }),
  mk(45, "go_first", "M", "Go first", "Be the first in the group to post from a spot this round", 1, "spots", (c) => {
    const first = roundOthers(c);
    return uniq(c.mine.filter((p) => !first.some((o) => o.rid === p.rid && o.t < p.t)).map((p) => p.rid)).size;
  }),
  mk(46, "answer_the_chat", "M", "Answer the chat", "Eat at a spot someone suggested in the group chat", 1, "spots", (c) =>
    uniq(c.mine.filter((p) => c.suggested.some((s) => s.rid === p.rid && s.t <= p.t)).map((p) => p.rid)).size),
  mk(47, "cuisine_tour", "H", "Cuisine tour", "Post a cuisine no other member has posted this round", 1, "cuisines", (c) => {
    const seen = new Set(roundOthers(c).map((p) => p.cuisine));
    return uniq(c.mine.filter((p) => p.cuisine && !seen.has(p.cuisine)).map((p) => p.cuisine)).size;
  }),
  mk(48, "rate_five", "E", "Rate five", "Rate 5 dishes", 5, "dishes", (c) => count(c.mine, (p) => p.rating !== null)),
  mk(49, "find_a_gem", "M", "Find a gem", "Rate a dish 90% or higher at a spot you've never posted from", 1, "gems", (c) =>
    uniq(c.mine.filter((p) => (p.rating ?? 0) >= 90 && !c.prior.rest.has(p.rid)).map((p) => p.rid)).size, HG),
  mk(50, "no_repeats", "M", "No repeats", "5 posts from 5 different restaurants", 5, "spots", (c) => uniq(c.mine.map((p) => p.rid)).size),
  mk(51, "cuisine_bingo", "H", "Cuisine bingo", "Post 4 different cuisines", 4, "cuisines", (c) => uniq(c.mine.map((p) => p.cuisine)).size),
];

export const CARD_BY_ID: ReadonlyMap<string, Card> = new Map(CARDS.map((c) => [c.id, c]));

/* ---------------- Decks ---------------- */

function seedFrom(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function mulberry32(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(xs: T[], seed: string): T[] {
  const out = [...xs];
  const rnd = mulberry32(seedFrom(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The card ids of one tier's deck for one group round: same for every member. */
export function buildDeck(groupId: string, round: number, tier: Tier, theme: ThemeId): string[] {
  const pool = CARDS.filter((c) => c.tier === tier);
  const seed = `${groupId}:${round}:${tier}`;
  if (theme === "mixed") return shuffled(pool, seed).map((c) => c.id);
  const themed = pool.filter((c) => c.themes.includes(theme));
  const deck = shuffled(themed, seed);
  if (themed.length >= MIN_THEMED_DECK) return deck.map((c) => c.id);
  const rest = shuffled(pool.filter((c) => !c.themes.includes(theme)), `${seed}:top`);
  return [...deck, ...rest].map((c) => c.id);
}

/* ---------------- The slot engine ---------------- */

export type SlotInput = {
  deck: string[];
  position: number;
  activeSinceMs: number;
  nowMs: number;
  roundStartMs: number;
  /** All of the member's posts, ascending. */
  mine: DeckPost[];
  /** Everyone else's posts, ascending, all time. */
  others: DeckPost[];
  /** The leader's posts, ascending. */
  leader: DeckPost[];
  suggestions: Suggestion[];
};

export type SlotResult = {
  position: number;
  activeSinceMs: number;
  completions: { position: number; cardId: string; atMs: number; postId: string | null }[];
  /** The card in play now, with its progress; null while cooling down or when the deck is out. */
  current: { id: string; count: number; target: number } | null;
  cooling: boolean;
  exhausted: boolean;
};

function priorOf(posts: DeckPost[]): Sets {
  const s: Sets = { rest: new Set(), cuisine: new Set(), hood: new Set(), words: new Set() };
  for (const p of posts) {
    s.rest.add(p.rid);
    if (p.cuisine) s.cuisine.add(p.cuisine);
    if (p.hood) s.hood.add(p.hood);
    for (const w of wordsOf(p)) s.words.add(w);
  }
  return s;
}

/**
 * Walks one slot forward from where it was stored. A card completes at the
 * first moment (any member's post) its checker reaches the target, and the
 * next card in the deck becomes active at the start of the next Los Angeles
 * day. Only posts made while a card is active count toward it.
 */
export function runSlot(i: SlotInput): SlotResult {
  let pos = i.position;
  let since = i.activeSinceMs;
  const completions: SlotResult["completions"] = [];
  for (;;) {
    if (pos >= i.deck.length) return { position: pos, activeSinceMs: since, completions, current: null, cooling: false, exhausted: true };
    if (since > i.nowMs) return { position: pos, activeSinceMs: since, completions, current: null, cooling: true, exhausted: false };
    const card = CARD_BY_ID.get(i.deck[pos])!;
    const win = i.mine.filter((p) => p.t >= since && p.t <= i.nowMs);
    const prior = priorOf(i.mine.filter((p) => p.t < since));
    const at = (t: number): Ctx => ({
      mine: win.filter((p) => p.t <= t),
      prior,
      others: i.others.filter((p) => p.t <= t),
      leader: i.leader.filter((p) => p.t <= t),
      suggested: i.suggestions.filter((s) => s.t <= t),
      roundStart: i.roundStartMs,
    });
    const moments = [...new Set([...win.map((p) => p.t), ...i.others.filter((p) => p.t >= since && p.t <= i.nowMs).map((p) => p.t)])].sort((a, b) => a - b);
    let hit: number | null = null;
    for (const t of moments) {
      if (!win.some((p) => p.t <= t)) continue;
      if (card.check(at(t)) >= card.target) {
        hit = t;
        break;
      }
    }
    if (hit === null) {
      const n = card.check(at(Infinity));
      return { position: pos, activeSinceMs: since, completions, current: { id: card.id, count: Math.min(n, card.target), target: card.target }, cooling: false, exhausted: false };
    }
    const post = [...win].reverse().find((p) => p.t <= hit!);
    completions.push({ position: pos, cardId: card.id, atMs: hit, postId: post?.id ?? null });
    pos++;
    since = endOfLaDay(new Date(hit)).getTime();
  }
}

/* ---------------- What crosses the wire ---------------- */

export type SlotView = {
  tier: Tier;
  points: number;
  state: "active" | "cooling" | "exhausted";
  /** Deck position of the card in play; the skip button sends the tier only. */
  position: number;
  card: { id: string; title: string; desc: string; count: number; target: number; unit: string } | null;
  /** The card just finished, while the slot waits for tomorrow. */
  lastDone: { title: string } | null;
  unlocksAt?: string;
  done: number;
};
