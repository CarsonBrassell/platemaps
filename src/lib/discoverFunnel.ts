/**
 * The Discover funnel's matching, as plain functions with no React in them, so a script can run the exact
 * code the page runs (scripts/check-funnel.mts). Every rule here exists because the first version got it wrong:
 *
 *  - Hours are read for TODAY in San Diego, not "any slot on any day", and a window that runs past midnight
 *    counts for the day it started (and for the small hours of the next one).
 *  - A place with no hours is NOT a match for a timed meal. It used to be guessed from its cuisine, which put
 *    steakhouses at breakfast. The page says how many are left out.
 *  - A place with no price band is NOT a match once the price range is narrowed. Only 1 in 10 places has one.
 *  - Cuisine groups use the canonical names the data really has ("BBQ", not "Barbecue"), a place is only ever
 *    in a group it serves, and a few unmistakable names correct a wrong primary cuisine.
 *  - One row per brand: a chain shows its nearest branch, and duplicate listings collapse.
 */
import { brandKey } from "@/lib/brandName";
import { milesBetween, type Coords } from "@/lib/geo";
import type { Hours } from "@/lib/openState";

export type FunnelRow = {
  id: string;
  name: string;
  neighborhood?: string | null;
  cuisine: string | null;
  priceBand?: string | null;
  hours?: Hours | undefined;
  lat: number;
  lng: number;
};

export const GROUPS: { key: string; label: string; line: string; cuisines: string[] }[] = [
  { key: "mexican", label: "Mexican", line: "Tacos, burritos, mariscos", cuisines: ["Mexican", "Latin American"] },
  { key: "italian", label: "Italian", line: "Pasta, pizza, red sauce", cuisines: ["Italian", "Pizza"] },
  { key: "asian", label: "Asian", line: "Ramen, sushi, pho, curry", cuisines: ["Asian", "Chinese", "Japanese", "Thai", "Korean", "Vietnamese", "Indian"] },
  { key: "american", label: "American", line: "Burgers, BBQ, sandwiches", cuisines: ["American", "Burgers", "BBQ", "Sandwiches", "Chicken", "Steakhouse", "Fast Food", "Breakfast & Brunch"] },
  { key: "seafood", label: "Seafood", line: "Fish, shrimp, oysters", cuisines: ["Seafood"] },
  { key: "sweets", label: "Coffee & sweets", line: "Pastry, coffee, dessert", cuisines: ["Bakery & Desserts", "Coffee & Tea"] },
  { key: "med", label: "Mediterranean", line: "Mezze, kebabs, falafel", cuisines: ["Mediterranean"] },
];
const GROUP_OF = new Map<string, string>();
for (const g of GROUPS) for (const c of g.cuisines) GROUP_OF.set(c, g.key);

/** Names that settle it when the primary cuisine is only a format ("Fast Food") or a catch-all. */
const NAME_FIX: { when: string[] | null; re: RegExp; group: string }[] = [
  { when: [null as unknown as string, "Fast Food", "Hawaiian"], re: /\b(taco|tacos|taqueria|burrito|birria)\b/i, group: "mexican" },
  { when: [null as unknown as string, "Fast Food"], re: /\b(pizza|pizzeria)\b/i, group: "italian" },
  { when: [null as unknown as string, "Fast Food", "Hawaiian"], re: /\b(sushi|ramen|teriyaki|pho)\b/i, group: "asian" },
  { when: ["Hawaiian"], re: /\bpoke\b/i, group: "seafood" },
];

/** The group a place belongs to, or null when none honestly fits (Bars, French, Hawaiian, juice bars...). */
export function groupOf(r: FunnelRow): string | null {
  for (const f of NAME_FIX) if (f.when!.includes(r.cuisine as string) && f.re.test(r.name)) return f.group;
  return r.cuisine ? GROUP_OF.get(r.cuisine) ?? null : null;
}

