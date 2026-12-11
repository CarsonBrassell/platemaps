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
type FriendPost = { restaurantId?: string; dishName?: string; authorName: string };

const DEFAULT_CENTER = { lat: 32.7157, lng: -117.1611 };
const SRC = "ds-restaurants";
const QUIZ_CUISINES: Record<string, string[]> = {
  American: ["American", "Burgers", "Barbecue", "Sandwiches", "Breakfast & Brunch"],
  Mexican: ["Mexican", "Latin American"],
  Asian: ["Asian", "Chinese", "Japanese", "Thai", "Korean", "Vietnamese", "Indian"],
  Italian: ["Italian", "Pizza"],
};
const PRICES = ["$", "$$", "$$$+"] as const;

const FLAVORS: Record<string, { label: string; cuisines: string[]; line: string }> = {
  spicy: { label: "Spicy", cuisines: ["Mexican", "Thai", "Indian", "Korean", "Latin American", "Chinese"], line: "Heat, chili and char" },
  herbs: { label: "Herbs & fresh", cuisines: ["Mediterranean", "Italian", "Vietnamese", "Greek", "Vegetarian"], line: "Basil, mint and bright greens" },
  sweet: { label: "Sweet", cuisines: ["Bakery & Desserts", "Coffee & Tea", "Breakfast & Brunch"], line: "Pastry, syrup and something cold" },
};

const MOCK_FRIENDS = [
  ["Maya", "had the best thing on the menu here"],
  ["Jordan", "went twice this week"],
  ["Dev", "rated a plate 92%"],
  ["Sofia", "brought the whole group"],
  ["Theo", "says get it spicy"],
  ["Nina", "posted a plate yesterday"],
];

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

