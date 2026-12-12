"use client";

import { PostFirstPlate } from "@/components/RestaurantPhoto";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { createContext, useContext, type RefObject } from "react";
import { Map as MapLibreMap, type GeoJSONSource } from "maplibre-gl";
import type { MapRestaurant } from "@/components/RestaurantMap";
import { PhoneFeedMapPanel } from "@/components/mobile/PhoneFeedMapPanel";
import { EMPTY_PLATE_SCORE } from "@/lib/plateScore";
import { LABEL as AX_LABELS } from "@/lib/tryNext";

/** Each flavor's own color for its label; dark enough to read on a white chip. */
const FLAVOR_COLORS: Record<string, string> = {
  spicy: "#C62828", sweetheat: "#D84315", sweet: "#C2185B", dessert: "#AD1457", fruity: "#C2185B",
  herbs: "#2E7D32", greens: "#2E7D32", fresh: "#388E3C", smoky: "#5D4037", charred: "#4E342E", lowslow: "#6D4C41",
  citrus: "#A66300", sour: "#5B8C00", pickled: "#5B8C00", salty: "#455A64", cured: "#455A64",
  bitter: "#556B2F", rich: "#8D4B1F", buttery: "#8D4B1F", cheese: "#B26A00", creamy: "#8D6E63", funky: "#6A1B9A",
  seafood: "#00695C", rawfish: "#00796B", meat: "#8E2B1E", redmeat: "#8E2B1E", fried: "#B26A00", warmspice: "#BF5A00",
};
const SAMPLE_FLAVORS = ["spicy", "sweet", "herbs", "smoky", "citrus"];
import { Header } from "@/components/Header";
import { milesBetween } from "@/lib/geo";
import { useMyLocation } from "@/lib/myLocation";
import type { RestaurantView } from "@/data/restaurantTypes";
import type { PlateScore } from "@/lib/plateScore";
import { DRAFT_PHOTOS } from "./photos";
import { CodesPage, DealsButton, Search } from "../discover-deals/DealsBar";

/**
 * DRAFT: split Discover. "What we recommend" strip across the top, then a
 * quiz square beside a map square (miles slider under the map), one flavor
 * category, where friends have been eating (sample friends when there are
 * none, so the layout is never an empty state), then every other restaurant in
 * a zig-zag. Nothing imports this; deleting the folder removes it. Dev only.
 */

/* The thumbnail IS the Map tab's own component, so its embers, aura and night style are the real ones by
   construction. It is fed the places the quiz has left, and a pointer-proof cover keeps it a picture. */
const RestaurantMap = dynamic(() => import("@/components/RestaurantMap").then((m) => m.RestaurantMap), {
  ssr: false,
  loading: () => <div className="skeleton-dark h-full w-full rounded-2xl" />,
});

/** The green dot for the row under the list's thumb. RestaurantMap hands its mapRef to its searchField, so this
    rides in that slot, draws nothing of its own and just puts the dot on the real map. */
