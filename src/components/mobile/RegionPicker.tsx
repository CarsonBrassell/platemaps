"use client";

import Link from "next/link";
import { useState } from "react";
import { REGIONS, type RegionId } from "@/lib/region";

const ORDER: RegionId[] = ["sd", "co"];

/**
 * The one question, asked only when location was refused (or is unavailable)
 * and nothing has been chosen yet. Two big cards, then it is remembered.
 */
export function RegionPicker({ onPick }: { onPick: (r: RegionId) => void }) {
  return (
    <div className="min-h-dvh px-4 pb-10 pt-10">
      <p className="font-display text-2xl font-bold text-pm-charcoal">PlateMaps</p>
      <p className="mono-label mt-8">One quick thing</p>
      <h1 className="font-display mt-1 text-[34px] font-bold leading-[1.05] text-pm-charcoal">
        Where are you using PlateMaps?
      </h1>
      <p className="mt-2 text-[15px] text-zinc-700">Pick a state and we&apos;ll open its feed. We&apos;ll remember it.</p>
      <div className="mt-5 flex flex-col gap-3">
        {ORDER.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => onPick(r)}
            className="min-h-11 overflow-hidden rounded-2xl bg-white text-left focus-visible:outline-2 focus-visible:outline-pm-orange"
          >
            <div
              className="flex h-24 items-end justify-between p-3"
              style={{ background: r === "sd" ? "var(--pm-tone-1)" : "var(--pm-tone-2)" }}
            >
              <span className="mono-label">{r === "sd" ? "Home market" : "Just launched"}</span>
              {r === "co" && <span className="font-mono text-[11px] text-pm-grey-text">NEW</span>}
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
      <p className="mt-5 text-center text-xs text-pm-grey-text">You can change this any time from the top of the feed.</p>
    </div>
  );
}

/** The place chip at the top of the feed, and the sheet it opens. */
export function RegionChip({
  region,
  located,
  chosen,
  onChoose,
}: {
  region: RegionId;
  located: RegionId | null;
  chosen: RegionId | null;
  onChoose: (r: RegionId | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="px-4 pt-2">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-pm-charcoal focus-visible:outline-2 focus-visible:outline-pm-orange"
        aria-haspopup="dialog"
      >
        <span aria-hidden className="inline-block h-[7px] w-[7px] rounded-full bg-pm-orange" />
        {REGIONS[region].name}
        <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end bg-pm-charcoal/45" onClick={() => setOpen(false)}>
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
        </div>
      )}
    </div>
  );
}

/** Colorado has no plates yet, and this says so instead of faking any. */
export function ColoradoStarting() {
  return (
    <div className="px-4 pb-10 pt-3">
      <div className="rounded-2xl bg-white p-5">
        <div className="h-20 rounded-xl" style={{ background: "var(--pm-tone-2)" }} />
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
