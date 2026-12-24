"use client";

import { BackMark } from "@/components/BackMark";
import { CoverImage } from "@/components/CoverImage";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { createContext, useContext, type RefObject } from "react";
import { Map as MapLibreMap, type GeoJSONSource } from "maplibre-gl";
import type { MapRestaurant } from "@/components/RestaurantMap";
import { PhoneFeedMapPanel } from "@/components/mobile/PhoneFeedMapPanel";
import { EMPTY_PLATE_SCORE } from "@/lib/plateScore";
import { LABEL as AX_LABELS } from "@/lib/tryNext";
import { useForMeAccess } from "@/lib/auth";
import { BookmarkIcon } from "@/components/icons";
import { SendToGroupButton } from "@/components/mobile/groups/SendToGroupButton";
import { NO_PICK_FILTERS, PickFiltersSheet, activePickFilters, type PickFilters } from "@/components/mobile/PhoneFlavorPickFilters";

/** Each flavor's own color for its label; dark enough to read on a white chip. */
const FLAVOR_COLORS: Record<string, string> = {
  spicy: "#C62828", sweetheat: "#D84315", sweet: "#C2185B", dessert: "#AD1457", fruity: "#C2185B",
  herbs: "#2E7D32", greens: "#2E7D32", fresh: "#388E3C", smoky: "#5D4037", charred: "#4E342E", lowslow: "#6D4C41",
  citrus: "#A66300", sour: "#5B8C00", pickled: "#5B8C00", salty: "#455A64", cured: "#455A64",
  bitter: "#556B2F", rich: "#8D4B1F", buttery: "#8D4B1F", cheese: "#B26A00", creamy: "#8D6E63", funky: "#6A1B9A",
  seafood: "#00695C", rawfish: "#00796B", meat: "#8E2B1E", redmeat: "#8E2B1E", fried: "#B26A00", warmspice: "#BF5A00",
};
import { BrandMark, WordMark } from "@/components/BrandMark";
import { useQueryParams } from "@/lib/queryString";
import { milesBetween } from "@/lib/geo";
import { brandKey } from "@/lib/brandName";
import { useMyLocation } from "@/lib/myLocation";
import { geoPermission } from "@/lib/geoClient";
import { MARKETS, withMarket } from "@/lib/market";
import { useMarket } from "@/lib/useMarket";
import type { RestaurantView } from "@/data/restaurantTypes";
import type { PlateScore } from "@/lib/plateScore";
import { CENTRAL_MIN, GROUPS, MEALS, PRICE_STOPS, centrality, groupOf as cuisineGroup, hasHours, inRange, isFullPriceRange, mealMatch, priceFits, rankFunnel, rankScored, sdDay, venueAllowed, type MenuItem } from "@/lib/discoverFunnel";
import { PhoneDiscoverHero } from "@/components/mobile/PhoneDiscoverHero";
import { DiscountsPage, DealsButton } from "@/components/mobile/PhoneDeals";

/**
 * The phone Discover screen: search, a pulsing discounts button, the recommended strip, the map with the
 * four-question funnel under it (meal, cuisine, price and distance, dish), a flavor row from the reader's own
 * flavor wheel, then every other restaurant, photo places first. Matching rules live in lib/discoverFunnel.ts.
 */

/* The thumbnail IS the Map tab's own component, so its embers, aura and night style are the real ones by
   construction. It is fed the places the quiz has left, and a pointer-proof cover keeps it a picture. */
const RestaurantMap = dynamic(() => import("@/components/RestaurantMap").then((m) => m.RestaurantMap), {
  ssr: false,
  loading: () => <div className="skeleton-dark h-full w-full rounded-2xl" />,
});

/** The green dot for the row under the list's thumb. RestaurantMap hands its mapRef to its searchField, so this
    rides in that slot, draws nothing of its own and just puts the dot on the real map. */
const FocusCtx = createContext<{ focus: { lat: number; lng: number } | null; frame: { lat: number; lng: number; zoom: number } }>({ focus: null, frame: { lat: 32.7415, lng: -117.1297, zoom: 12 } });
function FocusDot({ mapRef }: { mapRef: RefObject<MapLibreMap | null> }) {
  const { focus: f, frame } = useContext(FocusCtx);
  // Keep the thumbnail framed on the reader and the distance radius (unless a row is focused).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || f) return;
    map.easeTo({ center: [frame.lng, frame.lat], zoom: frame.zoom, duration: 400 });
  }, [frame.lat, frame.lng, frame.zoom, f, mapRef]);
  useEffect(() => {
    let off = false;
    const put = () => {
      const map = mapRef.current;
      if (off || !map || !map.isStyleLoaded()) return false;
      if (!map.getSource("ds-focus")) {
        map.addSource("ds-focus", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: "ds-focus-glow", type: "circle", source: "ds-focus", paint: { "circle-radius": 18, "circle-color": "#39ff14", "circle-opacity": 0.35, "circle-blur": 0.9 } });
        map.addLayer({ id: "ds-focus-dot", type: "circle", source: "ds-focus", paint: { "circle-radius": 8, "circle-color": "#39ff14", "circle-stroke-color": "#eaffe0", "circle-stroke-width": 2 } });
      }
      (map.getSource("ds-focus") as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: f ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [f.lng, f.lat] } }] : [],
      });
      if (f) map.easeTo({ center: [f.lng, f.lat], zoom: Math.max(map.getZoom(), 13), duration: 350 });
      return true;
    };
    if (put()) return;
    const t = setInterval(() => put() && clearInterval(t), 300);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [f, mapRef]);
  return null;
}

type Row = RestaurantView & { plateScore?: PlateScore };

/** One restaurant = one brand: a place and its other branches or duplicate listings share a key. Every row of this
    screen shows each key at most once, and no key appears in two rows. */
const brandOf = (r: Pick<Row, "id" | "name" | "neighborhood">) => brandKey(r.name, [r.neighborhood]) || r.id;

/** A fix farther than this from the chosen city is somewhere else: the city's own centre stands in. */
const MARKET_REACH_MI = 60;
/** Zoom that fits a circle of `mi` miles inside the thumbnail (about 140px of radius). */
const zoomForMiles = (mi: number, lat: number) => Math.max(9, Math.min(16, Math.log2((156543 * Math.cos((lat * Math.PI) / 180) * 140) / (mi * 1609.34))));
type Step = "meal" | "cuisine" | "range" | "dish" | "list";
const STEPS: Step[] = ["meal", "cuisine", "range", "dish", "list"];
const reached = (step: Step, at: Step) => STEPS.indexOf(step) >= STEPS.indexOf(at);

/**
 * Dish words for step 4, per cuisine group, so the chips follow what was picked in step 2.
 * Counts are places (not dishes) that serve at least one.
 */
