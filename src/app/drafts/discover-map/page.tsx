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

/**
 * DRAFT: map-first Discover. Map with every restaurant's name over its dot, a
 * miles slider that also sets the zoom, then Recommended, Your friends have
 * tried, For your taste, and a two-question "in the mood" chooser that ends in
 * its own Recommended list. Nothing imports this page; deleting the folder
 * removes it. Dev only (see ../layout.tsx).
 */

setWorkerUrl("/maplibre-gl-worker.mjs");

type Row = RestaurantView & { plateScore?: PlateScore };
type FriendPost = {
  id: string;
  restaurantId?: string;
  restaurant?: string;
  dishName?: string;
  authorName: string;
  rating?: number;
};

const DEFAULT_CENTER = { lat: 32.7157, lng: -117.1611 };
const SRC = "dm-restaurants";
const PRICES = ["$", "$$", "$$$", "$$$$"] as const;

// Plate score wins; otherwise the blended stars, shrunk toward 4.0 so a 5.0 off
// three reviews cannot outrank a 4.6 off two thousand.
const quality = (r: Row) =>
  r.plateScore?.percent != null
    ? 100 + r.plateScore.percent
    : r.rating != null
      ? ((r.rating * (r.reviewCount ?? 0) + 4.0 * 30) / ((r.reviewCount ?? 0) + 30)) * 20
      : 0;
const label = (r: Row) =>
  r.plateScore?.percent != null
    ? `${r.plateScore.percent}%`
    : r.rating != null
      ? `${r.rating.toFixed(1)}/5`
      : "";

function Card({ r, note, mi }: { r: Row; note?: string; mi?: number }) {
  return (
    <Link
      href={`/restaurant/${r.id}`}
      className="flex min-h-11 w-56 shrink-0 flex-col overflow-hidden rounded-2xl bg-white transition-colors hover:bg-pm-orange-tint/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
    >
      {r.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={r.photo} alt="" className="h-28 w-full object-cover" loading="lazy" />
      ) : (
        <div className="h-28 w-full bg-pm-orange-tint" />
      )}
      <div className="flex flex-col gap-0.5 p-3">
        <span className="truncate font-display text-base font-semibold text-zinc-900">{r.name}</span>
        <span className="truncate text-xs text-zinc-500">
          {[r.cuisine, r.neighborhood].filter(Boolean).join(" · ")}
        </span>
        <span className="mono-label mt-1 flex justify-between text-pm-orange-text">
          <span>{label(r)}</span>
          <span className="text-zinc-500">
            {mi != null ? `${mi.toFixed(1)} mi` : ""}
            {r.priceBand ? ` ${r.priceBand}` : ""}
          </span>
        </span>
        {note && <span className="mt-1 truncate text-xs text-zinc-500">{note}</span>}
      </div>
    </Link>
  );
}

/** Bento tile: photo fills the tile, a white chip carries the name. */
function Tile({ r, note, mi, big }: { r: Row; note?: string; mi?: number; big?: boolean }) {
  return (
    <Link
      href={`/restaurant/${r.id}`}
      className={`relative block min-h-36 overflow-hidden rounded-2xl bg-pm-orange-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
        big ? "col-span-2 row-span-2 min-h-72" : ""
      }`}
    >
      {r.photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={r.photo} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      )}
      <span className="absolute inset-x-2 bottom-2 flex flex-col rounded-xl bg-white p-2.5">
        <span className={`truncate font-display font-semibold text-zinc-900 ${big ? "text-lg" : "text-sm"}`}>{r.name}</span>
        <span className="mono-label flex justify-between text-pm-orange-text">
          <span>{label(r)}</span>
          <span className="text-zinc-500">{mi != null ? `${mi.toFixed(1)} mi` : ""}</span>
        </span>
        {note && <span className="truncate text-xs text-zinc-500">{note}</span>}
      </span>
    </Link>
  );
}

function Bento({ title, sub, tiles }: { title: string; sub?: string; tiles: { r: Row; mi?: number; note?: string }[] }) {
  return (
    <section className="mt-8">
      <h2 className="font-display text-2xl font-semibold text-zinc-900">{title}</h2>
      {sub && <p className="mt-0.5 text-sm text-pm-grey-text">{sub}</p>}
      {tiles.length === 0 && <p className="mt-3 text-sm text-pm-grey-text">Nothing here yet.</p>}
      <div className="mt-3 grid auto-rows-[9rem] grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.slice(0, 7).map((t, i) => (
          <Tile key={t.r.id} {...t} big={i === 0} />
        ))}
      </div>
    </section>
  );
}

