"use client";

import { PostFirstPlate } from "@/components/RestaurantPhoto";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Map as MapLibreMap, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Header } from "@/components/Header";
import { NEO_NOIR_STYLE } from "@/lib/mapStyle";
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

setWorkerUrl("/maplibre-gl-worker.mjs");

type Row = RestaurantView & { plateScore?: PlateScore };
type Post = { restaurantId?: string };

const DEFAULT_CENTER = { lat: 32.7157, lng: -117.1611 };
const SRC = "ds-restaurants";
const LOCKED = ["dragPan", "scrollZoom", "touchZoomRotate", "doubleClickZoom", "boxZoom", "dragRotate", "keyboard", "touchPitch"];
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
const MAP_DOTS = 25; // labels (and every place) at or under this many places; above it, a sample of unlabelled dots
const DOT_CAP = 300; // most dots drawn at once; a stable sample so filters remove dots rather than reshuffle
const MAX_LABELS = 12;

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

const FLAVORS: Record<string, { label: string; cuisines: string[]; line: string }> = {
  spicy: { label: "Spicy", cuisines: ["Mexican", "Thai", "Indian", "Korean", "Latin American", "Chinese"], line: "Heat, chili and char" },
  herbs: { label: "Herbs & fresh", cuisines: ["Mediterranean", "Italian", "Vietnamese", "Greek", "Vegetarian"], line: "Basil, mint and bright greens" },
  sweet: { label: "Sweet", cuisines: ["Bakery & Desserts", "Coffee & Tea", "Breakfast & Brunch"], line: "Pastry, syrup and something cold" },
};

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
  const [minePosts, setMinePosts] = useState<Post[]>([]);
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

  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Expand / collapse: one map instance, its container goes fixed full-screen. Page scroll and filter state are untouched.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    LOCKED.forEach((h) => (map as unknown as Record<string, { enable: () => void; disable: () => void }>)[h][expanded ? "enable" : "disable"]());
    map.touchZoomRotate.disableRotation();
    map.dragRotate.disable();
    map.resize();
    if (expanded) {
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
    }
  }, [expanded, mapReady]);

  useEffect(() => {
    fetch("/api/restaurants").then((r) => r.json()).then((d) => setAll(d.restaurants ?? [])).catch(() => {});
    fetch("/api/posts?mine=1").then((r) => r.json()).then((d) => setMinePosts(d.posts ?? [])).catch(() => {});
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

  /* Map */
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const map = new MapLibreMap({
      container: mapEl.current,
      style: NEO_NOIR_STYLE,
      center: [center.lng, center.lat],
      zoom: 12,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.on("load", () => {
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      // The Map tab's ember, same constants as RestaurantMap: soft #e8875a halo, #f0a06a inner light,
      // crisp #d98a5f-to-#ffb07a core, no outline. Radii use its zoom stops at a middling intensity.
      const byZoom = (a: number, b: number, c: number, d: number) =>
        ["interpolate", ["linear"], ["zoom"], 9, a, 13, b, 15, c, 18, d] as unknown as number;
      const I = 1;
      const K = 1.4; // the Map tab is a full screen; this one is a thumbnail, so its embers are drawn a little larger
      const lit = ["get", "liked"] as unknown as boolean;
      map.addLayer({ id: "ds-glow", type: "circle", source: SRC, paint: { "circle-color": "#e8875a", "circle-blur": byZoom(2, 1.5, 1.15, 1), "circle-radius": byZoom(K * (5 + 5 * I), K * (8 + 7 * I), K * (11 + 9 * I), K * (16 + 12 * I)), "circle-opacity": ["*", 0.4 + 0.3 * I, ["get", "a"]] } });
      map.addLayer({ id: "ds-inner", type: "circle", source: SRC, paint: { "circle-color": "#f0a06a", "circle-blur": byZoom(1.5, 1, 0.7, 0.6), "circle-radius": byZoom(K * (2.5 + 2.5 * I), K * (4 + 3 * I), K * (5 + 4.5 * I), K * (7 + 5 * I)), "circle-opacity": ["*", 0.8, ["get", "a"]] } });
      map.addLayer({ id: "ds-dot", type: "circle", source: SRC, paint: { "circle-color": ["case", lit, "#ffb07a", "#d98a5f"], "circle-blur": byZoom(1.35, 0.65, 0.3, 0.18), "circle-radius": byZoom(K * (1.8 + 1.6 * I), K * (2.4 + 2.4 * I), K * (3 + 3.4 * I), K * (4 + 4.5 * I)), "circle-opacity": ["*", 0.95, ["get", "a"]] } });
      map.addLayer({
        id: "ds-name",
        type: "symbol",
        source: SRC,
        filter: ["==", ["get", "lab"], true],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Spline Sans Mono Regular"],
          "text-size": 11,
          "text-anchor": "bottom",
          "text-offset": [0, -0.7],
          "text-max-width": 9,
          "symbol-sort-key": ["-", 0, ["get", "q"]],
        },
        paint: { "text-color": "#f3e0d3", "text-halo-color": "#191c22", "text-halo-width": 1.6, "text-opacity": ["get", "a"], "text-halo-color-transition": { duration: 0 } },
      });
      // The one restaurant under the list's thumb: a neon green dot on top of its orange one.
      map.addSource("ds-focus", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "ds-focus-glow", type: "circle", source: "ds-focus", paint: { "circle-radius": 18, "circle-color": "#39ff14", "circle-opacity": 0.35, "circle-blur": 0.9 } });
      map.addLayer({ id: "ds-focus-dot", type: "circle", source: "ds-focus", paint: { "circle-radius": 8, "circle-color": "#39ff14", "circle-stroke-color": "#eaffe0", "circle-stroke-width": 2 } });
      setMapReady(true);
    });
    // Inline the map is a picture: every gesture is the page's. The expanded view turns them on.
    LOCKED.forEach((h) => (map as unknown as Record<string, { disable: () => void }>)[h].disable());
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  /* Every place in range starts as an orange dot (a stable sample of up to DOT_CAP). Each filter only
     removes dots from that same sample, so the map thins out instead of reshuffling. At 25 or fewer
     the real labelled dots take over. Removed dots fade out rather than pop. */
  const sample = useMemo(() => {
    const h = (id: string) => {
      let x = 0;
      for (let i = 0; i < id.length; i++) x = (x * 31 + id.charCodeAt(i)) >>> 0;
      return x;
    };
    return new Set([...near].sort((a, b) => h(a.r.id) - h(b.r.id)).slice(0, DOT_CAP).map(({ r }) => r.id));
  }, [near]);
  const features = useMemo(() => {
    const out: GeoJSON.Feature[] = [];
    const few = mapRows.length <= MAP_DOTS;
    mapRows.forEach(({ r }, i) => {
      if (!few && !sample.has(r.id)) return;
      out.push({
        type: "Feature",
        id: out.length,
        properties: { rid: r.id, name: r.name, q: quality(r), lab: few && i < MAX_LABELS, liked: false, a: 1 },
        geometry: { type: "Point", coordinates: [r.lng, r.lat] },
      });
    });
    return out;
  }, [mapRows, sample]);

  const shownRef = useRef<Map<string, GeoJSON.Feature>>(new Map());
  const rafRef = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource(SRC) as GeoJSONSource;
    const next = new Map(features.map((f) => [(f.properties as { rid: string }).rid, f]));
    const gone = [...shownRef.current.entries()].filter(([id]) => !next.has(id)).map(([, f]) => f);
    shownRef.current = next;
    cancelAnimationFrame(rafRef.current);
    if (gone.length === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      src.setData({ type: "FeatureCollection", features });
      return;
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 250);
      const fading = gone.map((f) => ({ ...f, properties: { ...f.properties, lab: false, a: 1 - k } }));
      src.setData({ type: "FeatureCollection", features: k < 1 ? [...features, ...fading] : features });
      if (k < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [features, mapReady]);

  /* Green neon dot follows the list. */
  const focused = focusedRow;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource("ds-focus") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: focused && step === "list" ? [{ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: [focused.lng, focused.lat] } }] : [],
    });
    if (focused && step === "list") map.easeTo({ center: [focused.lng, focused.lat], duration: 350 });
  }, [focused, step, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const dLat = miles / 69;
    const dLng = miles / (69 * Math.cos((center.lat * Math.PI) / 180));
    map.fitBounds(
      [[center.lng - dLng, center.lat - dLat], [center.lng + dLng, center.lat + dLat]],
      { padding: 20, duration: 500 },
    );
  }, [miles, center.lat, center.lng, mapReady]);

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

  /* Flavor: the top flavor in the person's own posts, else Spicy */
  const flavor = useMemo(() => {
    const score: Record<string, number> = { spicy: 0, herbs: 0, sweet: 0 };
    for (const p of minePosts) {
      const c = p.restaurantId ? byId.get(p.restaurantId)?.cuisine : null;
      for (const k of Object.keys(FLAVORS)) if (c && FLAVORS[k].cuisines.includes(c)) score[k]++;
    }
    const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
    const key = best[1] > 0 ? best[0] : "spicy";
    const total = Object.values(score).reduce((a, b) => a + b, 0);
    return { key, pct: total ? Math.round((best[1] / total) * 100) : 64, ...FLAVORS[key] };
  }, [minePosts, byId]);
  const flavorPicks = near.filter(({ r }) => r.cuisine && flavor.cuisines.includes(r.cuisine)).slice(0, 4);

  /* The rest, in a zig-zag */
  const used = new Set([...recommended, ...flavorPicks].map((x) => ("r" in x ? x.r.id : "")));
  const restAll = near.filter(({ r }) => !used.has(r.id));
  // Places with a photo first; the existing closeness / PlateMaps-score order breaks ties inside each group.
  const rest = [...restAll.filter(({ r }) => photoOf(r)), ...restAll.filter(({ r }) => !photoOf(r))];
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
          <div className="relative h-72 sm:h-96">
            <style>{`.ds-inline .maplibregl-canvas-container,.ds-inline .maplibregl-canvas{touch-action:pan-y!important}`}</style>
            <div className={expanded ? "fixed inset-0 z-[60] bg-[#191c22]" : "ds-inline absolute inset-0 overflow-hidden rounded-2xl bg-[#191c22]"}>
              <div ref={mapEl} className="h-full w-full" aria-label="Map of restaurants near you" />
              {expanded && (
                <>
                  <button type="button" onClick={() => setExpanded(false)} className="mono-label absolute right-4 top-[max(1rem,env(safe-area-inset-top))] min-h-11 rounded-full bg-[#191c22]/90 px-5 text-[11px] text-[#f3e0d3] focus-visible:outline-2 focus-visible:outline-pm-orange">
                    Close map
                  </button>
                  <span className="mono-label pointer-events-none absolute bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3rem)] left-4 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-[#f3e0d3]">{mapRows.length} places</span>
                </>
              )}
            </div>
            {!expanded && (
              <>
                <button type="button" onClick={() => setExpanded(true)} aria-label="Expand map" className="absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-pm-orange" style={{ touchAction: "pan-y" }} />
                <span className="mono-label pointer-events-none absolute left-2 top-2 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-[#f3e0d3]">{mapRows.length} places</span>
                <span className="mono-label pointer-events-none absolute right-2 top-2 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-[#f3e0d3]">Tap to expand</span>
              </>
            )}
          </div>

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

        {/* 3. One flavor category */}
        <div className="mt-10">
          <Title sub={`${flavor.pct}% of your taste · ${flavor.line}`}>You like it {flavor.label.toLowerCase()}</Title>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {flavorPicks.map(({ r, mi }) => (
              <Photo key={r.id} r={r} mi={mi} className="h-56" />
            ))}
          </div>
        </div>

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