export default function DiscoverSplitDraft() {
  const [all, setAll] = useState<Row[]>([]);
  const [miles, setMiles] = useState(3);
  const [friendPosts, setFriendPosts] = useState<FriendPost[]>([]);
  const [minePosts, setMinePosts] = useState<FriendPost[]>([]);
  const [shown, setShown] = useState(12);
  const [qCuisine, setQCuisine] = useState<string | null>(null);
  const [qPrice, setQPrice] = useState<string | null>(null);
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
    fetch("/api/posts/friends?limit=40").then((r) => r.json()).then((d) => setFriendPosts(d.posts ?? [])).catch(() => {});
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
  const miOf = (r: Row) => milesBetween(center, r);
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
      map.addLayer({ id: "ds-glow", type: "circle", source: SRC, paint: { "circle-radius": 9, "circle-color": "#c9591f", "circle-opacity": 0.28, "circle-blur": 0.8 } });
      map.addLayer({ id: "ds-dot", type: "circle", source: SRC, paint: { "circle-radius": 4.5, "circle-color": "#e8742f", "circle-stroke-color": "#191c22", "circle-stroke-width": 1 } });
      map.addLayer({
        id: "ds-name",
        type: "symbol",
        source: SRC,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Spline Sans Mono Regular"],
          "text-size": 11,
          "text-anchor": "bottom",
          "text-offset": [0, -0.7],
          "text-max-width": 9,
          "symbol-sort-key": ["-", 0, ["get", "q"]],
        },
        paint: { "text-color": "#f3e0d3", "text-halo-color": "#191c22", "text-halo-width": 1.6 },
      });
      setMapReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource(SRC) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: near.map(({ r }) => ({
        type: "Feature",
        properties: { name: r.name, q: quality(r) },
        geometry: { type: "Point", coordinates: [r.lng, r.lat] },
      })),
    });
    const dLat = miles / 69;
    const dLng = miles / (69 * Math.cos((center.lat * Math.PI) / 180));
    map.fitBounds(
      [[center.lng - dLng, center.lat - dLat], [center.lng + dLng, center.lat + dLat]],
      { padding: 20, duration: 500 },
    );
  }, [near, miles, center.lat, center.lng, mapReady]);

  /* Top strip */
  const recommended = near.slice(0, 8);

  /* Quiz */
  const quizHits = useMemo(
    () => {
      const inCuisine = near.filter(({ r }) => !!qCuisine && !!r.cuisine && QUIZ_CUISINES[qCuisine].includes(r.cuisine));
      const priced = inCuisine.filter(({ r }) =>
        qPrice === "$$$+" ? r.priceBand === "$$$" || r.priceBand === "$$$$" : r.priceBand === qPrice,
      );
      // Many places have no price band yet; show the cuisine's best rather than nothing.
      return (priced.length ? priced : inCuisine).slice(0, 5);
    },
    [near, qCuisine, qPrice],
  );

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

  /* Friends: real when there are any, sample otherwise */
  const friends = useMemo(() => {
    const real = new Map<string, { r: Row; who: string; dish?: string }>();
    for (const p of friendPosts) {
      const r = p.restaurantId ? byId.get(p.restaurantId) : undefined;
      if (r && !real.has(r.id)) real.set(r.id, { r, who: p.authorName.split(" ")[0], dish: p.dishName });
    }
    if (real.size >= 3) return { sample: false, items: [...real.values()].slice(0, 6).map((x) => ({ ...x, line: x.dish ? `${x.who} had the ${x.dish}` : `${x.who} posted a plate` })) };
    const pool = near.slice(4, 40).filter(({ r }) => photoOf(r)).slice(0, 6);
    return {
      sample: true,
      items: pool.map(({ r }, i) => ({ r, who: MOCK_FRIENDS[i][0], dish: undefined, line: `${MOCK_FRIENDS[i][0]} ${MOCK_FRIENDS[i][1]}` })),
    };
  }, [friendPosts, byId, near]);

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

        {/* 2. Quiz + map, two squares */}
        <div className="mt-8 grid grid-cols-2 gap-2 sm:gap-4">
          <div className="relative min-h-0 rounded-2xl bg-white">
          <div className="absolute inset-0 flex flex-col overflow-y-auto p-2.5 sm:p-5">
            <p className="mono-label text-[9px] text-pm-orange-text sm:text-xs">Quick quiz</p>
            <h2 className="mt-0.5 font-display text-sm font-semibold leading-tight text-zinc-900 sm:mt-1 sm:text-2xl">What are you in the mood for?</h2>
            {!qCuisine && (
              <div className="mt-2 grid flex-1 grid-cols-2 gap-1.5 sm:mt-5 sm:gap-3">
                {Object.keys(QUIZ_CUISINES).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setQCuisine(c)}
                    className="min-h-11 rounded-xl bg-pm-orange-tint px-1 font-display text-xs font-semibold leading-tight sm:rounded-2xl sm:px-3 sm:text-lg text-zinc-900 transition-colors hover:bg-pm-orange hover:text-white focus-visible:outline-2 focus-visible:outline-pm-orange"
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
            {qCuisine && !qPrice && (
              <>
                <p className="mt-2 text-[11px] leading-tight text-pm-grey-text sm:mt-4 sm:text-sm">{qCuisine}. How much do you want to spend?</p>
                <div className="mt-2 grid flex-1 grid-cols-1 gap-1.5 sm:mt-4 sm:gap-3">
                  {PRICES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setQPrice(p)}
                      className="min-h-11 rounded-xl bg-pm-orange-tint font-mono text-sm sm:rounded-2xl sm:text-lg text-zinc-900 transition-colors hover:bg-pm-orange hover:text-white focus-visible:outline-2 focus-visible:outline-pm-orange"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </>
            )}
            {qCuisine && qPrice && (
              <>
                <p className="mono-label mt-2 text-[9px] text-zinc-500 sm:mt-4 sm:text-xs">
                  Recommended · {qCuisine} · {qPrice}
                </p>
                <ul className="mt-1.5 flex flex-1 flex-col gap-1 sm:gap-2">
                  {quizHits.length === 0 && <li className="text-sm text-pm-grey-text">Nothing matches. Try another price or widen the map.</li>}
                  {quizHits.map(({ r, mi }) => (
                    <li key={r.id}>
                      <Link href={`/restaurant/${r.id}`} className="flex min-h-11 flex-col justify-center rounded-lg bg-[#F7F4EC] px-2 py-1 focus-visible:outline-2 focus-visible:outline-pm-orange sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:rounded-xl sm:px-3 sm:py-2">
                        <span className="truncate font-display text-[11px] font-semibold leading-tight text-zinc-900 sm:text-base">{r.name}</span>
                        <span className="mono-label shrink-0 text-[9px] text-pm-orange-text sm:text-xs">{label(r)} · {mi.toFixed(1)} mi</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {qCuisine && (
              <button
                type="button"
                onClick={() => {
                  setQCuisine(null);
                  setQPrice(null);
                }}
                className="mono-label mt-1 min-h-11 self-start text-[10px] text-pm-orange-text underline sm:text-xs"
              >
                Start over
              </button>
            )}
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:gap-3">
            <div ref={mapEl} className="aspect-square w-full overflow-hidden rounded-2xl bg-[#191c22]" aria-label="Map of restaurants near you" />
            <div className="rounded-2xl bg-white px-2.5 py-1 sm:px-4 sm:py-2">
              <div className="flex items-baseline justify-between gap-1">
                <label htmlFor="radius" className="mono-label text-[9px] text-zinc-500 sm:text-xs">Reach</label>
                <span className="font-mono text-[10px] text-zinc-900 sm:text-sm">{miles} mi</span>
              </div>
              <input id="radius" type="range" min={0.5} max={15} step={0.5} value={miles} onChange={(e) => setMiles(Number(e.target.value))} className="min-h-11 w-full accent-[var(--pm-orange)]" />
            </div>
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

        {/* 4. Friends */}
        <div className="mt-10">
          <Title sub={friends.sample ? "Sample friends, so you can see the layout" : "Places friends have posted a plate from"}>Where your friends have been eating</Title>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {friends.items.map(({ r, line }) => (
              <Photo key={r.id} r={r} mi={miOf(r)} note={line} className="h-56" />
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