/** Stories-style row: round photo with an orange ring, name beneath. */
function Stories({ items }: { items: { r: Row; who?: string }[] }) {
  return (
    <div className="-mx-4 mt-4 flex gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      {items.map(({ r, who }) => (
        <Link key={r.id} href={`/restaurant/${r.id}`} className="flex w-[72px] shrink-0 flex-col items-center gap-1 focus-visible:outline-2 focus-visible:outline-pm-orange">
          <span className="rounded-full bg-pm-orange p-[2.5px]">
            <span className="block rounded-full bg-[#F7F4EC] p-[2px]">
              {r.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.photo} alt="" className="h-14 w-14 rounded-full object-cover" />
              ) : (
                <span className="block h-14 w-14 rounded-full bg-pm-orange-tint" />
              )}
            </span>
          </span>
          <span className="w-full truncate text-center text-[11px] text-zinc-900">{r.name}</span>
          {who && <span className="mono-label -mt-1 w-full truncate text-center text-[9px] text-pm-grey-text">{who}</span>}
        </Link>
      ))}
    </div>
  );
}

export default function DiscoverMapDraft() {
  const [all, setAll] = useState<Row[]>([]);
  const [miles, setMiles] = useState(3);
  const [friendPosts, setFriendPosts] = useState<FriendPost[]>([]);
  const [minePosts, setMinePosts] = useState<FriendPost[]>([]);
  const [cuisine, setCuisine] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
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
    fetch("/api/restaurants")
      .then((r) => r.json())
      .then((d) => setAll(d.restaurants ?? []))
      .catch(() => {});
    fetch("/api/posts/friends?limit=40")
      .then((r) => r.json())
      .then((d) => setFriendPosts(d.posts ?? []))
      .catch(() => {});
    fetch("/api/posts?mine=1")
      .then((r) => r.json())
      .then((d) => setMinePosts(d.posts ?? []))
      .catch(() => {});
  }, []);

  const near = useMemo(
    () =>
      all
        .map((r) => ({ r, mi: milesBetween(center, r) }))
        .filter((x) => x.mi <= miles)
        .sort((a, b) => quality(b.r) - quality(a.r)),
    [all, center, miles],
  );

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
      map.addLayer({
        id: "dm-glow",
        type: "circle",
        source: SRC,
        paint: { "circle-radius": 9, "circle-color": "#c9591f", "circle-opacity": 0.28, "circle-blur": 0.8 },
      });
      map.addLayer({
        id: "dm-dot",
        type: "circle",
        source: SRC,
        paint: {
          "circle-radius": 4.5,
          "circle-color": "#e8742f",
          "circle-stroke-color": "#191c22",
          "circle-stroke-width": 1,
        },
      });
      map.addLayer({
        id: "dm-name",
        type: "symbol",
        source: SRC,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Spline Sans Mono Regular"],
          "text-size": 11,
          "text-anchor": "bottom",
          "text-offset": [0, -0.7],
          "text-max-width": 9,
          // Best-rated places win a label when two collide; the rest hide
          // until you zoom in, which is the only honest way to fit them.
          "symbol-sort-key": ["-", 0, ["get", "q"]],
        },
        paint: { "text-color": "#f3e0d3", "text-halo-color": "#191c22", "text-halo-width": 1.6 },
      });
      map.addSource("dm-ring", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "dm-ring-line",
        type: "line",
        source: "dm-ring",
        paint: { "line-color": "#e8742f", "line-width": 1.5, "line-dasharray": [2, 2], "line-opacity": 0.8 },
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
    const ring = Array.from({ length: 65 }, (_, i) => {
      const a = (i / 64) * 2 * Math.PI;
      const dLat = miles / 69;
      const dLng = miles / (69 * Math.cos((center.lat * Math.PI) / 180));
      return [center.lng + dLng * Math.cos(a), center.lat + dLat * Math.sin(a)];
    });
    (map.getSource("dm-ring") as GeoJSONSource).setData({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: ring },
    });
    const dLat = miles / 69;
    const dLng = miles / (69 * Math.cos((center.lat * Math.PI) / 180));
    map.fitBounds(
      [
        [center.lng - dLng, center.lat - dLat],
        [center.lng + dLng, center.lat + dLat],
      ],
      { padding: 24, duration: 500 },
    );
  }, [near, miles, center.lat, center.lng, mapReady]);

  /* Sections */
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);
  const miOf = (r: Row) => milesBetween(center, r);

  const recommended = near.slice(0, 10);


  const friendCards = useMemo(() => {
    const seen = new Map<string, { r: Row; who: Set<string>; dish?: string }>();
    for (const p of friendPosts) {
      const r = p.restaurantId ? byId.get(p.restaurantId) : undefined;
      if (!r) continue;
      const e = seen.get(r.id) ?? { r, who: new Set<string>(), dish: p.dishName };
      e.who.add(p.authorName.split(" ")[0]);
      seen.set(r.id, e);
    }
    return [...seen.values()];
  }, [friendPosts, byId]);

  const stories = useMemo(() => {
    const fromFriends = friendCards.slice(0, 12).map((c) => ({ r: c.r, who: [...c.who][0] }));
    return fromFriends.length ? fromFriends : near.slice(0, 12).map(({ r }) => ({ r }));
  }, [friendCards, near]);

  const taste = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of minePosts) {
      const c = p.restaurantId ? byId.get(p.restaurantId)?.cuisine : null;
      if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const mine = new Set(minePosts.map((p) => p.restaurantId));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
    const pool = near.filter(({ r }) => !mine.has(r.id));
    const picks = top.length ? pool.filter(({ r }) => r.cuisine && top.includes(r.cuisine)) : pool;
    return { top, picks: picks.slice(0, 10) };
  }, [minePosts, byId, near]);

  const topCuisines = useMemo(() => {
    const c = new Map<string, number>();
    for (const { r } of near) if (r.cuisine) c.set(r.cuisine, (c.get(r.cuisine) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
  }, [near]);

  const mood = useMemo(
    () =>
      near
        .filter(({ r }) => r.cuisine === cuisine && (price === "any" || r.priceBand === price))
        .slice(0, 8),
    [near, cuisine, price],
  );

  return (
    <div className="mx-auto w-full max-w-5xl pb-16">
      <Header />
      <div className="px-4 pt-2 sm:px-6">
        <p className="mono-label text-pm-orange-text">Draft surface</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-zinc-900">Discover, near you</h1>

        <div
          ref={mapEl}
          className="mt-4 h-[420px] w-full overflow-hidden rounded-2xl bg-[#191c22]"
          aria-label="Map of restaurants near you"
        />
        <div className="mt-3 rounded-2xl bg-white p-4">
          <div className="flex items-baseline justify-between">
            <label htmlFor="radius" className="mono-label text-zinc-500">
              Within
            </label>
            <span className="font-mono text-sm text-zinc-900">
              {miles} mi · {near.length} places
            </span>
          </div>
          <input
            id="radius"
            type="range"
            min={0.5}
            max={15}
            step={0.5}
            value={miles}
            onChange={(e) => setMiles(Number(e.target.value))}
            className="mt-2 min-h-11 w-full accent-[var(--pm-orange)]"
          />
          {loc.state !== "ready" && (
            <button
              type="button"
              onClick={loc.request}
              className="mono-label min-h-11 rounded-full bg-pm-orange-tint px-4 text-pm-orange-text focus-visible:outline-2 focus-visible:outline-pm-orange"
            >
              Use my location
            </button>
          )}
        </div>

        <Stories items={stories} />

        <Bento
          title="Recommended"
          sub="Best rated within your radius"
          tiles={recommended.map(({ r, mi }) => ({ r, mi }))}
        />

        <Bento
          title="Your friends have tried"
          sub="Places friends have posted a plate from"
          tiles={friendCards.map(({ r, who }) => ({ r, mi: miOf(r), note: [...who].slice(0, 2).join(", ") }))}
        />

        <Bento
          title="For your taste"
          sub={taste.top.length ? `Because you post about ${taste.top.join(", ")}` : "Post a few plates to tune this"}
          tiles={taste.picks.map(({ r, mi }) => ({ r, mi }))}
        />

        <section className="mt-8 rounded-2xl bg-white p-4">
          <h2 className="font-display text-lg font-semibold text-zinc-900">What are you in the mood for?</h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {topCuisines.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCuisine(c);
                  setPrice(null);
                }}
                className={`min-h-11 rounded-full px-3.5 text-xs focus-visible:outline-2 focus-visible:outline-pm-orange ${
                  cuisine === c ? "bg-pm-orange text-white" : "bg-pm-orange-tint text-zinc-900"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
          {cuisine && (
            <>
              <p className="mono-label mt-3 text-zinc-500">How much do you want to spend?</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[...PRICES, "any"].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPrice(p)}
                    className={`min-h-11 rounded-full px-3.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-pm-orange ${
                      price === p ? "bg-pm-orange text-white" : "bg-pm-orange-tint text-zinc-900"
                    }`}
                  >
                    {p === "any" ? "Any price" : p}
                  </button>
                ))}
              </div>
            </>
          )}
          {cuisine && price && (
            <div className="mt-3">
              <h3 className="font-display text-base font-semibold text-zinc-900">Recommended</h3>
              <div className="-mx-1 mt-3 flex gap-3 overflow-x-auto px-1 pb-2">
                {mood.length === 0 && (
                  <p className="text-sm text-pm-grey-text">Nothing matches. Try another price or widen the radius.</p>
                )}
                {mood.map(({ r, mi }) => (
                  <Card key={r.id} r={r} mi={mi} />
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