/* ---- Meal ---- */
export const MEALS = [
  { key: "breakfast", label: "Breakfast", line: "6 to 11am", from: 6 * 60, to: 11 * 60 },
  { key: "lunch", label: "Lunch", line: "11am to 3pm", from: 11 * 60, to: 15 * 60 },
  { key: "dinner", label: "Dinner", line: "5 to 10pm", from: 17 * 60, to: 22 * 60 },
  { key: "late", label: "Late night", line: "After 10pm", from: 22 * 60, to: 26 * 60 },
  { key: "sweet", label: "Coffee & dessert", line: "Any time", from: -1, to: -1 },
] as const;
const SWEET = ["Coffee & Tea", "Bakery & Desserts"];
/** A place counts for a meal when it is open for at least this long inside that meal's window. */
export const MIN_OVERLAP = 60;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(2));

/** Monday = 0, the way Yelp's hours are stored, for the moment passed in, in San Diego. */
export function sdDay(now: Date): number {
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short" }).format(now);
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd);
}

/** Today's open intervals in minutes on today's clock (may run past 1440), including last night's spill-over. */
export function openIntervals(hours: Hours | undefined, day: number): [number, number][] {
  const out: [number, number][] = [];
  for (const s of hours ?? []) {
    const a = mins(s.start);
    let b = mins(s.end);
    const wraps = s.overnight || b <= a;
    if (b <= a) b += 24 * 60;
    if (s.day === day) out.push([a, b]);
    else if (s.day === (day + 6) % 7 && wraps) out.push([0, b - 24 * 60]);
  }
  return out;
}

export const hasHours = (r: FunnelRow) => !!r.hours && r.hours.length > 0;

export function mealMatch(r: FunnelRow, keys: string[], day: number): boolean {
  if (keys.length === 0) return true;
  return keys.some((k) => {
    const m = MEALS.find((x) => x.key === k);
    if (!m) return false;
    if (k === "sweet") return !!r.cuisine && SWEET.includes(r.cuisine);
    if (!hasHours(r)) return false;
    return openIntervals(r.hours, day).some(([a, b]) => Math.min(b, m.to) - Math.max(a, m.from) >= MIN_OVERLAP);
  });
}

/* ---- Price ---- */
export const PRICE_STOPS = [
  { label: "$0 to 10", from: 0, to: 10 },
  { label: "$10 to 20", from: 10, to: 20 },
  { label: "$20 to 30", from: 20, to: 30 },
  { label: "$30 to 50", from: 30, to: 50 },
  { label: "$50+", from: 50, to: Infinity },
];
export const BAND_RANGE: Record<string, [number, number]> = { $: [0, 15], $$: [15, 30], $$$: [30, 60], $$$$: [60, Infinity] };
export const isFullPriceRange = (lo: number, hi: number) => lo <= 1 && hi >= PRICE_STOPS.length;
export function priceMatch(r: FunnelRow, lo: number, hi: number): boolean {
  if (isFullPriceRange(lo, hi)) return true;
  if (!r.priceBand || !BAND_RANGE[r.priceBand]) return false;
  const [bl, bh] = BAND_RANGE[r.priceBand];
  return bl < PRICE_STOPS[hi - 1].to && bh > PRICE_STOPS[lo - 1].from;
}

/* ---- Dish ---- */
export const dishHas = (names: string[], word: string) => names.some((n) => n.includes(word));

/* ---- Pool ---- */
/** Everything within `miles` (true great-circle distance), one row per brand: the nearest branch. */
export function inRange<T extends FunnelRow>(rows: T[], center: Coords, miles: number): { r: T; mi: number }[] {
  const best = new Map<string, { r: T; mi: number }>();
  for (const r of rows) {
    const mi = milesBetween(center, r);
    if (mi > miles) continue;
    const k = brandKey(r.name, [r.neighborhood]) || r.id;
    const cur = best.get(k);
    if (!cur || mi < cur.mi) best.set(k, { r, mi });
  }
  return [...best.values()];
}

export type Answers = { meals: string[]; liked: string[]; priceMin: number; priceMax: number; dishPick: string[]; day: number };

