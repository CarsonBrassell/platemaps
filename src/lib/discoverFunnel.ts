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

/** Does a place satisfy every answer given. Dish words need the place's menu, passed in (null = unknown). */
export function satisfies(r: FunnelRow, a: Answers, menu: string[] | null | undefined): boolean {
  if (!mealMatch(r, a.meals, a.day)) return false;
  if (!cuisineMatch(r, a.liked)) return false;
  if (!priceMatch(r, a.priceMin, a.priceMax)) return false;
  if (a.dishPick.length > 0 && !(menu && a.dishPick.some((w) => dishHas(menu, w)))) return false;
  return true;
}