const FocusCtx = createContext<{ lat: number; lng: number } | null>(null);
function FocusDot({ mapRef }: { mapRef: RefObject<MapLibreMap | null> }) {
  const f = useContext(FocusCtx);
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

const DEFAULT_CENTER = { lat: 32.7157, lng: -117.1611 };
/** The swipe deck's cards. Each is a craving that stands for several canonical cuisines. */
const GROUPS: { key: string; label: string; line: string; cuisines: string[] }[] = [
  { key: "mexican", label: "Mexican", line: "Tacos, burritos, mariscos", cuisines: ["Mexican", "Latin American"] },
  { key: "italian", label: "Italian", line: "Pasta, pizza, red sauce", cuisines: ["Italian", "Pizza"] },
  { key: "asian", label: "Asian", line: "Ramen, sushi, pho, curry", cuisines: ["Asian", "Chinese", "Japanese", "Thai", "Korean", "Vietnamese", "Indian"] },
  { key: "american", label: "American", line: "Burgers, BBQ, sandwiches", cuisines: ["American", "Burgers", "Barbecue", "Sandwiches"] },
  { key: "seafood", label: "Seafood", line: "Fish, shrimp, oysters", cuisines: ["Seafood"] },
  { key: "sweets", label: "Coffee & sweets", line: "Pastry, coffee, dessert", cuisines: ["Bakery & Desserts", "Coffee & Tea"] },
  { key: "med", label: "Mediterranean", line: "Mezze, kebabs, falafel", cuisines: ["Mediterranean", "Greek", "Vegetarian"] },
];

type Step = "meal" | "cuisine" | "range" | "dish" | "list";
const STEPS: Step[] = ["meal", "cuisine", "range", "dish", "list"];
const reached = (step: Step, at: Step) => STEPS.indexOf(step) >= STEPS.indexOf(at);

/**
 * Meal of the day. SWAP POINT: one function. Uses real opening hours when a place has them (does
 * any service window overlap the meal) and falls back to cuisine when it has none.
 */
const MEALS = [
  { key: "breakfast", label: "Breakfast", line: "6 to 11am", from: 6 * 60, to: 11 * 60 },
  { key: "lunch", label: "Lunch", line: "11am to 3pm", from: 11 * 60, to: 15 * 60 },
  { key: "dinner", label: "Dinner", line: "5 to 10pm", from: 17 * 60, to: 22 * 60 },
  { key: "late", label: "Late night", line: "After 10pm", from: 22 * 60, to: 28 * 60 },
  { key: "sweet", label: "Coffee & dessert", line: "Any time", from: -1, to: -1 },
] as const;
const MORNING = ["Breakfast & Brunch", "Coffee & Tea", "Bakery & Desserts"];
const SWEET = ["Coffee & Tea", "Bakery & Desserts"];
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(2));
function mealMatch(r: Row, keys: string[]): boolean {
  const c = r.cuisine ?? "";
  return keys.some((k) => {
    const m = MEALS.find((x) => x.key === k);
    if (!m) return false;
    if (k === "sweet") return SWEET.includes(c);
    if (r.hours?.length) {
      return r.hours.some((slot) => {
        const start = mins(slot.start);
        let end = mins(slot.end);
        if (slot.overnight || end <= start) end += 24 * 60;
        return start < m.to && end > m.from;
      });
    }
    if (k === "breakfast") return MORNING.includes(c);
    if (k === "lunch") return c !== "Bars" && !SWEET.includes(c);
    if (k === "dinner") return !MORNING.includes(c);
    return c === "Bars";
  });
}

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
const dishLabel = (w: string) => { const c = w[0].toUpperCase() + w.slice(1); return UNCOUNTABLE.has(w) || w.endsWith("s") ? c : c + "s"; };
const dishHas = (names: string[], word: string) => names.some((n) => n.includes(word));

/** Price slider stops, in dollars one person spends. Our data only knows four bands, so a place passes when its band overlaps the chosen range. */
const PRICE_STOPS = [
  { label: "$0 to 10", from: 0, to: 10 },
  { label: "$10 to 20", from: 10, to: 20 },
  { label: "$20 to 30", from: 20, to: 30 },
  { label: "$30 to 50", from: 30, to: 50 },
  { label: "$50+", from: 50, to: Infinity },
];
const BAND_RANGE: Record<string, [number, number]> = { $: [0, 15], $$: [15, 30], $$$: [30, 60], $$$$: [60, Infinity] };
const priceText = (lo: number, hi: number) => {
  const a = PRICE_STOPS[lo - 1], b = PRICE_STOPS[hi - 1];
  return b.to === Infinity ? `$${a.from} and up` : `$${a.from} to $${b.to}`;
};
function priceMatch(r: Row, lo: number, hi: number): boolean {
  if (!r.priceBand) return true; // unknown price: keep
  const [bl, bh] = BAND_RANGE[r.priceBand];
  return bl < PRICE_STOPS[hi - 1].to && bh > PRICE_STOPS[lo - 1].from;
}


const photoOf = (r: Row) => r.photo ?? DRAFT_PHOTOS[r.id];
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
/** Weighted random order of the best POOL matches (better rank = more likely early), then the rest as ranked. */
const POOL = 30;
function varied<T>(rows: T[], seed: number): T[] {
  const rnd = mulberry32(seed);
  const pool = rows.slice(0, POOL).map((x, i) => ({ x, k: Math.pow(rnd(), 1 / (1 / (1 + i * 0.08))) }));
  pool.sort((a, b) => b.k - a.k);
  return [...pool.map((p) => p.x), ...rows.slice(POOL)];
}