export function cuisineMatch(r: FunnelRow, liked: string[]): boolean {
  if (liked.length === 0) return true;
  const g = groupOf(r);
  return !!g && liked.includes(g);
}

/* =====================================================================================================
 * THE SCORED FUNNEL. The first version was yes/no filters and then "closest first", so a person who answered
 * "Dinner, Mexican, wings" got a bar with a Mexican tag, or a ramen shop with one wings item on a 90 item menu.
 * Now: hard filters that never let an unknown pass as a match, then a 0 to 100 score so the best fit leads.
 *
 *  - Hours: no hours = out of a timed meal. Price: a place with no price is NOT dropped (nine in ten have none)
 *    but is ranked lower (x0.8); a place WITH a price outside the range is out. No menu while a dish is picked = out.
 *  - Venue kind: a bar, cafe, dessert or juice shop is out of lunch and dinner whatever its cuisine label says.
 *  - Dish: each picked dish gets a "centrality" (is it what the place is known for?) and a place needs one
 *    that is central, so "wings" returns wing places, not places with one wings item somewhere.
 * ===================================================================================================== */
export type VenueKind = "restaurant" | "bar" | "cafe" | "dessert" | "juice";
type Tagged = FunnelRow & { cuisineTags?: string | null; cuisineSecondary?: string[] | null };
const FOODISH = /restaurant|taco|grill|pizza|kitchen|cantina|trattoria|ristorante|bistro|taqueria|noodle|sushi|ramen|diner/;
/** What the place IS, from its primary label and raw tags. A "Pizza" label on a gelato shop is the data's mistake. */
export function venueKind(r: Tagged): VenueKind {
  const tags = `${r.cuisineTags ?? ""} ${(r.cuisineSecondary ?? []).join(" ")}`.toLowerCase();
  if (r.cuisine === "Bars") return "bar";
  if (r.cuisine === "Coffee & Tea") return "cafe";
  if (r.cuisine === "Bakery & Desserts") return "dessert";
  if (r.cuisine === "Juice & Smoothies") return "juice";
  const foodish = FOODISH.test(tags);
  if (!foodish && /ice cream|gelato|frozen yogurt|dessert|donut|bakery|candy|creamery/.test(tags)) return "dessert";
  if (!foodish && /coffee|espresso|tea house|\bcafe\b/.test(tags)) return "cafe";
  if (!foodish && /\b(bar|pub|brewery|taproom|lounge|cocktail|wine)\b/.test(tags)) return "bar";
  return "restaurant";
}
const MEAL_VENUES: Record<string, VenueKind[]> = {
  breakfast: ["restaurant", "cafe", "dessert"],
  lunch: ["restaurant"],
  dinner: ["restaurant"],
  late: ["restaurant", "bar"],
  sweet: ["cafe", "dessert", "juice"],
};
/** Which kinds of place the answers allow. Coffee & sweets as a cuisine opens the sweet kinds for any meal. */
export function venueAllowed(r: Tagged, a: Pick<Answers, "meals" | "liked">): boolean {
  const kind = venueKind(r);
  const ok = new Set<VenueKind>();
  for (const m of a.meals) for (const k of MEAL_VENUES[m] ?? []) ok.add(k);
  if (a.meals.length === 0) ok.add("restaurant");
  if (a.liked.includes("sweets")) for (const k of MEAL_VENUES.sweet) ok.add(k);
  return ok.has(kind);
}
/** Price as a hard filter only where the place states one; no price is ranked lower in the score instead. */
export const priceFits = (r: FunnelRow, lo: number, hi: number) => isFullPriceRange(lo, hi) || !r.priceBand || priceMatch(r, lo, hi);