const DISH_WORDS: Record<string, string[]> = {
  mexican: ["taco", "burrito", "quesadilla", "nachos", "enchilada", "tamale", "carnitas", "ceviche", "torta", "birria"],
  italian: ["pizza", "pasta", "lasagna", "risotto", "gnocchi", "calzone", "ravioli", "tiramisu", "parmigiana"],
  asian: ["ramen", "pho", "sushi", "curry", "noodle", "dumpling", "fried rice", "bao", "udon", "teriyaki", "pad thai", "bibimbap"],
  american: ["burger", "wings", "fries", "steak", "sandwich", "ribs", "brisket", "hot dog", "pancake", "omelet"],
  seafood: ["fish", "shrimp", "oyster", "crab", "lobster", "poke", "clam", "salmon", "tuna"],
  sweets: ["cake", "cookie", "croissant", "latte", "ice cream", "donut", "muffin", "coffee"],
  med: ["falafel", "hummus", "gyro", "kebab", "shawarma", "salad", "pita"],
};
const UNCOUNTABLE = new Set(["pasta", "sushi", "pho", "ramen", "nachos", "fish", "ceviche", "risotto", "poke", "coffee", "fried rice", "ice cream", "pad thai", "curry", "steak", "birria", "carnitas", "tiramisu", "brisket"]);
const dishLabel = (w: string) => { const c = w[0].toUpperCase() + w.slice(1); return UNCOUNTABLE.has(w) || w.endsWith("s") ? c : /(ch|sh|x)$/.test(w) ? c + "es" : c + "s"; };

const priceText = (lo: number, hi: number) => {
  const a = PRICE_STOPS[lo - 1], b = PRICE_STOPS[hi - 1];
  return b.to === Infinity ? `$${a.from} and up` : `$${a.from} to $${b.to}`;
};
/** Only covers PlateMaps hosts. `restaurants.photo` is already filtered by displayablePhoto() in lib/db.ts. */
const photoOf = (r: Row) => r.photo;
/** PlateMaps data only. Yelp/Google stars are never shown and never used to rank. */
const quality = (r: Row) => (photoOf(r) ? 1000 : 0) + (r.plateScore?.percent != null ? 100 + r.plateScore.percent : 0);
const plateLabel = (r: Row) => (r.plateScore?.percent != null ? `${r.plateScore.percent}%` : null);

