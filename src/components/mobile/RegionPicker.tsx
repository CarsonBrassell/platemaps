"use client";

import Link from "next/link";
import { useState } from "react";
import { createPortal } from "react-dom";
import { REGIONS, type RegionId } from "@/lib/region";

const ORDER: RegionId[] = ["sd", "co"];

/** Tiny deterministic generator so the dots are the same on server and client. */
function dots(seed: number, n: number, place: (u: number, v: number) => [number, number]) {
  let a = seed;
  const rnd = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: n }, () => place(rnd(), rnd()).concat(0.8 + rnd() * 1.6) as [number, number, number]);
}
/* San Diego: a coast running down the left, restaurants clumped along it and inland.
   Denver: one dense core with grid-ish streets spreading out. */
const MAP_DOTS: Record<RegionId, [number, number, number][]> = {
  sd: dots(7, 70, (u, v) => [30 + v * 55 + (u - 0.5) * 30 - u * 8, 8 + u * 74]),
  co: dots(21, 70, (u, v) => [50 + (u - 0.5) * 80 * (0.35 + v * 0.65), 45 + (v - 0.5) * 58 * (0.35 + u * 0.65)]),
};

/** A small night map in the app's map style: dark ground, glowing orange embers. */
function MiniMap({ region, empty = false, glow = false }: { region: RegionId; empty?: boolean; glow?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className={empty ? "h-24 w-full" : "h-28 w-full"} aria-hidden>
      <rect width="100" height="100" fill="#14171c" />
      {region === "sd" ? (
        <path d="M0 0 L28 0 Q22 30 30 52 Q36 74 26 100 L0 100 Z" fill="#1d2733" />
      ) : (
        <g stroke="#232a33" strokeWidth="0.6">
          {[20, 40, 60, 80].map((x) => <line key={`v${x}`} x1={x} y1="0" x2={x} y2="100" />)}
          {[25, 50, 75].map((y) => <line key={`h${y}`} x1="0" y1={y} x2="100" y2={y} />)}
          {/* a few avenues cutting across the grid, and a river bend, so it reads as a city */}
          <line x1="0" y1="85" x2="70" y2="0" />
          <line x1="30" y1="100" x2="100" y2="22" />
          <line x1="0" y1="35" x2="55" y2="100" />
          <path d="M0 62 Q30 55 48 70 T100 66" fill="none" stroke="#1d2733" strokeWidth="2.2" />
        </g>
      )}
      <defs>
        <radialGradient id={`g-${region}`}>
          <stop offset="0" stopColor="#ff9a5a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ff8a4a" stopOpacity="0" />
        </radialGradient>
      </defs>
      {glow && <circle cx="50" cy="50" r="16" fill={`url(#g-${region})`} opacity="0.55" />}
      {!empty && MAP_DOTS[region].map(([x, y, r], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={r * 2.1} fill={`url(#g-${region})`} />
          <circle cx={x} cy={y} r={r * 0.55} fill="#ffc9a3" />
        </g>
      ))}
    </svg>
  );
}

/**
 * The one question, asked only when location was refused (or is unavailable)
 * and nothing has been chosen yet. Two big cards, then it is remembered.
 */
