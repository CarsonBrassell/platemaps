/*
 * Which city the app is showing. Every city lives in one `restaurants` table,
 * told apart by its `market` column, and every list of restaurants, and every
 * feed of posts about them, is read for exactly one of them: a Denver row in a
 * San Diego list is a pin 830 miles off the map and a card nobody near it can
 * visit.
 *
 * Adding a city is one entry in `CITIES`, keyed by the value its rows carry in
 * `restaurants.market`. The type, the parser and the picker in phone Settings
 * all read from it.
 *
 * The choice is the device's, kept in localStorage, and travels to the server
 * as `?market=denver` on the list requests. It is a query parameter rather than
 * a cookie on purpose: those responses are cached at the edge by URL, and a
 * cookie the cache does not key on would hand one city's list to the other.
 * San Diego sends no parameter at all, so its URLs, and their cache entries,
 * are exactly what they were before Denver existed.
 *
 * No imports and no React here: the server reads `parseMarket` and the bounds,
 * and `useMarket` (the hook) lives in lib/useMarket.ts.
 */
type City = {
  label: string;
  /** The state, so two cities with one name can be told apart in the picker. */
  region: string;
  center: { lat: number; lng: number };
  /** [west, south, east, north]: how far the map may pan. */
  bounds: [number, number, number, number];
  /** Where the map opens and reframes to when nothing narrower is asked. */
  core: [number, number, number, number];
};

const CITIES = {
  sd: {
    label: "San Diego",
    region: "California",
    center: { lat: 32.7415, lng: -117.1297 },
    bounds: [-117.42, 32.5, -116.35, 33.3],
    core: [-117.3, 32.58, -116.9, 33.22],
  },
  denver: {
    label: "Denver",
    region: "Colorado",
    center: { lat: 39.7392, lng: -104.9903 },
    bounds: [-105.75, 39.1, -104.3, 40.35],
    core: [-105.2, 39.55, -104.75, 39.95],
  },
} satisfies Record<string, City>;

export type Market = keyof typeof CITIES;

export const DEFAULT_MARKET: Market = "sd";

export const MARKETS: Record<Market, City> = CITIES;

/** Every city, A to Z, the order the picker lists them in. */
export const MARKET_ORDER = (Object.keys(CITIES) as Market[]).sort((a, b) =>
  MARKETS[a].label.localeCompare(MARKETS[b].label),
);

/** An unknown or missing value is San Diego, never an error. */
export function parseMarket(value: string | null | undefined): Market {
  return MARKET_ORDER.find((m) => m === value) ?? DEFAULT_MARKET;
}

/** The city a point is in, by the bounds above; the nearest center where two overlap. Null: a place we do not cover. */
export function marketAt(at: { lat: number; lng: number }): Market | null {
  const off = (m: Market) => {
    const { lat, lng } = MARKETS[m].center;
    return Math.hypot(at.lat - lat, (at.lng - lng) * Math.cos((lat * Math.PI) / 180));
  };
  return (
    MARKET_ORDER.filter((m) => {
      const [west, south, east, north] = MARKETS[m].bounds;
      return at.lng >= west && at.lng <= east && at.lat >= south && at.lat <= north;
    }).sort((a, b) => off(a) - off(b))[0] ?? null
  );
}

export const MARKET_STORAGE_KEY = "pm_market";
export const MARKET_EVENT = "pm:market";

/** The device's city. San Diego on the server and wherever storage is unavailable. */
export function readMarket(): Market {
  if (typeof window === "undefined") return DEFAULT_MARKET;
  try {
    return parseMarket(window.localStorage.getItem(MARKET_STORAGE_KEY));
  } catch {
    return DEFAULT_MARKET;
  }
}

export function writeMarket(market: Market) {
  if (typeof window === "undefined") return;
  try {
    if (market === DEFAULT_MARKET) window.localStorage.removeItem(MARKET_STORAGE_KEY);
    else window.localStorage.setItem(MARKET_STORAGE_KEY, market);
  } catch {
    /* Private mode: the choice lasts until the page goes. */
  }
  window.dispatchEvent(new Event(MARKET_EVENT));
}

/** Adds the city to a list request. San Diego is left untouched; see the note at the top. */
export function withMarket(url: string, market: Market = readMarket()): string {
  if (market === DEFAULT_MARKET) return url;
  return `${url}${url.includes("?") ? "&" : "?"}market=${market}`;
}