/** Seeded PRNG so one press of Done gives one stable order. */
function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A photo card. `chip` is the white caption strip; `tall` sizes it. */
function Photo({ r, mi, note, title, pct, cover, className = "" }: { r: Row; mi?: number; note?: string; title?: string; pct?: string; cover?: string | null; className?: string }) {
  return (
    <Link
      href={`/m/restaurant/${r.id}`}
      className={`relative block overflow-hidden rounded-2xl bg-[#e8e8ea] [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}
    >
      <CoverImage src={cover !== undefined ? cover : photoOf(r)} />
      <span className="absolute inset-x-2 bottom-2 flex flex-col rounded-xl bg-white px-3 py-2">
        <span className="truncate font-display text-base font-semibold text-zinc-900">{title ?? r.name}</span>
        <span className="flex justify-between gap-2">
          <span className="truncate text-xs text-zinc-500">{note ?? [r.cuisine, r.neighborhood].filter(Boolean).join(" · ")}</span>
          <span className="mono-label shrink-0 text-pm-orange-text">
            {[pct ?? plateLabel(r), mi != null ? `${mi.toFixed(1)} mi` : null].filter(Boolean).join(" · ")}
          </span>
        </span>
      </span>
    </Link>
  );
}

function Title({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div className="mb-3">
      <h2 className="font-display text-2xl font-semibold text-zinc-900">{children}</h2>
      {sub && <p className="text-sm text-pm-grey-text">{sub}</p>}
    </div>
  );
}

/** The spots left on the map. Whichever row is at the top is the focused one; the map shows it as a green dot. */
function SpotList({ items, focusId, onFocus }: { items: { r: Row; mi: number }[]; focusId: string | null; onFocus: (id: string) => void }) {
  const ref = useRef<HTMLUListElement>(null);
  const ROW = 56;
  return (
    <ul
      ref={ref}
      onScroll={(e) => {
        const i = Math.min(items.length - 1, Math.max(0, Math.round(e.currentTarget.scrollTop / ROW)));
        const id = items[i]?.r.id;
        if (id && id !== focusId) onFocus(id);
      }}
      className="mt-1 flex min-h-0 flex-1 snap-y snap-mandatory flex-col overflow-y-auto overscroll-contain"
    >
      {items.length === 0 && <li className="text-xs text-pm-grey-text">Nothing left. Try a wider price range or distance.</li>}
      {items.map(({ r, mi }) => {
        const on = r.id === focusId;
        return (
          <li key={r.id} className="shrink-0 snap-start" style={{ height: ROW }}>
            {/* The whole row opens the restaurant on its menu. The green dot still follows the row at the top of the
                list as it scrolls (onScroll above), so a tap never has to be the thing that moves the map. */}
            <Link
              href={`/m/restaurant/${r.id}#full-menu`}
              className={`flex h-[52px] w-full items-center gap-2 rounded-lg px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-[#d9ffd0]" : "bg-white"}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-xs font-semibold leading-tight text-zinc-900 sm:text-base">{r.name}</span>
                <span className="mono-label block truncate text-[9px] text-zinc-500 sm:text-xs">
                  {r.cuisine} · {mi.toFixed(1)} mi · {plateLabel(r) ?? "Not rated yet"}{r.priceBand ? ` · ${r.priceBand}` : ""}
                </span>
              </span>
              <span className="mono-label shrink-0 text-[10px] text-pm-orange-text">Menu →</span>
            </Link>
          </li>
        );
      })}
      <li className="shrink-0" style={{ height: 160 }} aria-hidden="true" />
    </ul>
  );
}

/** Two-thumb range: two overlaid inputs, only the thumbs take the pointer. */
function DualRange({ min, max, lo, hi, onChange }: { min: number; max: number; lo: number; hi: number; onChange: (a: number, b: number) => void }) {
  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  return (
    <div className="dual relative h-11">
      <style>{`input.big{-webkit-appearance:none;appearance:none;background:transparent;height:44px}input.big::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:#e4e4e7}input.big::-webkit-slider-thumb{-webkit-appearance:none;width:30px;height:30px;margin-top:-13px;border-radius:9999px;background:var(--pm-orange);border:2px solid #fff}input.big::-moz-range-thumb{width:26px;height:26px;border-radius:9999px;background:var(--pm-orange);border:2px solid #fff}.dual input{position:absolute;inset:0;width:100%;height:100%;margin:0;background:transparent;pointer-events:none;-webkit-appearance:none;appearance:none}.dual input::-webkit-slider-thumb{pointer-events:auto;-webkit-appearance:none;width:30px;height:30px;border-radius:9999px;background:var(--pm-orange);border:2px solid #fff}.dual input::-moz-range-thumb{pointer-events:auto;width:26px;height:26px;border-radius:9999px;background:var(--pm-orange);border:2px solid #fff}.dual input::-webkit-slider-runnable-track{background:transparent}`}</style>
      <div className="absolute inset-x-2 top-1/2 h-1 -translate-y-1/2 rounded-full bg-zinc-200" />
      <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-pm-orange" style={{ left: `calc(${pct(lo)}% * 0.9 + 5%)`, right: `calc(${100 - pct(hi)}% * 0.9 + 5%)` }} />
      <input type="range" min={min} max={max} step={1} value={lo} aria-label="Lowest price" onChange={(e) => onChange(Math.min(Number(e.target.value), hi), hi)} />
      <input type="range" min={min} max={max} step={1} value={hi} aria-label="Highest price" onChange={(e) => onChange(lo, Math.max(Number(e.target.value), lo))} />
    </div>
  );
}

/** Optional places for an "Ask Platey" entry point (sample pages only; the real page passes none). */
export type DiscoverSlots = { searchRight?: React.ReactNode; afterSearch?: React.ReactNode; cravingsTop?: React.ReactNode; mapOverlay?: React.ReactNode;
  /** Ask Platey replaces the map quiz: "off" removes the whole section, "mapOnly" keeps the map and drops the questions. */ quiz?: "off" | "mapOnly"; cravingsTitle?: string; cravingsSub?: string; quizFirst?: boolean; afterMap?: React.ReactNode;
  /** The map as the top of the page with Platey on the craving bar (PhoneDiscoverHero). Takes the place of the logo row, the search box and the quiz. */ onAsk?: (q: string) => void };

export function PhoneDiscoverFunnel({ slots = {} }: { slots?: DiscoverSlots }) {
  const [all, setAll] = useState<Row[]>([]);
  const [miles, setMiles] = useState(15);
  const [shown, setShown] = useState(12);
  // The funnel: pick a few cuisines -> price range + distance -> the places left.
  const [step, setStep] = useState<Step>("meal");
  const [dealsOpen, setDealsOpen] = useState(false);
  const [meals, setMeals] = useState<string[]>([]);
  const [dishPick, setDishPick] = useState<string[]>([]);
  const [menuMap, setMenuMap] = useState<Record<string, MenuItem[]>>({});
  const [liked, setLiked] = useState<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [priceMin, setPriceMin] = useState(1);
  const [priceMax, setPriceMax] = useState(5);
  const loc = useMyLocation();
  /* Where the person already said yes to location, follow them live so the map frame, distances and the
     expanded map open on where they are now, not a saved spot or the default centre. Never raises a prompt:
     with no answer yet or a refusal this does nothing, and the map asks for itself when it opens. */
  const requestLoc = loc.request;
  useEffect(() => {
    let live = true;
    void geoPermission().then((p) => { if (live && p === "granted") requestLoc(); });
    return () => { live = false; };
  }, [requestLoc]);
  const fixLat = loc.fix?.lat;
  const fixLng = loc.fix?.lng;
  const market = useMarket();
  const center = useMemo(() => {
    const home = MARKETS[market].center;
    if (fixLat == null || fixLng == null) return home;
    const fix = { lat: fixLat, lng: fixLng };
    return milesBetween(fix, home) <= MARKET_REACH_MI ? fix : home;
  }, [fixLat, fixLng, market]);

  /* Search. The feed hands a term over as /m?q=, so that seeds the box; typing filters the loaded list locally. */
  const qParam = useQueryParams().get("q") ?? "";
  const [term, setTerm] = useState(qParam);
  const [seenQ, setSeenQ] = useState(qParam);
  if (seenQ !== qParam) {
    setSeenQ(qParam);
    setTerm(qParam);
  }
  const needle = term.trim().toLowerCase();
  const searching = needle.length > 0;
  const hits = useMemo(() => {
    if (!needle) return [];
    const words = needle.split(/\s+/);
    return all
      .filter((r) => {
        const hay = `${r.name} ${r.cuisine ?? ""} ${r.neighborhood ?? ""}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .map((r) => ({ r, mi: milesBetween(center, r) }))
      .sort((a, b) => (a.r.name.toLowerCase().startsWith(needle) ? 0 : 1) - (b.r.name.toLowerCase().startsWith(needle) ? 0 : 1) || a.mi - b.mi)
      .slice(0, 30);
  }, [all, needle, center]);

  /* The craving bar goes to Platey, so a restaurant's name typed there needs its own way through: the nearest
     place with a word that starts the way the typing does. */
  const nameMatch = (typed: string) => {
    const w = typed.toLowerCase();
    let best: Row | null = null;
    let bestAt = Infinity;
    for (const r of all) {
      const n = r.name.toLowerCase();
      if (!n.startsWith(w) && !(w.length > 3 && n.includes(` ${w}`))) continue;
      const d = milesBetween(center, r) + (n.startsWith(w) ? 0 : 50);
      if (d < bestAt) {
        best = r;
        bestAt = d;
      }
    }
    return best;
  };

  const [expanded, setExpanded] = useState(false);
  const [feedPosts, setFeedPosts] = useState<unknown[] | null>(null);
  const [mapSource, setMapSource] = useState<"discover" | "friends">("discover");
  // Opening the map puts the app's real Map tab over this page. The page stays mounted underneath, so
  // scroll position and the quiz are exactly as they were when it closes.
  useEffect(() => {
    if (!expanded) return;
    const y = window.scrollY;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      window.scrollTo(0, y);
    };
  }, [expanded]);
  useEffect(() => {
    if (!expanded || feedPosts) return;
    fetch(withMarket("/api/posts/discover", market))
      .then((r) => r.json())
      .then((d) => setFeedPosts(d.posts ?? []))
      .catch(() => setFeedPosts([]));
  }, [expanded, feedPosts, market]);

  useEffect(() => {
    /* `live` matters: the first render is San Diego's (the server cannot know the device's city), so a Denver
       phone asks twice, and San Diego's far larger answer lands second. Only the current city's may be kept. */
    let live = true;
    fetch(withMarket("/api/restaurants", market)).then((r) => r.json()).then((d) => live && setAll(d.restaurants ?? [])).catch(() => {});
    return () => {
      live = false;
    };
  }, [market]);

  /* One row per brand (nearest branch), within `miles` by great-circle distance, then the quality gate.
     The gate reads photos, plate scores and review counts, which is San Diego's data. A Denver row has none of
     the three yet and is listed only once it has a real menu, so there the listing itself is the gate. */
  const near = useMemo(
    () =>
      inRange(all, center, miles)
        .filter(({ r }) => market !== "sd" || photoOf(r) || r.plateScore?.percent != null || (r.reviewCount ?? 0) > 20)
        .sort((a, b) => quality(b.r) - b.mi * 4 - (quality(a.r) - a.mi * 4)),
    [all, center, miles, market],
  );
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);

  /* The funnel as stages, so each question can count what the earlier ones left. Today in San Diego decides the meal. */
  const day = useMemo(() => sdDay(new Date()), []);
  const timed = meals.some((m) => m !== "sweet");
  const noHours = useMemo(() => (timed ? near.filter(({ r }) => !hasHours(r)).length : 0), [near, timed]);
  const afterMeal = useMemo(() => near.filter(({ r }) => mealMatch(r, meals, day)), [near, meals, day]);
  const afterCuisine = useMemo(
    () => afterMeal.filter(({ r }) => (liked.length === 0 || (!!cuisineGroup(r) && liked.includes(cuisineGroup(r) as string))) && venueAllowed(r, { meals, liked })),
    [afterMeal, liked, meals],
  );
  const noPrice = useMemo(() => (reached(step, "range") && !isFullPriceRange(priceMin, priceMax) ? afterCuisine.filter(({ r }) => !r.priceBand).length : 0), [afterCuisine, step, priceMin, priceMax]);
  const afterPrice = useMemo(
    () => (reached(step, "range") ? afterCuisine.filter(({ r }) => priceFits(r, priceMin, priceMax)) : afterCuisine),
    [afterCuisine, step, priceMin, priceMax],
  );
  /* What is left, scored (cuisine fit, open for the meal, how central each picked dish is to the place, PlateMaps
     rating, closeness) and ordered best first. With a dish picked, a place whose menu is not loaded or where the
     dish is only a minor item drops out: unknown is not a match. See rankFunnel in lib/discoverFunnel.ts. */
  const answers = useMemo(() => ({ meals, liked, priceMin, priceMax, dishPick: reached(step, "dish") ? dishPick : [], day }), [meals, liked, priceMin, priceMax, dishPick, step, day]);
  const mapScored = useMemo(() => rankFunnel(afterPrice, answers, miles, menuMap), [afterPrice, answers, miles, menuMap]);
  const mapRows = useMemo(() => mapScored.map(({ r, mi }) => ({ r, mi })), [mapScored]);

  /* Dish chips: fetch the menu items of EVERY place still in (in batches under the route's cap of 500), so a
     dish answer is matched against real menu data for the whole set, never just its first few hundred. */
  useEffect(() => {
    if (step !== "dish") return;
    const todo = afterPrice.map(({ r }) => r.id).filter((id) => !(id in menuMap));
    if (todo.length === 0) return;
    let live = true;
    (async () => {
      for (let i = 0; i < todo.length && live; i += 100) {
        const ids = todo.slice(i, i + 100);
        try {
          const d = (await (await fetch(`/api/restaurants/dishes?ids=${ids.join(",")}`)).json()) as { dishes?: Record<string, { name: string; section?: string; description?: string }[]> };
          if (!live) return;
          setMenuMap((m) => {
            const next = { ...m };
            for (const id of ids) next[id] = (d.dishes?.[id] ?? []).map((x, order) => ({ name: x.name, section: x.section ?? null, description: x.description ?? null, order }));
            return next;
          });
        } catch {
          return;
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [step, afterPrice, menuMap]);

  const dishChips = useMemo(() => {
    const groups = liked.length > 0 ? liked : Object.keys(DISH_WORDS);
    const vocab = [...new Set(groups.flatMap((g) => DISH_WORDS[g] ?? []))];
    const counts = new Map<string, number>();
    for (const { r } of afterPrice) {
      const menu = menuMap[r.id];
      if (!menu || menu.length === 0) continue;
      /* Counted the way the results are: places where the dish is central, not places with one such item. */
      for (const w of vocab) if (centrality(w, r, menu).total >= CENTRAL_MIN) counts.set(w, (counts.get(w) ?? 0) + 1);
    }
    return [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [afterPrice, menuMap, liked]);

  const focusedRow = useMemo(() => near.find(({ r }) => r.id === focusId)?.r ?? null, [near, focusId]);

  const frame = useMemo(() => ({ lat: center.lat, lng: center.lng, zoom: zoomForMiles(miles, center.lat) }), [center.lat, center.lng, miles]);
  const thumbRestaurants = useMemo<MapRestaurant[]>(
    () => mapRows.map(({ r }) => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, rating: r.rating, hours: r.hours, plateScore: r.plateScore ?? EMPTY_PLATE_SCORE })),
    [mapRows],
  );
  const focusPt = step === "list" && focusedRow ? { lat: focusedRow.lat, lng: focusedRow.lng } : null;
  const focusKey = focusPt ? `${focusPt.lat},${focusPt.lng}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const focusStable = useMemo(() => focusPt, [focusKey]);

  /* Top strip */
  /* "What we recommend" is the best-rated plates in the app (PlateMaps ratings, 2+ ratings each, from
     /api/discover/top-plates), best first, ties by closeness. Each plate is one card; no plates, no strip. */
  const [topPlates, setTopPlates] = useState<{ restaurantId: string; dishName: string; average: number; ratings: number; photo: string | null }[]>([]);
  useEffect(() => {
    let live = true;
    fetch(withMarket("/api/discover/top-plates", market))
      .then((r) => (r.ok ? r.json() : { plates: [] }))
      .then((d: { plates?: typeof topPlates }) => live && setTopPlates(d.plates ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [market]);
  const recommended = useMemo(
    () =>
      topPlates
        .map((p) => {
          const r = byId.get(p.restaurantId);
          return r ? { r, p, pct: Math.round(p.average), mi: milesBetween(center, r) } : null;
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
        /* The server sends them in display order: the pinned picks, then the ranking. Do not re-sort. */
        .filter((x, i, arr) => arr.findIndex((y) => brandOf(y.r) === brandOf(x.r)) === i)
        .slice(0, 10),
    [topPlates, byId, center],
  );

  /* Deck order: the cuisines with the most places nearby first. */
  const deck = useMemo(() => {
    const count = new Map<string, number>();
    for (const { r } of afterMeal) {
      const g = cuisineGroup(r);
      if (g) count.set(g, (count.get(g) ?? 0) + 1);
    }
    return GROUPS.filter((g) => count.has(g.key))
      .sort((a, b) => (count.get(b.key) ?? 0) - (count.get(a.key) ?? 0))
      .map((g) => ({ ...g, n: count.get(g.key) ?? 0 }));
  }, [afterMeal]);

  const [seed, setSeed] = useState(1);
  const list = useMemo(() => rankScored(mapScored, mulberry32(seed)).slice(0, 60), [mapScored, seed]);

  const toggle = (key: string) =>
    setLiked((l) => (l.includes(key) ? l.filter((k) => k !== key) : [...l, key]));
  const restart = () => {
    setStep("meal");
    setLiked([]);
    setMeals([]);
    setFocusId(null);
    setPriceMin(1);
    setPriceMax(5);
    setDishPick([]);
  };

  /* Flavor profile: one row per prominent flavor from the person's own flavor wheel (same data as the profile
     screen), each with ONE restaurant carrying that flavor. The restaurant rotates daily: the route orders the
     candidates by a hash of the local day, the caller and the flavor. No wheel (signed out, or under three flavors) hides the section. */
  const [wheelKeys, setWheelKeys] = useState<string[] | null>(null);
  const [flavorCands, setFlavorCands] = useState<{ flavor: string; label: string; ids: { id: string; miles: number; dish: string; photo: string }[]; fallback: { id: string; dish: string }[] }[]>([]);
  /* "Based on your flavor profile": the Try next picks (lib/tryNext.ts, the same formula as the profile's Try next
     cards: every dish scored against the whole wheel, one per restaurant, places already posted skipped). They come
     with the wheel itself, so this one request feeds both. The per-flavor row above is only the fallback when the
     formula has no picks for this person. */
  type TryPick = { dish: string; spot: string; ing: string; fl: [string, number][]; from: [string, string][]; restaurantId?: string; photo?: string | null };
  const [tryNext, setTryNext] = useState<TryPick[]>([]);
  /* Looks good / Not for me, the same reactions as the profile's Try next cards (POST /api/account/try-next, which
     only For me accounts may call, so only they get the buttons). Looks good saves the dish to Saved; Not for me
     drops it here at once and from the formula's next run. */
  const forMe = useForMeAccess();
  const pickKey = (dish: string, spot: string) => `${spot.trim().toLowerCase()}|${dish.trim().toLowerCase()}`;
  const [wanted, setWanted] = useState<Set<string>>(new Set());
  const [passed, setPassed] = useState<Set<string>>(new Set());
  /* Filters on these picks (Calvin 2026-12-14; For me accounts while it is tried out). Applying asks the server to
     run the same formula narrowed first (POST /api/account/flavor-picks); distance is measured from the screen's
     own centre, the person's location when we have it. With no filter on, the unfiltered picks show as before. */
  const [pickFilters, setPickFilters] = useState<PickFilters>(NO_PICK_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filteredPicks, setFilteredPicks] = useState<TryPick[] | null>(null);
  const [filtering, setFiltering] = useState(false);
  const filterReq = useRef(0);
  const pickFiltersOn = activePickFilters(pickFilters);
  /* One request per filter combination and place: kept for the visit, and shared while it is still running, so the
     sheet can start it the moment an option is tapped and Show picks usually finds it ready. */
  const pickRequests = useRef(new Map<string, Promise<TryPick[]>>());
  const picksFor = (f: PickFilters): Promise<TryPick[]> => {
    const key = JSON.stringify([f, center.lat, center.lng]);
    let p = pickRequests.current.get(key);
    if (!p) {
      p = fetch("/api/account/flavor-picks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: center.lat, lng: center.lng, miles: f.miles, price: f.price, kind: f.kind }),
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ next?: TryPick[] }>) : { next: [] }))
        .then((d) => d.next ?? [])
        .catch(() => {
          pickRequests.current.delete(key);
          return [] as TryPick[];
        });
      pickRequests.current.set(key, p);
    }
    return p;
  };
  const prefetchPicks = (f: PickFilters) => {
    if (activePickFilters(f).length > 0) void picksFor(f);
  };
  const applyPickFilters = async (next: PickFilters) => {
    setPickFilters(next);
    setFiltersOpen(false);
    const req = ++filterReq.current;
    if (activePickFilters(next).length === 0) {
      setFilteredPicks(null);
      setFiltering(false);
      return;
    }
    setFiltering(true);
    const picks = await picksFor(next);
    if (req !== filterReq.current) return;
    setFilteredPicks(picks);
    setFiltering(false);
  };
  useEffect(() => {
    if (!forMe) return;
    let live = true;
    fetch("/api/account/saved")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: { kind: string; dish?: string; spot?: string }[] }) => {
        if (!live) return;
        setWanted(new Set((d.items ?? []).flatMap((it) => (it.kind === "dish" && it.dish && it.spot ? [pickKey(it.dish, it.spot)] : []))));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [forMe]);
  const reactTo = async (p: TryPick, reaction: "want" | "pass" | "clear") => {
    const k = pickKey(p.dish, p.spot);
    try {
      const res = await fetch("/api/account/try-next", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dish: p.dish,
          spot: p.spot,
          reaction,
          card: { flavors: p.fl.slice(0, 2).map(([n]) => n), from: p.from[0] ?? null, restaurantId: p.restaurantId ?? null },
        }),
      });
      if (!res.ok) return;
    } catch {
      return;
    }
    if (reaction === "pass") setPassed((x) => new Set(x).add(k));
    else
      setWanted((x) => {
        const n = new Set(x);
        if (reaction === "want") n.add(k);
        else n.delete(k);
        return n;
      });
  };
  useEffect(() => {
    let live = true;
    fetch("/api/account/flavor-wheel")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { wheel?: { wheel?: [string, number, number][]; next?: TryPick[] } | null } | null) => {
        if (live) setTryNext(d?.wheel?.next ?? []);
        const byLabel = new Map(Object.entries(AX_LABELS).map(([k, v]) => [v.toLowerCase(), k]));
        const keys = (d?.wheel?.wheel ?? [])
          .filter((w) => w[1] > 0)
          .sort((a, b) => b[1] - a[1])
          .map((w) => byLabel.get(w[0].toLowerCase()))
          .filter((k): k is string => !!k)
          .slice(0, 5);
        if (live) setWheelKeys(keys.length >= 3 ? keys : []);
      })
      .catch(() => live && setWheelKeys([]));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!wheelKeys || wheelKeys.length < 3 || tryNext.length > 0) return;
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    fetch(`/api/discover/flavor-picks?flavors=${wheelKeys.join(",")}&day=${day}&lat=${center.lat}&lng=${center.lng}`)
      .then((r) => (r.ok ? r.json() : { picks: [] }))
      .then((j) => setFlavorCands(j.picks ?? []))
      .catch(() => {});
  }, [wheelKeys, center.lat, center.lng, tryNext.length]);
  const flavorRows = useMemo(() => {
    const taken = new Set<string>(recommended.map((x) => brandOf(x.r)));
    const out: { key: string; label: string; r: Row; mi: number; dish: string; photo: string | null }[] = [];
    for (const c of flavorCands) {
      // A dish with its own photo first (nearest ring first, daily order inside it); a dish with no photo only when none is left.
      const pick =
        c.ids.map((x) => ({ r: byId.get(x.id), dish: x.dish, photo: x.photo as string | null })).find((x) => x.r && !taken.has(brandOf(x.r))) ??
        c.fallback.map((x) => ({ r: byId.get(x.id), dish: x.dish, photo: null as string | null })).find((x) => x.r && !taken.has(brandOf(x.r)));
      if (!pick || !pick.r) continue;
      taken.add(brandOf(pick.r));
      out.push({ key: c.flavor, label: c.label, r: pick.r, mi: milesBetween(center, pick.r), dish: pick.dish, photo: pick.photo });
    }
    return out;
  }, [flavorCands, byId, center, recommended]);
  const tryRows = useMemo(() => {
    const keyOf = new Map(Object.entries(AX_LABELS).map(([k, v]) => [v.toLowerCase(), k]));
    /* First on the screen now, so it no longer gives way to What we recommend; that strip skips these brands instead. */
    const taken = new Set<string>();
    const out: { r: Row; mi: number; dish: string; photo: string | null; pick: TryPick; bars: { label: string; key: string; v: number }[] }[] = [];
    for (const n of filteredPicks ?? tryNext) {
      const r = n.restaurantId ? byId.get(n.restaurantId) : undefined;
      if (!r || taken.has(brandOf(r)) || passed.has(pickKey(n.dish, n.spot))) continue;
      taken.add(brandOf(r));
      const bars = [...n.fl]
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([label, v]) => ({ label, key: keyOf.get(label.toLowerCase()) ?? "", v: Math.min(10, v) }));
      out.push({ r, mi: milesBetween(center, r), dish: n.dish, photo: n.photo ?? null, pick: n, bars });
    }
    return out.slice(0, 10);
  }, [tryNext, filteredPicks, byId, center, passed]);
  const tryBrands = new Set(tryRows.map((x) => brandOf(x.r)));
  const recommendedShown = recommended.filter((x) => !tryBrands.has(brandOf(x.r)));
  const flavorPicks = tryRows.length > 0 ? tryRows : flavorRows;

  /* The rest, in a zig-zag */
  const usedBrands = new Set([...recommended, ...flavorPicks].map((x) => brandOf(x.r)));
  // Photos first, and the first 8 are always photo covers: if fewer than 8 in-range places have one, the
  // nearest photo places beyond the range fill the front. Closeness / PlateMaps-score order breaks ties.
  // A brand already shown above (recommended, flavor) or earlier in the wall never appears again.
  const wallBrands = new Set(usedBrands);
  const withPhoto = new Map<string, { r: Row; mi: number }>();
  for (const x of near) {
    const k = brandOf(x.r);
    if (photoOf(x.r) && !wallBrands.has(k)) {
      wallBrands.add(k);
      withPhoto.set(x.r.id, x);
    }
  }
  if (withPhoto.size < 8) {
    const extra = all
      .filter((r) => photoOf(r) && !withPhoto.has(r.id))
      .map((r) => ({ r, mi: milesBetween(center, r) }))
      .sort((a, b) => a.mi - b.mi);
    for (const x of extra) {
      if (withPhoto.size >= 8) break;
      const k = brandOf(x.r);
      if (wallBrands.has(k)) continue;
      wallBrands.add(k);
      withPhoto.set(x.r.id, x);
    }
  }
  const rest = [...withPhoto.values(), ...near.filter(({ r }) => !withPhoto.has(r.id) && !wallBrands.has(brandOf(r)))];
  const rows: (typeof rest)[] = [];
  for (let i = 0; i < Math.min(shown, rest.length); i += 2) rows.push(rest.slice(i, i + 2));

  const mapPicture = (
          <>
            {/* The real map as a picture: its own controls hidden, and the cover below takes every touch so a swipe is the page's. */}
            <div className="h-full [&>div]:h-full [&_.map-fun-tiles]:h-full [&_.map-fun-tiles]:rounded-none [&_.maplibregl-ctrl]:hidden" aria-hidden="true">
              <FocusCtx.Provider value={{ focus: focusStable, frame }}>
                <RestaurantMap restaurants={thumbRestaurants} commentsByRestaurant={{}} mode="discover" searchField={FocusDot} openingView={frame} />
              </FocusCtx.Provider>
            </div>
            <button type="button" onClick={() => setExpanded(true)} aria-label="Open the map" className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-pm-orange" style={{ touchAction: "pan-y" }} />
          </>
  );
  const mapFull = expanded && (
            <div className="fixed inset-0 z-[60] bg-[#191c22]" style={{ ["--phone-nav-space" as string]: "1rem" }}>
              <PhoneFeedMapPanel
                posts={(feedPosts ?? []) as never}
                source={mapSource}
                onSourceChange={setMapSource}
                isSignedIn={false}
                onVote={() => {}}
                onHeart={() => {}}
                onOpenPost={() => setExpanded(false)}
                openingView={{ lat: center.lat, lng: center.lng, zoom: 12 }}
              />
              <button type="button" onClick={() => setExpanded(false)} className="mono-label absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-20 min-h-11 rounded-sm px-1 text-[12px] font-semibold text-white [text-shadow:0_1px_3px_#000,0_0_8px_#000] focus-visible:outline-2 focus-visible:outline-pm-orange">
                Close map
              </button>
            </div>
          );

  const quizBlock = slots.quiz === "off" ? null : (<>
        {/* 3. Map on top, the funnel below it */}
        <div className="mt-8">
          {slots.cravingsTop}
          <Title sub={slots.cravingsSub ?? "Answer 4 quick questions and we will find you a place to eat."}>{slots.cravingsTitle ?? "Find your cravings"}</Title>
        </div>
        <div className="rounded-3xl bg-white p-2 sm:p-3">
          <div className={`relative overflow-hidden rounded-2xl bg-[#191c22] sm:h-96 ${slots.quiz === "mapOnly" ? "h-[22rem]" : "h-72"}`}>
            {mapPicture}
            {slots.quiz !== "mapOnly" && <span className="mono-label pointer-events-none absolute left-2 top-2 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-white">{mapRows.length} places</span>}
            {slots.quiz !== "mapOnly" && <span className="mono-label pointer-events-none absolute right-2 top-2 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-white">Tap to open map</span>}
            {slots.mapOverlay}
          </div>
          {mapFull}

          <div className={`mt-2 rounded-2xl bg-[#F7F4EC] p-3 sm:p-4 ${slots.quiz === "mapOnly" ? "hidden" : ""}`}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="mono-label text-[11px] text-pm-orange-text">
                {step === "meal" ? "1 of 4 · Meal" : step === "cuisine" ? "2 of 4 · Cuisine" : step === "range" ? "3 of 4 · Price and distance" : step === "dish" ? "4 of 4 · What sounds good" : "Left on the map"}
              </p>
              <p className="font-mono text-xs text-zinc-900">{mapRows.length} places left</p>
            </div>

            {step === "meal" && (
              <>
                <p className="mt-1 text-sm text-pm-grey-text">When are you eating? Pick any.</p>
                {noHours > 0 && <p className="mt-1 text-xs text-pm-grey-text">{noHours} places with no listed hours are left out of timed meals.</p>}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {MEALS.map((m) => {
                    const on = meals.includes(m.key);
                    return (
                      <button key={m.key} type="button" aria-pressed={on} onClick={() => setMeals((x) => (x.includes(m.key) ? x.filter((k) => k !== m.key) : [...x, m.key]))} className={`flex min-h-14 flex-col items-start justify-center rounded-xl px-3 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-pm-orange text-white" : "bg-white text-zinc-900"}`}>
                        <span className="font-display text-base font-semibold leading-tight">{m.label}</span>
                        <span className={`text-[10px] leading-tight ${on ? "text-white/85" : "text-zinc-500"}`}>{m.line}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex gap-2">
                  
                  <button type="button" onClick={() => { loc.request(); setStep("cuisine"); }} className="mono-label min-h-12 flex-1 rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Next</button>
                </div>
              </>
            )}

            {step === "cuisine" && (
              <>
                <p className="mt-1 text-sm text-pm-grey-text">What kind of food? Pick any.</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {deck.map((g) => {
                    const on = liked.includes(g.key);
                    return (
                      <button key={g.key} type="button" aria-pressed={on} onClick={() => toggle(g.key)} className={`flex min-h-14 flex-col items-start justify-center rounded-xl px-3 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-pm-orange text-white" : "bg-white text-zinc-900"}`}>
                        <span className="font-display text-base font-semibold leading-tight">{g.label}</span>
                        <span className={`mono-label text-[10px] ${on ? "text-white/85" : "text-zinc-500"}`}>{g.n} places</span>
                      </button>
                    );
                  })}
                  {deck.length === 0 && <p className="col-span-2 text-sm text-pm-grey-text">Nothing matches that meal here. Go back.</p>}
                </div>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setStep("meal")} className="inline-flex min-h-12 w-20 shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-zinc-900 transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-pm-orange"><BackMark /></button>
                  <button type="button" onClick={() => { setStep("range"); }} className="mono-label min-h-12 flex-1 rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Next</button>
                </div>
              </>
            )}

            {step === "range" && (
              <>
                <p className="mt-2 font-mono text-sm text-zinc-900">Price {priceText(priceMin, priceMax)}</p>
                {noPrice > 0 && <p className="text-xs text-pm-grey-text">{noPrice} places list no price, so they are ranked lower while the range is narrowed.</p>}
                <DualRange min={1} max={5} lo={priceMin} hi={priceMax} onChange={(a, b) => { setPriceMin(a); setPriceMax(b); }} />
                <div className="flex justify-between font-mono text-[10px] text-zinc-500">
                  {PRICE_STOPS.map((p) => (<span key={p.label}>{p.from}{p.to === Infinity ? "+" : ""}</span>))}
                </div>
                <p className="mt-2 font-mono text-sm text-zinc-900">Distance {miles} mi</p>
                <input type="range" min={0.5} max={25} step={0.5} value={miles} onChange={(e) => setMiles(Number(e.target.value))} aria-label="Distance in miles" className="big w-full" />
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setStep("cuisine")} className="inline-flex min-h-12 w-20 shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-zinc-900 transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-pm-orange"><BackMark /></button>
                  <button type="button" onClick={() => { setStep("dish"); }} className="mono-label min-h-12 flex-1 rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Next</button>
                </div>
              </>
            )}

            {step === "dish" && (
              <>
                <p className="mt-1 text-xs text-pm-grey-text">What sounds good? Pick any.</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {dishChips.length === 0 && <p className="text-sm text-pm-grey-text">Loading menus...</p>}
                  {dishChips.map(([w, n]) => {
                    const on = dishPick.includes(w);
                    return (
                      <button key={w} type="button" aria-pressed={on} onClick={() => setDishPick((x) => (x.includes(w) ? x.filter((k) => k !== w) : [...x, w]))} className={`min-h-9 rounded-full px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-pm-orange text-white" : "bg-white text-zinc-900"}`}>
                        {dishLabel(w)} <span className={`font-mono text-[10px] ${on ? "text-white/85" : "text-zinc-500"}`}>{n}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setStep("range")} className="inline-flex min-h-12 w-20 shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-zinc-900 transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-pm-orange"><BackMark /></button>
                  <button type="button" onClick={() => { { const ns = Math.floor(Math.random() * 2 ** 31); setSeed(ns); setFocusId(rankScored(mapScored, mulberry32(ns))[0]?.r.id ?? null); } setStep("list"); }} className="mono-label min-h-12 flex-1 rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Done</button>
                </div>
              </>
            )}

            {step === "list" && (
              <div className="mt-1 flex h-72 flex-col">
                <SpotList items={list} focusId={focusId} onFocus={setFocusId} />
              </div>
            )}

            {step !== "meal" && (
              <button type="button" onClick={restart} className="mono-label mt-1 min-h-11 text-[11px] text-pm-orange-text underline">
                Start over
              </button>
            )}
          </div>
          {slots.afterMap}
        </div>

  </>);

  return (
    <div className="min-h-dvh w-full pb-6">
      {slots.onAsk ? (
        <>
          <PhoneDiscoverHero map={mapPicture} onAsk={slots.onAsk} startText={term} onClear={() => setTerm("")} match={nameMatch} />
          {mapFull}
        </>
      ) : (
      <header className="px-4 pb-3 pt-4">
        <span className="flex items-center gap-2.5 text-[22px]">
          <BrandMark className="h-11 w-auto" />
          <WordMark tone="dark" />
        </span>
      </header>
      )}
      <div className="px-4">
        {/* Search, then the pulsing deals button (opens the live codes page) */}
        {!slots.onAsk && <div className="flex items-center gap-2">
        <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-white px-4">
          <span aria-hidden className="text-pm-grey-text">⌕</span>
          <input
            type="search"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Search restaurants, cuisines…"
            aria-label="Search restaurants, cuisines and neighborhoods"
            className="min-w-0 flex-1 bg-transparent text-[16px] text-zinc-900 outline-none placeholder:text-pm-grey-text"
          />
          {term && (
            <button type="button" onClick={() => setTerm("")} aria-label="Clear search" className="-mr-2 flex h-11 w-9 shrink-0 items-center justify-center text-pm-grey-text focus-visible:outline-2 focus-visible:outline-pm-orange">✕</button>
          )}
        </label>
        {slots.searchRight}
        </div>}
        {slots.afterSearch}
        <div className={slots.onAsk ? "mb-3" : "mt-2 mb-4"}><DealsButton plain={!!slots.onAsk} onClick={() => setDealsOpen(true)} /></div>
        {dealsOpen && <DiscountsPage overlay onBack={() => setDealsOpen(false)} />}
        {searching ? (
          <div>
            <Title sub={all.length === 0 ? "Loading restaurants…" : `${hits.length}${hits.length === 30 ? "+" : ""} ${hits.length === 1 ? "place" : "places"}`}>Results</Title>
            <ul className="flex flex-col gap-2">
              {hits.map(({ r, mi }) => (
                <li key={r.id}>
                  <Link href={`/m/restaurant/${r.id}`} className="flex min-h-14 flex-col justify-center rounded-2xl bg-white px-4 py-2 focus-visible:outline-2 focus-visible:outline-pm-orange">
                    <span className="truncate font-display text-base font-semibold text-zinc-900">{r.name}</span>
                    <span className="mono-label truncate text-[11px] text-pm-grey-text">{[r.cuisine, r.neighborhood, `${mi.toFixed(1)} mi`].filter(Boolean).join(" · ")}</span>
                  </Link>
                </li>
              ))}
              {hits.length === 0 && all.length > 0 && <li className="py-6 text-center text-sm text-pm-grey-text">Nothing matches that. Try a cuisine or a neighborhood.</li>}
            </ul>
          </div>
        ) : (
        <>
        {slots.quizFirst && quizBlock}
        {slots.quiz === "off" && slots.cravingsTop && <div className="mt-8">{slots.cravingsTop}</div>}
        {/* 1. Based on your flavor profile, first on the screen: the Try next formula's picks, each with the dish's own
              flavor bars (its scores out of 10). Without picks, the old one-per-flavor row stands in. */}
        {tryRows.length > 0 || pickFiltersOn.length > 0 ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <h2 className="flex min-h-11 items-center font-display text-2xl font-semibold text-zinc-900">Picked for you</h2>
              {forMe && (
                <button
                  type="button"
                  onClick={() => setFiltersOpen(true)}
                  aria-haspopup="dialog"
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-1 text-[15px] font-medium text-[#3f3728] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange"
                >
                  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M4 8h8M18 8h2M4 16h2M12 16h8" />
                    <circle cx="15" cy="8" r="2.6" />
                    <circle cx="9" cy="16" r="2.6" />
                  </svg>
                  Filters
                  {pickFiltersOn.length > 0 && (
                    <span className="font-mono text-[13px] font-semibold text-pm-orange-text">{pickFiltersOn.length}</span>
                  )}
                </button>
              )}
            </div>
            {pickFiltersOn.length > 0 && (
              <div className="-mt-1 mb-3 flex flex-wrap gap-1.5">
                {pickFiltersOn.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => void applyPickFilters({ ...pickFilters, [c.key]: null })}
                    aria-label={`Remove filter ${c.label}`}
                    className="min-h-8 rounded-full bg-white px-3 font-mono text-[11px] text-pm-orange-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange"
                  >
                    {c.label} ×
                  </button>
                ))}
              </div>
            )}
            {filtersOpen && (
              <PickFiltersSheet initial={pickFilters} onDraft={prefetchPicks} onApply={(next) => void applyPickFilters(next)} onClose={() => setFiltersOpen(false)} />
            )}
            {filtering && tryRows.length === 0 ? (
              <p className="rounded-2xl bg-white p-4 text-sm text-zinc-600">Finding picks…</p>
            ) : tryRows.length === 0 ? (
              <p className="rounded-2xl bg-white p-4 text-sm text-zinc-600">No picks match these filters. Try a wider distance or another price.</p>
            ) : (
            <ul aria-busy={filtering} className={`-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-2 transition-opacity motion-reduce:transition-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0 ${filtering ? "opacity-40" : ""}`}>
              {tryRows.map(({ r, mi, dish, photo, pick, bars }) => (
                /* Card 1 (Calvin, 2026-12-22): the words and the flavor bars carry it, because most dishes have no
                   photo yet. One that has gets it as a strip across the top, with two bars instead of four. */
                <li key={`${r.id}:${dish}`} className="relative flex w-72 shrink-0 snap-start scroll-ml-4 flex-col overflow-hidden rounded-2xl bg-white">
                  <SendToGroupButton restaurantId={r.id} dishName={dish} className={`absolute right-1.5 top-1.5 z-10 text-zinc-800 ${photo ? "bg-white/95" : ""}`} />
                  <Link href={`/m/restaurant/${r.id}`} className="flex flex-1 flex-col overflow-hidden rounded-2xl [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange">
                    {photo && (
                      <span className="relative block h-[98px] shrink-0 bg-pm-tone-1">
                        <CoverImage src={photo} compact />
                      </span>
                    )}
                    <span className={`block flex-1 px-4 ${photo ? "pb-3 pt-[11px]" : "pb-3.5 pt-4"}`}>
                      <span className={`line-clamp-2 block font-display text-[22px] font-semibold leading-[1.15] tracking-[-0.01em] text-zinc-900 ${photo ? "" : "pr-9"}`}>{dish}</span>
                      <span className="mt-1 flex items-baseline gap-2 text-sm text-[#6b6456]">
                        <span className="truncate">{r.name}</span>
                        <span className="shrink-0 font-mono text-[13px] font-semibold text-pm-orange-text">
                          {[`${mi.toFixed(1)} mi`, plateLabel(r)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {!photo && pick.ing && <span className="mt-[9px] line-clamp-2 block text-sm leading-[1.4] text-zinc-600">{pick.ing.replace(/\s*\|\s*/g, ", ")}</span>}
                      <span className={`flex flex-col gap-[9px] ${photo ? "mt-2.5" : "mt-3.5"}`} aria-label={`Flavors: ${bars.map((x) => `${x.label} ${x.v.toFixed(1)} of 10`).join(", ")}`}>
                        {bars.slice(0, photo ? 2 : 4).map((x) => (
                          <span key={x.label} className="grid grid-cols-[72px_1fr_28px] items-center">
                            <span className="truncate pr-1.5 text-[13.5px] leading-tight text-[#3f3a30]">{x.label}</span>
                            <span className="h-[7px] overflow-hidden rounded-full bg-[#EFEAE0]">
                              <span className="block h-full rounded-full" style={{ width: `${x.v * 10}%`, background: FLAVOR_COLORS[x.key] ?? "#A8481A" }} />
                            </span>
                            <span className="text-right font-mono text-[13px] font-semibold leading-none text-[#5b5344]">{x.v.toFixed(1)}</span>
                          </span>
                        ))}
                      </span>
                    </span>
                  </Link>
                  {forMe && (
                    <span className="flex gap-2 px-3 pb-3">
                      <button
                        type="button"
                        onClick={() => void reactTo(pick, "pass")}
                        className="min-h-11 flex-1 rounded-full bg-[#F7F4EC] px-3 text-sm font-medium text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange"
                      >
                        Not for me
                      </button>
                      <button
                        type="button"
                        aria-pressed={wanted.has(pickKey(pick.dish, pick.spot))}
                        onClick={() => void reactTo(pick, wanted.has(pickKey(pick.dish, pick.spot)) ? "clear" : "want")}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-pm-orange px-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange focus-visible:ring-offset-2"
                      >
                        <BookmarkIcon filled={wanted.has(pickKey(pick.dish, pick.spot))} className="h-4 w-4" />
                        {wanted.has(pickKey(pick.dish, pick.spot)) ? "Saved" : "Looks good"}
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            )}
          </div>
        ) : (
          flavorRows.length > 0 && (
          <div className="mt-8">
            <Title sub="One pick for each flavor you lean toward. Fresh every day.">Your flavor profile</Title>
            <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
              {flavorRows.map(({ key, label, r, mi, dish, photo }) => (
                <li key={key} className="w-40 shrink-0 snap-start scroll-ml-4">
                  <Link href={`/m/restaurant/${r.id}`} className="block overflow-hidden rounded-2xl bg-white [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
                    <span className="relative block h-40 bg-[#e8e8ea]">
                      <CoverImage src={photo} compact />
                      <span className="mono-label absolute left-2 top-2 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold" style={{ color: FLAVOR_COLORS[key] ?? "#A8481A" }}>
                        {label}
                      </span>
                    </span>
                    <span className="block px-3 py-2">
                      <span className="block truncate font-display text-base font-semibold text-zinc-900">{dish}</span>
                      <span className="block truncate text-xs text-zinc-500">{r.name}</span>
                      <span className="mono-label block truncate text-[10px] text-pm-orange-text">
                        {[`${mi.toFixed(1)} mi`, plateLabel(r)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )
        )}

        {/* 2. What we recommend, across the whole screen */}
        {recommendedShown.length > 0 && (
          <div className={tryRows.length > 0 || flavorRows.length > 0 ? "mt-8" : ""}>
            <Title sub="The highest rated plates on PlateMaps">What we recommend</Title>
            <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
              {recommendedShown.map(({ r, p, pct, mi }) => (
                <Photo key={`${r.id}:${p.dishName}`} r={r} mi={mi} title={p.dishName} note={r.name} pct={`${pct}%`} cover={p.photo} className="h-64 w-72 shrink-0 sm:w-80" />
              ))}
            </div>
          </div>
        )}

        {!slots.quizFirst && quizBlock}

        {/* 4. The rest, zig-zag */}
        <div className="mt-10">
          <Title sub="Everything else near you">All restaurants</Title>
          <div className="flex flex-col gap-3">
            {rows.map((pair, i) => (
              <div key={i} className="grid grid-cols-12 gap-3">
                {pair.map(({ r, mi }, j) => {
                  const wide = (i + j) % 2 === 0;
                  const firstWide = i % 2 === 0;
                  const span = (j === 0) === firstWide ? "col-span-7" : "col-span-5";
                  void wide;
                  return <Photo key={r.id} r={r} mi={mi} className={`${span} h-52 md:h-64`} />;
                })}
              </div>
            ))}
          </div>
          {shown < rest.length && (
            <button
              type="button"
              onClick={() => setShown((n) => n + 12)}
              className="mono-label mx-auto mt-6 block min-h-11 rounded-full bg-pm-orange px-6 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              Show more
            </button>
          )}
        </div>
        </>
        )}
      </div>
    </div>
  );
}