/* ---- Dish centrality ---- */
export type MenuItem = { name: string; section: string | null; description?: string | null; order: number };
/** How to recognise a dish word in a name or section header: "wings" also finds "Wing", "burger" finds "Cheeseburgers". */
export function dishRegex(word: string): RegExp {
  const stem = word.toLowerCase().replace(/s$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${stem.length <= 4 ? "\\b" : ""}${stem}(e?s)?\\b`, "i");
}
/** A place whose own cuisine label IS the dish (a "Burgers" place makes burgers). */
const DISH_CUISINE: Record<string, string> = {
  burger: "Burgers", wings: "Chicken", pizza: "Pizza", ribs: "BBQ", brisket: "BBQ", steak: "Steakhouse", sandwich: "Sandwiches",
  coffee: "Coffee & Tea", latte: "Coffee & Tea", cake: "Bakery & Desserts", cookie: "Bakery & Desserts", croissant: "Bakery & Desserts",
  donut: "Bakery & Desserts", muffin: "Bakery & Desserts", "ice cream": "Bakery & Desserts", pancake: "Breakfast & Brunch", omelet: "Breakfast & Brunch",
};
const POPULAR = /popular|signature|best[ -]?seller|house special|fan favorite|chef'?s? (special|pick)/i;
export const CENTRAL_WEIGHTS = { name: 0.3, section: 0.2, share: 0.2, early: 0.1, popular: 0.05, rated: 0.15 } as const;
/** A place stays in only when at least one picked dish is at least this central to it. */
export const CENTRAL_MIN = 0.3;
export type CentralityParts = { name: number; section: number; share: number; early: number; popular: number; rated: number; total: number };

/** How central one dish is to one place, 0..1. `rated` = [ratings, average percent] on PlateMaps dishes matching it. */
export function centrality(word: string, place: Tagged, menu: MenuItem[], rated?: [number, number] | null): CentralityParts {
  const re = dishRegex(word);
  const n = menu.length;
  const nameHit = re.test(place.name) ? 1 : DISH_CUISINE[word] === place.cuisine || re.test(place.cuisineTags ?? "") ? 0.7 : 0;
  const inSection = (m: MenuItem) => !!m.section && re.test(m.section);
  const matching = menu.filter((m) => re.test(m.name) || inSection(m));
  const sectionItems = menu.filter(inSection).length;
  const section = sectionItems > 0 ? 0.6 + 0.4 * Math.min(1, sectionItems / Math.max(1, n) / 0.15) : 0;
  const share = n ? Math.min(1, matching.length / n / 0.2) : 0;
  const first = menu.findIndex((m) => re.test(m.name) || inSection(m));
  const early = first < 0 || !n ? 0 : first < 8 ? 1 : first < n * 0.25 ? 0.5 : 0;
  const popular = matching.some((m) => POPULAR.test(`${m.name} ${m.description ?? ""} ${m.section ?? ""}`)) ? 1 : 0;
  const ratedC = rated && rated[0] > 0 ? Math.min(1, rated[0] / 3) * (rated[1] / 100) : 0;
  const W = CENTRAL_WEIGHTS;
  const total = W.name * nameHit + W.section * section + W.share * share + W.early * early + W.popular * popular + W.rated * ratedC;
  return { name: nameHit, section, share, early, popular, rated: ratedC, total };
}
/** Several dishes: strong in ALL of them leads (geometric mean), strong in only one comes after (it still pays through the mean). */
export function combineCentrality(cs: number[]): number {
  if (cs.length === 0) return 0;
  const geo = Math.pow(cs.reduce((p, c) => p * Math.max(c, 0.001), 1), 1 / cs.length);
  return 0.7 * geo + 0.3 * (cs.reduce((s, c) => s + c, 0) / cs.length);
}

/* ---- Score ---- */
export type ScoredRow<R extends Tagged> = { r: R; mi: number; score: number; central: number[] };
export const WEIGHTS = { cuisine: 22, meal: 13, dish: 20, rating: 10, flavor: 10, distance: 25 } as const;
const RATING_K = 3; // a plate score counts like 3 phantom ratings of 50%, so two 100% ratings are not a 100% place
const CORE: Record<string, string[]> = {
  mexican: ["Mexican"], italian: ["Italian", "Pizza"], asian: ["Japanese", "Chinese", "Thai", "Korean", "Vietnamese", "Indian", "Asian"],
  american: ["American", "Burgers", "BBQ", "Steakhouse"], seafood: ["Seafood"], sweets: ["Bakery & Desserts", "Coffee & Tea"], med: ["Mediterranean"],
};
type Plated = { plateScore?: { percent: number | null; ratingCount?: number } | null };

/** Every hard filter of the funnel at once (the page applies them stage by stage so each question can count what is left). */
export function passesHard(r: Tagged, a: Answers, mi: number, miles: number): boolean {
  return mi <= miles && mealMatch(r, a.meals, a.day) && cuisineMatch(r, a.liked) && venueAllowed(r, a) && priceFits(r, a.priceMin, a.priceMax);
}

/**
 * Scores the places that passed the hard filters, best first. With dishes picked, `menus` must hold each place's
 * menu: a place without one, or where no picked dish reaches CENTRAL_MIN, is dropped (unknown is not a match).
 * `flavor` (0..1 per place id) is the signed-in reader's fit to their flavor wheel; omit it and its weight is dropped.
 */
export function rankFunnel<R extends Tagged & Plated>(
  rows: { r: R; mi: number }[],
  a: Answers,
  miles: number,
  menus: Record<string, MenuItem[] | undefined>,
  flavor?: Record<string, number>,
): ScoredRow<R>[] {
  const out: ScoredRow<R>[] = [];
  for (const { r, mi } of rows) {
    const parts: [number, number][] = [];
    const g = groupOf(r) ?? "";
    parts.push([WEIGHTS.cuisine, a.liked.length === 0 || (CORE[g] ?? []).includes(r.cuisine ?? "") ? 1 : 0.7]);
    if (a.meals.some((k) => k !== "sweet")) {
      let best = 0;
      for (const k of a.meals) {
        const m = MEALS.find((x) => x.key === k);
        if (!m || k === "sweet") continue;
        for (const [s, e] of openIntervals(r.hours, a.day)) best = Math.max(best, Math.min(e, m.to) - Math.max(s, m.from));
      }
      parts.push([WEIGHTS.meal, Math.min(1, best / 180)]);
    }
    let central: number[] = [];
    const menu = menus[r.id];
    if (a.dishPick.length > 0) {
      if (!menu || menu.length === 0) continue;
      central = a.dishPick.map((w) => centrality(w, r, menu).total);
      if (Math.max(...central) < CENTRAL_MIN) continue;
      parts.push([WEIGHTS.dish, Math.min(1, combineCentrality(central) / 0.7)]);
    }
    const n = r.plateScore?.ratingCount ?? 0;
    const pct = r.plateScore?.percent;
    parts.push([WEIGHTS.rating, (pct == null ? 50 : (pct * n + 50 * RATING_K) / (n + RATING_K)) / 100]);
    if (flavor && flavor[r.id] != null) parts.push([WEIGHTS.flavor, flavor[r.id]]);
    parts.push([WEIGHTS.distance, Math.max(0, 1 - mi / Math.max(miles, 0.5))]);
    const total = parts.reduce((s, [w]) => s + w, 0);
    let score = (parts.reduce((s, [w, v]) => s + w * v, 0) / total) * 100;
    if (!isFullPriceRange(a.priceMin, a.priceMax) && !r.priceBand) score *= 0.8; // unknown price: allowed, never ahead of a known fit
    if (!hasHours(r)) score *= 0.95;
    out.push({ r, mi, score, central });
  }
  return out.sort((x, y) => y.score - x.score);
}

/** Shuffle only inside bands of near-tied scores (within `band` points), so a re-roll varies the pick without
    ever putting a clearly worse fit above a clearly better one. */
export function rankScored<T extends { score: number }>(rows: T[], rnd: () => number, band = 3): T[] {
  const out: T[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i + 1;
    while (j < rows.length && rows[i].score - rows[j].score <= band) j++;
    out.push(...rows.slice(i, j).map((x) => ({ x, k: rnd() })).sort((p, q) => p.k - q.k).map((p) => p.x));
    i = j;
  }
  return out;
}