/** A photo card. `chip` is the white caption strip; `tall` sizes it. */
function Photo({ r, mi, note, className = "" }: { r: Row; mi?: number; note?: string; className?: string }) {
  return (
    <Link
      href={`/restaurant/${r.id}`}
      className={`relative block overflow-hidden rounded-2xl bg-pm-orange-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}
    >
      {photoOf(r) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoOf(r)} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      ) : (
        <PostFirstPlate />
      )}
      <span className="absolute inset-x-2 bottom-2 flex flex-col rounded-xl bg-white px-3 py-2">
        <span className="truncate font-display text-base font-semibold text-zinc-900">{r.name}</span>
        <span className="flex justify-between gap-2">
          <span className="truncate text-xs text-zinc-500">{note ?? [r.cuisine, r.neighborhood].filter(Boolean).join(" · ")}</span>
          <span className="mono-label shrink-0 text-pm-orange-text">
            {[plateLabel(r), mi != null ? `${mi.toFixed(1)} mi` : null].filter(Boolean).join(" · ")}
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
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                // Select only. Never scroll: not the page, not this list.
                onFocus(r.id);
              }}
              className={`flex h-[52px] w-full flex-col justify-center rounded-lg px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-[#d9ffd0]" : "bg-white"}`}
            >
              <span className="truncate font-display text-xs font-semibold leading-tight text-zinc-900 sm:text-base">{r.name}</span>
              <span className="mono-label truncate text-[9px] text-zinc-500 sm:text-xs">
                {r.cuisine} · {mi.toFixed(1)} mi · {plateLabel(r) ?? "Not rated yet"}{r.priceBand ? ` · ${r.priceBand}` : ""}
              </span>
            </button>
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

export default function DiscoverSplitDraft() {
  const [all, setAll] = useState<Row[]>([]);
  const [miles, setMiles] = useState(2);
  const [shown, setShown] = useState(12);
  // The funnel: pick a few cuisines -> price range + distance -> the places left.
  const [step, setStep] = useState<Step>("meal");
  const [dealsOpen, setDealsOpen] = useState(false);
  const [meals, setMeals] = useState<string[]>([]);
  const [dishPick, setDishPick] = useState<string[]>([]);
  const [dishMap, setDishMap] = useState<Record<string, string[]>>({});
  const [liked, setLiked] = useState<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [priceMin, setPriceMin] = useState(1);
  const [priceMax, setPriceMax] = useState(5);
  const loc = useMyLocation();
  const fixLat = loc.fix?.lat;
  const fixLng = loc.fix?.lng;
  const center = useMemo(
    () => (fixLat != null && fixLng != null ? { lat: fixLat, lng: fixLng } : DEFAULT_CENTER),
    [fixLat, fixLng],
  );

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
    fetch("/api/posts/discover")
      .then((r) => r.json())
      .then((d) => setFeedPosts(d.posts ?? []))
      .catch(() => setFeedPosts([]));
  }, [expanded, feedPosts]);

  useEffect(() => {
    fetch("/api/restaurants").then((r) => r.json()).then((d) => setAll(d.restaurants ?? [])).catch(() => {});
  }, []);

  const near = useMemo(
    () =>
      all
        .filter((r) => photoOf(r) || r.plateScore?.percent != null || (r.reviewCount ?? 0) > 20)
        .map((r) => ({ r, mi: milesBetween(center, r) }))
        .filter((x) => x.mi <= miles)
        .sort((a, b) => quality(b.r) - b.mi * 4 - (quality(a.r) - a.mi * 4)),
    [all, center, miles],
  );
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);

  const groupOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of GROUPS) for (const c of g.cuisines) m.set(c, g.key);
    return m;
  }, []);

  /* The funnel as stages, so each question can count what the earlier ones left. */
  const afterMeal = useMemo(() => near.filter(({ r }) => meals.length === 0 || mealMatch(r, meals)), [near, meals]);
  const afterCuisine = useMemo(
    () =>
      afterMeal.filter(({ r }) => {
        const g = r.cuisine ? groupOf.get(r.cuisine) : undefined;
        return liked.length === 0 || (!!g && liked.includes(g));
      }),
    [afterMeal, liked, groupOf],
  );
  const afterPrice = useMemo(
    () => (reached(step, "range") ? afterCuisine.filter(({ r }) => priceMatch(r, priceMin, priceMax)) : afterCuisine),
    [afterCuisine, step, priceMin, priceMax],
  );
  const mapRows = useMemo(
    () =>
      reached(step, "dish") && dishPick.length > 0
        ? afterPrice.filter(({ r }) => {
            const names = dishMap[r.id];
            return !!names && dishPick.some((w) => dishHas(names, w));
          })
        : afterPrice,
    [afterPrice, step, dishPick, dishMap],
  );

  /* Dish chips: fetch the menu items of the places that are still in, count words. */
  useEffect(() => {
    if (step !== "dish") return;
    const ids = afterPrice.slice(0, 400).map(({ r }) => r.id).filter((id) => !(id in dishMap));
    if (ids.length === 0) return;
    let live = true;
    fetch(`/api/restaurants/dishes?ids=${ids.join(",")}`)
      .then((r) => r.json())
      .then((d: { dishes?: Record<string, { name: string }[]> }) => {
        if (!live) return;
        setDishMap((m) => {
          const next = { ...m };
          for (const id of ids) next[id] = (d.dishes?.[id] ?? []).map((x) => x.name.toLowerCase());
          return next;
        });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [step, afterPrice, dishMap]);

  const dishChips = useMemo(() => {
    const groups = liked.length > 0 ? liked : Object.keys(DISH_WORDS);
    const vocab = [...new Set(groups.flatMap((g) => DISH_WORDS[g] ?? []))];
    const counts = new Map<string, number>();
    for (const { r } of afterPrice) {
      const names = dishMap[r.id];
      if (!names) continue;
      for (const w of vocab) if (dishHas(names, w)) counts.set(w, (counts.get(w) ?? 0) + 1);
    }
    return [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [afterPrice, dishMap, liked]);

  const focusedRow = useMemo(() => near.find(({ r }) => r.id === focusId)?.r ?? null, [near, focusId]);

  const thumbRestaurants = useMemo<MapRestaurant[]>(
    () => mapRows.map(({ r }) => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, rating: r.rating, hours: r.hours, plateScore: r.plateScore ?? EMPTY_PLATE_SCORE })),
    [mapRows],
  );
  const focusPt = step === "list" && focusedRow ? { lat: focusedRow.lat, lng: focusedRow.lng } : null;
  const focusKey = focusPt ? `${focusPt.lat},${focusPt.lng}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const focusStable = useMemo(() => focusPt, [focusKey]);

  /* Top strip */
  const recommended = near.slice(0, 8);

  /* Deck order: the cuisines with the most places nearby first. */
  const deck = useMemo(() => {
    const count = new Map<string, number>();
    for (const { r } of afterMeal) {
      const g = r.cuisine ? groupOf.get(r.cuisine) : undefined;
      if (g) count.set(g, (count.get(g) ?? 0) + 1);
    }
    return GROUPS.filter((g) => count.has(g.key))
      .sort((a, b) => (count.get(b.key) ?? 0) - (count.get(a.key) ?? 0))
      .map((g) => ({ ...g, n: count.get(g.key) ?? 0 }));
  }, [afterMeal, groupOf]);

  const [seed, setSeed] = useState(1);
  const list = useMemo(() => varied(mapRows, seed).slice(0, 60), [mapRows, seed]);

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
     candidates by a hash of the local day, the caller and the flavor. No wheel (signed out) shows sample flavors. */
  const [wheelKeys, setWheelKeys] = useState<string[] | null>(null);
  const [flavorCands, setFlavorCands] = useState<{ flavor: string; label: string; ids: { id: string; miles: number }[]; fallback: string[] }[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/account/flavor-wheel?lite=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { wheel?: { wheel?: [string, number, number][] } | null } | null) => {
        const byLabel = new Map(Object.entries(AX_LABELS).map(([k, v]) => [v.toLowerCase(), k]));
        const keys = (d?.wheel?.wheel ?? [])
          .filter((w) => w[1] > 0)
          .sort((a, b) => b[1] - a[1])
          .map((w) => byLabel.get(w[0].toLowerCase()))
          .filter((k): k is string => !!k)
          .slice(0, 5);
        if (live) setWheelKeys(keys.length >= 3 ? keys : SAMPLE_FLAVORS);
      })
      .catch(() => live && setWheelKeys(SAMPLE_FLAVORS));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!wheelKeys) return;
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    fetch(`/api/drafts/flavor-picks?flavors=${wheelKeys.join(",")}&day=${day}&lat=${center.lat}&lng=${center.lng}&photo=${Object.keys(DRAFT_PHOTOS).join(",")}`)
      .then((r) => r.json())
      .then((j) => setFlavorCands(j.picks ?? []))
      .catch(() => {});
  }, [wheelKeys, center.lat, center.lng]);
  const flavorRows = useMemo(() => {
    const taken = new Set<string>();
    const out: { key: string; label: string; r: Row; mi: number }[] = [];
    for (const c of flavorCands) {
      // A place with a photo first (nearest ring first, daily order inside it); a no-photo match only when none is left.
      const withPhoto = c.ids.map((x) => byId.get(x.id)).filter((r): r is Row => !!r && !taken.has(r.id) && !!photoOf(r));
      const plain = c.fallback.map((id) => byId.get(id)).filter((r): r is Row => !!r && !taken.has(r.id));
      const r = withPhoto[0] ?? plain[0];
      if (!r) continue;
      taken.add(r.id);
      out.push({ key: c.flavor, label: c.label, r, mi: milesBetween(center, r) });
    }
    return out;
  }, [flavorCands, byId, center]);
  const flavorPicks = flavorRows;

  /* The rest, in a zig-zag */
  const used = new Set([...recommended, ...flavorPicks].map((x) => ("r" in x ? x.r.id : "")));
  // Photos first, and the first 8 are always photo covers: if fewer than 8 in-range places have one, the
  // nearest photo places beyond the range fill the front. Closeness / PlateMaps-score order breaks ties.
  const usedIds = new Set(used);
  const withPhoto = new Map<string, { r: Row; mi: number }>();
  for (const x of near) if (!usedIds.has(x.r.id) && photoOf(x.r)) withPhoto.set(x.r.id, x);
  if (withPhoto.size < 8) {
    all
      .filter((r) => photoOf(r) && !usedIds.has(r.id) && !withPhoto.has(r.id))
      .map((r) => ({ r, mi: milesBetween(center, r) }))
      .sort((a, b) => a.mi - b.mi)
      .slice(0, 8 - withPhoto.size)
      .forEach((x) => withPhoto.set(x.r.id, x));
  }
  const rest = [...withPhoto.values(), ...near.filter(({ r }) => !usedIds.has(r.id) && !withPhoto.has(r.id))];
  const rows: (typeof rest)[] = [];
  for (let i = 0; i < Math.min(shown, rest.length); i += 2) rows.push(rest.slice(i, i + 2));

  return (
    <div className="mx-auto w-full max-w-6xl pb-20">
      <Header />
      <div className="px-4 pt-2 sm:px-6">
        {/* Search, then the pulsing deals button (opens the live codes page) */}
        <Search />
        <div className="mt-2 mb-4"><DealsButton onClick={() => setDealsOpen(true)} /></div>
        {dealsOpen && <CodesPage overlay onBack={() => setDealsOpen(false)} />}
        {/* 1. What we recommend, across the whole screen */}
        <Title sub="Top rated near you right now">What we recommend</Title>
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          {recommended.map(({ r, mi }) => (
            <Photo key={r.id} r={r} mi={mi} className="h-64 w-72 shrink-0 sm:w-80" />
          ))}
        </div>

        {/* 2. Map on top, the funnel below it */}
        <div className="mt-8 rounded-3xl bg-white p-2 sm:p-3">
          <div className="relative h-72 overflow-hidden rounded-2xl bg-[#191c22] sm:h-96">
            {/* The real map as a picture: its own controls hidden, and the cover below takes every touch so a swipe is the page's. */}
            <div className="h-full [&>div]:h-full [&_.map-fun-tiles]:h-full [&_.map-fun-tiles]:rounded-none [&_.maplibregl-ctrl]:hidden" aria-hidden="true">
              <FocusCtx.Provider value={focusStable}>
                <RestaurantMap restaurants={thumbRestaurants} commentsByRestaurant={{}} mode="discover" searchField={FocusDot} />
              </FocusCtx.Provider>
            </div>
            <button type="button" onClick={() => setExpanded(true)} aria-label="Open the map" className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-pm-orange" style={{ touchAction: "pan-y" }} />
            <span className="mono-label pointer-events-none absolute left-2 top-2 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-white">{mapRows.length} places</span>
            <span className="mono-label pointer-events-none absolute right-2 top-2 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-white">Tap to open map</span>
          </div>
          {expanded && (
            <div className="fixed inset-0 z-[60] bg-[#191c22]" style={{ ["--phone-nav-space" as string]: "1rem" }}>
              <PhoneFeedMapPanel
                posts={(feedPosts ?? []) as never}
                source={mapSource}
                onSourceChange={setMapSource}
                isSignedIn={false}
                onVote={() => {}}
                onHeart={() => {}}
                onOpenPost={() => setExpanded(false)}
              />
              <button type="button" onClick={() => setExpanded(false)} className="mono-label absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-20 min-h-11 rounded-full bg-black/75 px-5 text-[12px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-pm-orange">
                Close map
              </button>
            </div>
          )}

          <div className="mt-2 rounded-2xl bg-[#F7F4EC] p-3 sm:p-4">
            <div className="flex items-baseline justify-between gap-2">
              <p className="mono-label text-[11px] text-pm-orange-text">
                {step === "meal" ? "1 of 4 · Meal" : step === "cuisine" ? "2 of 4 · Cuisine" : step === "range" ? "3 of 4 · Price and distance" : step === "dish" ? "4 of 4 · What sounds good" : "Left on the map"}
              </p>
              <p className="font-mono text-xs text-zinc-900">{mapRows.length} places left</p>
            </div>

            {step === "meal" && (
              <>
                <p className="mt-1 text-sm text-pm-grey-text">When are you eating? Pick any.</p>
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
                  
                  <button type="button" onClick={() => { setStep("cuisine"); }} className="mono-label min-h-12 flex-1 rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Next</button>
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
                  <button type="button" onClick={() => setStep("meal")} className="mono-label min-h-12 w-24 rounded-full bg-white text-xs text-zinc-900 focus-visible:outline-2 focus-visible:outline-pm-orange">Back</button>
                  <button type="button" onClick={() => { setStep("range"); }} className="mono-label min-h-12 flex-1 rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Next</button>
                </div>
              </>
            )}

            {step === "range" && (
              <>
                <p className="mt-2 font-mono text-sm text-zinc-900">Price {priceText(priceMin, priceMax)}</p>
                <DualRange min={1} max={5} lo={priceMin} hi={priceMax} onChange={(a, b) => { setPriceMin(a); setPriceMax(b); }} />
                <div className="flex justify-between font-mono text-[10px] text-zinc-500">
                  {PRICE_STOPS.map((p) => (<span key={p.label}>{p.from}{p.to === Infinity ? "+" : ""}</span>))}
                </div>
                <p className="mt-2 font-mono text-sm text-zinc-900">Distance {miles} mi</p>
                <input type="range" min={0.5} max={15} step={0.5} value={miles} onChange={(e) => setMiles(Number(e.target.value))} aria-label="Distance in miles" className="big w-full" />
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setStep("cuisine")} className="mono-label min-h-12 w-24 rounded-full bg-white text-xs text-zinc-900 focus-visible:outline-2 focus-visible:outline-pm-orange">Back</button>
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
                  <button type="button" onClick={() => setStep("range")} className="mono-label min-h-12 w-24 rounded-full bg-white text-xs text-zinc-900 focus-visible:outline-2 focus-visible:outline-pm-orange">Back</button>
                  <button type="button" onClick={() => { { const ns = Math.floor(Math.random() * 2 ** 31); setSeed(ns); setFocusId(varied(mapRows, ns)[0]?.r.id ?? null); } setStep("list"); }} className="mono-label min-h-12 flex-1 rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Done</button>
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
        </div>

        {/* 3. Flavor profile: one restaurant per flavor, a different one each day */}
        {flavorRows.length > 0 && (
          <div className="mt-10">
            <Title sub="One pick for each flavor you lean toward. Fresh every day.">Your flavor profile</Title>
            <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
              {flavorRows.map(({ key, label, r, mi }) => (
                <li key={key} className="w-40 shrink-0 snap-start scroll-ml-4">
                  <Link href={`/restaurant/${r.id}`} className="block overflow-hidden rounded-2xl bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
                    <span className="relative block h-40 bg-pm-orange-tint">
                      {photoOf(r) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={photoOf(r)} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <PostFirstPlate compact />
                      )}
                      <span className="mono-label absolute left-2 top-2 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold" style={{ color: FLAVOR_COLORS[key] ?? "#A8481A" }}>
                        {label}
                      </span>
                    </span>
                    <span className="block px-3 py-2">
                      <span className="block truncate font-display text-base font-semibold text-zinc-900">{r.name}</span>
                      <span className="block truncate text-xs text-zinc-500">{r.cuisine}</span>
                      <span className="mono-label block truncate text-[10px] text-pm-orange-text">
                        {[`${mi.toFixed(1)} mi`, plateLabel(r)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 5. The rest, zig-zag */}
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
      </div>
    </div>
  );
}
