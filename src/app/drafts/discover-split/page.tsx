"use client";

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
/** The swipe deck's cards. Each is a craving that stands for several canonical cuisines. */
const GROUPS: { key: string; label: string; line: string; cuisines: string[] }[] = [
  { key: "mexican", label: "Mexican", line: "Tacos, burritos, mariscos", cuisines: ["Mexican", "Latin American"] },
  { key: "italian", label: "Italian", line: "Pasta, pizza, red sauce", cuisines: ["Italian", "Pizza"] },
  { key: "asian", label: "Asian", line: "Ramen, sushi, pho, curry", cuisines: ["Asian", "Chinese", "Japanese", "Thai", "Korean", "Vietnamese", "Indian"] },
  { key: "american", label: "American", line: "Burgers, BBQ, sandwiches", cuisines: ["American", "Burgers", "Barbecue", "Sandwiches"] },
  { key: "brunch", label: "Brunch", line: "Eggs, pancakes, mimosas", cuisines: ["Breakfast & Brunch"] },
  { key: "seafood", label: "Seafood", line: "Fish, shrimp, oysters", cuisines: ["Seafood"] },
  { key: "sweets", label: "Sweets & bakery", line: "Pastry, coffee, dessert", cuisines: ["Bakery & Desserts", "Coffee & Tea"] },
  { key: "med", label: "Mediterranean", line: "Mezze, kebabs, falafel", cuisines: ["Mediterranean", "Greek", "Vegetarian"] },
];
const MAP_DOTS = 25; // individual dots only at or under this many places; above it the map shows heat
const MAX_LABELS = 12;

/**
 * Step 3's flavor chooser. SWAP POINT: `flavorMatch` is a cuisine and keyword stand-in because
 * per-restaurant flavor data (restaurant_profiles / dish_flavor) is not exposed to the client.
 * Replace its body with a lookup into that data and nothing else here changes.
 */
const FLAVOR_OPTS: { key: string; label: string; cuisines: string[]; words: string[] }[] = [
  { key: "spicy", label: "Spicy", cuisines: ["Mexican", "Thai", "Indian", "Korean", "Latin American", "Chinese"], words: ["spicy", "curry", "hot", "taco", "sichuan"] },
  { key: "herby", label: "Herby", cuisines: ["Italian", "Mediterranean", "Greek", "Vietnamese", "Vegetarian"], words: ["herb", "pesto", "garden"] },
  { key: "sweet", label: "Sweet", cuisines: ["Bakery & Desserts", "Coffee & Tea", "Breakfast & Brunch"], words: ["dessert", "ice cream", "bakery", "donut", "waffle", "crepe"] },
  { key: "citrusy", label: "Citrusy", cuisines: ["Seafood", "Latin American", "Thai", "Vietnamese"], words: ["ceviche", "poke", "citrus", "lime", "peruvian"] },
  { key: "smoky", label: "Smoky", cuisines: ["Barbecue", "Burgers", "American", "Korean"], words: ["bbq", "smok", "grill", "steak", "asada", "yakitori"] },
  { key: "crispy", label: "Crispy", cuisines: ["Burgers", "Sandwiches", "Fast Food", "Japanese", "Pizza"], words: ["fried", "chicken", "tempura", "crisp", "wings", "fries"] },
  { key: "fresh", label: "Fresh", cuisines: ["Mediterranean", "Vegetarian", "Seafood", "Japanese", "Vietnamese"], words: ["salad", "sushi", "poke", "fresh", "bowl", "juice"] },
  { key: "rich", label: "Rich", cuisines: ["Italian", "French", "Indian", "Bakery & Desserts", "Burgers"], words: ["cream", "cheese", "butter", "steakhouse", "braise"] },
];
function flavorMatch(r: Row, keys: string[]): boolean {
  const text = `${r.name} ${r.cuisineTags ?? ""}`.toLowerCase();
  return FLAVOR_OPTS.some(
    (f) =>
      keys.includes(f.key) &&
      ((!!r.cuisine && f.cuisines.includes(r.cuisine)) || f.words.some((w) => text.includes(w))),
  );
}
const PRICE_LABELS = ["$", "$$", "$$$", "$$$$"];