export function RegionPicker({ onPick }: { onPick: (r: RegionId) => void }) {
  return (
    <div className="min-h-dvh px-4 pb-10 pt-10">
      <p className="font-display text-2xl font-bold text-pm-charcoal">PlateMaps</p>
      <p className="mono-label mt-8">Welcome to PlateMaps</p>
      <h1 className="font-display mt-1 text-[34px] font-bold leading-[1.05] text-pm-charcoal">
        Where are you eating?
      </h1>
      <p className="mt-2 text-[15px] text-zinc-700">Pick a place. You can change it any time from the top of the feed.</p>
      <div className="mt-5 flex flex-col gap-3">
        {ORDER.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => onPick(r)}
            className="min-h-11 overflow-hidden rounded-2xl bg-white text-left focus-visible:outline-2 focus-visible:outline-pm-orange"
          >
            <div className="relative">
              <MiniMap region={r} empty={r === "co"} glow={r === "co"} />
              {r === "co" && (
                <span className="absolute right-3 top-3 rounded-full bg-[#F7F4EC] px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-pm-orange-text">
                  New
                </span>
              )}
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="font-display text-[22px] font-bold text-pm-charcoal">{REGIONS[r].name}</p>
                <p className="text-sm text-zinc-500">{REGIONS[r].place}</p>
              </div>
              <span aria-hidden className="font-mono text-lg text-pm-orange-text">→</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The place chip at the top of the feed, and the sheet it opens. */
export function RegionChip({
  region,
  located,
  chosen,
  onChoose,
  compact = false,
}: {
  region: RegionId;
  located: RegionId | null;
  chosen: RegionId | null;
  onChoose: (r: RegionId | null) => void;
  /** Bare text button for the feed's pinned bar; the default is the standalone pill. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={compact ? undefined : "px-4 pt-2"}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-11 items-center gap-1.5 text-pm-charcoal focus-visible:outline-2 focus-visible:outline-pm-orange ${
          compact ? "rounded-full px-2 text-[15px] font-semibold" : "gap-2 rounded-full bg-white px-4 text-sm font-semibold"
        }`}
        aria-haspopup="dialog"
      >
        <span aria-hidden className="inline-block h-[7px] w-[7px] rounded-full bg-pm-orange" />
        {REGIONS[region].name}
        <span aria-hidden className="text-xs">▾</span>
      </button>
      {open &&
        createPortal(
        <div className="fixed inset-0 z-[100] flex items-end bg-pm-charcoal/45" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-label="Choose a state"
            className="w-full rounded-t-3xl bg-[#F7F4EC] px-4 pb-8 pt-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-pm-orange-border" />
            <p className="mono-label">Show the feed for</p>
            {ORDER.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  onChoose(r);
                  setOpen(false);
                }}
                className={`mt-2 flex min-h-14 w-full items-center justify-between rounded-2xl px-4 text-left ${
                  region === r ? "bg-pm-orange-tint" : "bg-white"
                }`}
              >
                <span>
                  <span className="font-display block text-[17px] font-bold text-pm-charcoal">{REGIONS[r].name}</span>
                  <span className="block text-xs text-zinc-500">{REGIONS[r].place}</span>
                </span>
                {region === r && <span className="font-mono text-xs text-pm-orange-text">● ON</span>}
              </button>
            ))}
            {located && chosen && (
              <button
                type="button"
                onClick={() => {
                  onChoose(null);
                  setOpen(false);
                }}
                className="mt-2 min-h-11 w-full rounded-full bg-pm-grey-tint text-sm font-semibold text-pm-charcoal"
              >
                Follow my location ({REGIONS[located].name})
              </button>
            )}
            <p className="mt-3 text-xs text-pm-grey-text">Only your choice is saved on this phone, never where you are.</p>
          </div>
        </div>,
        document.body,
        )}
    </div>
  );
}

/** Colorado has no plates yet, and this says so instead of faking any. */
export function ColoradoStarting() {
  return (
    <div className="pb-10 pt-1">
      <div className="rounded-2xl bg-white p-5">
        <div className="overflow-hidden rounded-xl"><MiniMap region="co" empty /></div>
        <h2 className="font-display mt-4 text-[22px] font-bold text-pm-charcoal">Colorado is just getting started</h2>
        <p className="mt-2 text-[15px] text-zinc-700">
          No plates have been posted here yet. The first ones you post will open the Colorado feed for everyone.
        </p>
        <Link
          href="/m/post"
          className="mt-4 inline-flex min-h-11 items-center rounded-full bg-pm-orange px-5 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-pm-charcoal"
        >
          Post a plate
        </Link>
      </div>
    </div>
  );
}