const FLAVORS: Record<string, { label: string; cuisines: string[]; line: string }> = {
  spicy: { label: "Spicy", cuisines: ["Mexican", "Thai", "Indian", "Korean", "Latin American", "Chinese"], line: "Heat, chili and char" },
  herbs: { label: "Herbs & fresh", cuisines: ["Mediterranean", "Italian", "Vietnamese", "Greek", "Vegetarian"], line: "Basil, mint and bright greens" },
  sweet: { label: "Sweet", cuisines: ["Bakery & Desserts", "Coffee & Tea", "Breakfast & Brunch"], line: "Pastry, syrup and something cold" },
};

const photoOf = (r: Row) => r.photo ?? DRAFT_PHOTOS[r.id];
const quality = (r: Row) =>
  (photoOf(r) ? 1000 : 0) +
  (r.plateScore?.percent != null
    ? 100 + r.plateScore.percent
    : r.rating != null
      ? ((r.rating * (r.reviewCount ?? 0) + 4.0 * 30) / ((r.reviewCount ?? 0) + 30)) * 20
      : 0);
const label = (r: Row) =>
  r.plateScore?.percent != null ? `${r.plateScore.percent}%` : r.rating != null ? `${r.rating.toFixed(1)}/5` : "";

/** A photo card. `chip` is the white caption strip; `tall` sizes it. */
function Photo({ r, mi, note, className = "" }: { r: Row; mi?: number; note?: string; className?: string }) {
  return (
    <Link
      href={`/restaurant/${r.id}`}
      className={`relative block overflow-hidden rounded-2xl bg-pm-orange-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}
    >
      {photoOf(r) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoOf(r)} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      )}
      <span className="absolute inset-x-2 bottom-2 flex flex-col rounded-xl bg-white px-3 py-2">
        <span className="truncate font-display text-base font-semibold text-zinc-900">{r.name}</span>
        <span className="flex justify-between gap-2">
          <span className="truncate text-xs text-zinc-500">{note ?? [r.cuisine, r.neighborhood].filter(Boolean).join(" · ")}</span>
          <span className="mono-label shrink-0 text-pm-orange-text">
            {label(r)}
            {mi != null ? ` · ${mi.toFixed(1)} mi` : ""}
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
              onClick={(e) => {
                onFocus(r.id);
                e.currentTarget.scrollIntoView({ block: "start", behavior: "smooth" });
              }}
              className={`flex h-[52px] w-full flex-col justify-center rounded-lg px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-[#d9ffd0]" : "bg-white"}`}
            >
              <span className="truncate font-display text-xs font-semibold leading-tight text-zinc-900 sm:text-base">{r.name}</span>
              <span className="mono-label truncate text-[9px] text-zinc-500 sm:text-xs">
                {r.cuisine} · {mi.toFixed(1)} mi · {label(r)}{r.priceBand ? ` · ${r.priceBand}` : ""}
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
  const [step, setStep] = useState<"pick" | "range" | "flavor" | "list">("pick");
  const [flavors, setFlavors] = useState<string[]>([]);
  const [liked, setLiked] = useState<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [priceMin, setPriceMin] = useState(1);
  const [priceMax, setPriceMax] = useState(4);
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
        .sort((a, b) => quality(b.r) - quality(a.r)),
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
      // Density: soft orange blobs, brighter where more restaurants sit together.
      map.addSource("ds-heat", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "ds-heat",
        type: "heatmap",
        source: "ds-heat",
        paint: {
          "heatmap-weight": ["get", "a"],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 9, 0.6, 14, 1.4],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 9, 10, 12, 22, 15, 44],
          "heatmap-opacity": 0.9,
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(201,89,31,0)", 0.2, "rgba(201,89,31,0.35)", 0.5, "rgba(232,116,47,0.7)", 0.8, "rgba(255,178,122,0.9)", 1, "rgba(255,236,214,1)"],
        },
      });
      map.addLayer({ id: "ds-glow", type: "circle", source: SRC, paint: { "circle-radius": 9, "circle-color": "#c9591f", "circle-opacity": ["*", 0.28, ["get", "a"]], "circle-blur": 0.8 } });
      map.addLayer({ id: "ds-dot", type: "circle", source: SRC, paint: { "circle-radius": ["case", ["get", "liked"], 6.5, 4.5], "circle-color": ["case", ["get", "liked"], "#ffb27a", "#e8742f"], "circle-stroke-color": "#191c22", "circle-stroke-width": 1, "circle-opacity": ["get", "a"], "circle-stroke-opacity": ["get", "a"] } });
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

  /* What is still on the map: swipe-left removes a craving, the price range trims once chosen. */
  const mapRows = useMemo(
    () =>
      near.filter(({ r }) => {
        const g = r.cuisine ? groupOf.get(r.cuisine) : undefined;
        // Picking cuisines narrows the map live; with none picked, everything shows.
        if (liked.length > 0 && (!g || !liked.includes(g))) return false;
        if ((step === "flavor" || step === "list") && flavors.length > 0 && !flavorMatch(r, flavors)) return false;
        if (step !== "pick" && r.priceBand) {
          const p = PRICE_LABELS.indexOf(r.priceBand) + 1;
          if (p < priceMin || p > priceMax) return false;
        }
        return true;
      }),
    [near, liked, flavors, step, priceMin, priceMax, groupOf],
  );

  const focusedRow = useMemo(() => near.find(({ r }) => r.id === focusId)?.r ?? null, [near, focusId]);
  /* Dots only when few enough to read; otherwise the heat layer carries the count. With a list
     focus over the cap, draw the focused place and its nearest neighbours so there is context. */
  const mapDots = useMemo(() => {
    if (mapRows.length <= MAP_DOTS) return mapRows;
    if (step === "list" && focusedRow) {
      return [...mapRows]
        .sort((a, b) => milesBetween(focusedRow, a.r) - milesBetween(focusedRow, b.r))
        .slice(0, 8);
    }
    return [];
  }, [mapRows, step, focusedRow]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource(SRC) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: mapDots.map(({ r }, i) => {
        const g = r.cuisine ? groupOf.get(r.cuisine) : undefined;
        return {
          type: "Feature" as const,
          properties: { name: r.name, q: quality(r), lab: i < MAX_LABELS, liked: !!g && liked.includes(g), a: 1 },
          geometry: { type: "Point" as const, coordinates: [r.lng, r.lat] },
        };
      }),
    });
    (map.getSource("ds-heat") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: mapRows.map(({ r }) => ({
        type: "Feature" as const,
        properties: { a: 1 },
        geometry: { type: "Point" as const, coordinates: [r.lng, r.lat] },
      })),
    });
    // Heat is the main read when crowded and fades to a faint wash once real dots appear.
    map.setPaintProperty("ds-heat", "heatmap-opacity", mapRows.length > MAP_DOTS ? 0.9 : 0.25);
  }, [mapDots, mapRows, liked, groupOf, mapReady]);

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
    for (const { r } of near) {
      const g = r.cuisine ? groupOf.get(r.cuisine) : undefined;
      if (g) count.set(g, (count.get(g) ?? 0) + 1);
    }
    return GROUPS.filter((g) => count.has(g.key))
      .sort((a, b) => (count.get(b.key) ?? 0) - (count.get(a.key) ?? 0))
      .map((g) => ({ ...g, n: count.get(g.key) ?? 0 }));
  }, [near, groupOf]);

  const list = mapRows.slice(0, 60);

  const toggle = (key: string) =>
    setLiked((l) => (l.includes(key) ? l.filter((k) => k !== key) : [...l, key]));
  const restart = () => {
    setStep("pick");
    setLiked([]);
    setFlavors([]);
    setFocusId(null);
    setPriceMin(1);
    setPriceMax(4);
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
  const rest = near.filter(({ r }) => !used.has(r.id));
  const rows: (typeof rest)[] = [];
  for (let i = 0; i < Math.min(shown, rest.length); i += 2) rows.push(rest.slice(i, i + 2));

  return (
    <div className="mx-auto w-full max-w-6xl pb-20">
      <Header />
      <div className="px-4 pt-2 sm:px-6">
        {/* 1. What we recommend, across the whole screen */}
        <Title sub="Top rated near you right now">What we recommend</Title>
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          {recommended.map(({ r, mi }) => (
            <Photo key={r.id} r={r} mi={mi} className="h-64 w-72 shrink-0 sm:w-80" />
          ))}
        </div>

        {/* 2. Map on top, the funnel below it */}
        <div className="mt-8 rounded-3xl bg-white p-2 sm:p-3">
          <div className="relative">
            <div ref={mapEl} className="h-72 w-full overflow-hidden rounded-2xl bg-[#191c22] sm:h-96" aria-label="Map of restaurants near you" />
            <span className="mono-label pointer-events-none absolute left-2 top-2 rounded-full bg-[#191c22]/85 px-3 py-1 text-[11px] text-[#f3e0d3]">
              {mapRows.length} places
            </span>
          </div>

          <div className="mt-2 rounded-2xl bg-[#F7F4EC] p-3 sm:p-4">
            <div className="flex items-baseline justify-between gap-2">
              <p className="mono-label text-[11px] text-pm-orange-text">
                {step === "pick" ? "1 of 3 · Cuisine" : step === "range" ? "2 of 3 · Price and distance" : step === "flavor" ? "3 of 3 · Flavor" : "Left on the map"}
              </p>
              <p className="font-mono text-xs text-zinc-900">{mapRows.length} places left</p>
            </div>

            {step === "pick" && (
              <>
                <p className="mt-1 text-sm text-pm-grey-text">Pick as many as you like.</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {deck.map((g) => {
                    const on = liked.includes(g.key);
                    return (
                      <button
                        key={g.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(g.key)}
                        className={`flex min-h-14 flex-col items-start justify-center rounded-xl px-3 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-pm-orange text-white" : "bg-white text-zinc-900"}`}
                      >
                        <span className="font-display text-base font-semibold leading-tight">{g.label}</span>
                        <span className={`mono-label text-[10px] ${on ? "text-white/85" : "text-zinc-500"}`}>{g.n} places</span>
                      </button>
                    );
                  })}
                </div>
                <button type="button" onClick={() => setStep("range")} className="mono-label mt-3 min-h-12 w-full rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
                  Next
                </button>
              </>
            )}

            {step === "range" && (
              <>
                <p className="mt-2 font-mono text-sm text-zinc-900">
                  Price {PRICE_LABELS[priceMin - 1]} to {PRICE_LABELS[priceMax - 1]}
                </p>
                <DualRange min={1} max={4} lo={priceMin} hi={priceMax} onChange={(a, b) => { setPriceMin(a); setPriceMax(b); }} />
                <p className="mt-1 font-mono text-sm text-zinc-900">Distance {miles} mi</p>
                <input type="range" min={0.5} max={15} step={0.5} value={miles} onChange={(e) => setMiles(Number(e.target.value))} aria-label="Distance in miles" className="big w-full" />
                <button type="button" onClick={() => setStep("flavor")} className="mono-label mt-2 min-h-12 w-full rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
                  Next
                </button>
              </>
            )}

            {step === "flavor" && (
              <>
                <p className="mt-1 text-sm text-pm-grey-text">What are you tasting for?</p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {FLAVOR_OPTS.map((fl) => {
                    const on = flavors.includes(fl.key);
                    return (
                      <button
                        key={fl.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setFlavors((x) => (x.includes(fl.key) ? x.filter((k) => k !== fl.key) : [...x, fl.key]))}
                        className={`min-h-12 rounded-xl px-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${on ? "bg-pm-orange text-white" : "bg-white text-zinc-900"}`}
                      >
                        {fl.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep("list");
                    setFocusId(list[0]?.r.id ?? null);
                  }}
                  className="mono-label mt-3 min-h-12 w-full rounded-full bg-pm-orange text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
                >
                  Done
                </button>
              </>
            )}

            {step === "list" && (
              <div className="mt-1 flex h-72 flex-col">
                <SpotList items={list} focusId={focusId} onFocus={setFocusId} />
              </div>
            )}

            {step !== "pick" && (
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
