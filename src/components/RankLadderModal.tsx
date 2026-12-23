"use client";

import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Dialog } from "@/components/feed/Dialog";
import { RankInsignia } from "@/components/RankInsignia";
import { formatPoints } from "@/lib/points";
import { useOnPhone } from "@/lib/useOnPhone";
import { RANKS, rankFor } from "@/lib/ranks";

/**
 * Every rank, one at a time: swipe left for the ranks above, right for the
 * ones below (Calvin, 2026-11-30: "click on the rank and see all the different
 * ranks ... swipe right or left and it shows all the next ranks"). It opens on
 * the person's current rank. It replaced a top-to-bottom list of the ten rungs.
 *
 * Opened from:
 * - the owner's `RankRing` (own profile, web `/account` and phone, through
 *   `PlatePointsPanel` and `PhoneFlavorProfile`);
 * - `RankLadderButton` on someone else's profile (web `/u/[id]`, phone
 *   `PhoneProfileCard`).
 *
 * The swipe is native scroll-snap (`.snap-track` / `.snap-item` in
 * globals.css, the same track `PostMediaCarousel` uses), so iOS momentum and
 * axis locking are the browser's, not ours. The page index is read back from
 * `scrollLeft`. Arrow keys and the prev/next buttons move one page for mouse
 * and keyboard. `prefers-reduced-motion` jumps instead of gliding.
 *
 * With `name` set it is a visitor's view of someone else: the rank they hold
 * is marked, and the ones above say "Not reached yet" without a number,
 * because how far someone is from their next title is their business
 * (Calvin, 2026-11-28, see `PhoneProfileCard`).
 */
export function RankLadderModal({
  points,
  onClose,
  name,
}: {
  points: number;
  onClose: () => void;
  /** Whose ranks these are, on someone else's profile. Omit on your own. */
  name?: string;
}) {
  const p = Math.max(0, points);
  const current = rankFor(p);
  const currentIndex = RANKS.findIndex((r) => r.key === current.key);
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(currentIndex);

  // Open on the current rank, with no glide.
  useLayoutEffect(() => {
    const el = trackRef.current;
    if (el) el.scrollLeft = currentIndex * el.clientWidth;
  }, [currentIndex]);

  const onScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const i = Math.min(RANKS.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    setIndex((prev) => (prev === i ? prev : i));
  }, []);

  const goTo = useCallback((i: number) => {
    const el = trackRef.current;
    if (!el) return;
    const to = Math.min(RANKS.length - 1, Math.max(0, i));
    const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: to * el.clientWidth, behavior: reduced ? "auto" : "smooth" });
    setIndex(to);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(index - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      goTo(0);
    } else if (e.key === "End") {
      e.preventDefault();
      goTo(RANKS.length - 1);
    }
  };

  const onPhone = useOnPhone();
  const shown = RANKS[index];
  /* Small grey text on glass is darker than on the web's white card. */
  const quiet = onPhone ? "text-[#4f4839]" : "text-zinc-500";
  const arrow = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-pm-grey-tint disabled:pointer-events-none disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

  return (
    <Dialog title="Ranks" onClose={onClose} variant="sheet" look="glass">
      <div className="py-4" onKeyDown={onKeyDown}>
        <p className={`mb-2 px-5 text-sm leading-relaxed ${onPhone ? "text-[#4f4839]" : "text-zinc-600"}`}>
          Titles are earned on lifetime Plate Points and never lost. {name ? `${name} has` : "You have"}{" "}
          <span className="font-mono font-semibold tabular-nums text-pm-orange-text">{formatPoints(p)}</span>.
        </p>

        <div
          ref={trackRef}
          onScroll={onScroll}
          tabIndex={0}
          role="group"
          aria-roledescription="carousel"
          aria-label="Ranks, swipe or use the arrow keys to browse"
          className="snap-track flex w-full overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange"
        >
          {RANKS.map((rank, i) => {
            const isCurrent = i === currentIndex;
            const reached = p >= rank.minPoints;
            return (
              <div
                key={rank.key}
                role="group"
                aria-roledescription="slide"
                aria-label={`${rank.title}, rank ${i + 1} of ${RANKS.length}`}
                aria-current={isCurrent ? "true" : undefined}
                aria-hidden={i !== index ? true : undefined}
                className="snap-item flex w-full shrink-0 flex-col items-center px-5 pb-1 pt-3 text-center"
              >
                <span className={reached ? "block" : "block opacity-40"}>
                  <RankInsignia rank={rank.key} size={128} />
                </span>
                <p className={`mono-label mt-2 ${quiet}`}>
                  Rank {i + 1} of {RANKS.length}
                </p>
                <p className="mt-1 font-display text-[26px] font-semibold leading-tight text-zinc-900">{rank.title}</p>
                <p className="mt-1 font-mono text-[13px] tabular-nums text-zinc-600">
                  {rank.minPoints === 0 ? "Start here, 0 PP" : `${formatPoints(rank.minPoints)} PP`}
                </p>
                <p className="mt-3 flex min-h-7 items-center">
                  {isCurrent ? (
                    <span className="rounded-full bg-pm-orange-tint px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-pm-orange-text">
                      {name ? "Current rank" : "You are here"}
                    </span>
                  ) : reached ? (
                    <span className="rounded-full bg-pm-grey-tint px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-pm-grey-text">
                      Reached
                    </span>
                  ) : name ? (
                    <span className={`font-mono text-[11px] uppercase tracking-[0.12em] ${quiet}`}>Not reached yet</span>
                  ) : (
                    <span className={`font-mono text-[11px] uppercase tracking-[0.12em] tabular-nums ${quiet}`}>
                      {formatPoints(rank.minPoints - p)} PP to go
                    </span>
                  )}
                </p>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 px-3">
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            disabled={index === 0}
            aria-label={index > 0 ? `Previous rank: ${RANKS[index - 1].title}` : "Previous rank"}
            className={arrow}
          >
            <svg aria-hidden="true" viewBox="0 0 12 12" className="h-4 w-4">
              <path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {/* Position: the page you are on is the long orange dot; the rank
              the person holds keeps a dark dot so it can be found again. */}
          <div aria-hidden="true" className="flex items-center gap-1.5">
            {RANKS.map((rank, i) => (
              <span
                key={rank.key}
                className={`block h-1.5 rounded-full transition-[width,background-color] duration-200 motion-reduce:transition-none ${
                  i === index ? "w-4 bg-pm-orange" : i === currentIndex ? "w-1.5 bg-zinc-700" : onPhone ? "w-1.5 bg-[#b9ae98]" : "w-1.5 bg-zinc-300"
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => goTo(index + 1)}
            disabled={index === RANKS.length - 1}
            aria-label={index < RANKS.length - 1 ? `Next rank: ${RANKS[index + 1].title}` : "Next rank"}
            className={arrow}
          >
            <svg aria-hidden="true" viewBox="0 0 12 12" className="h-4 w-4">
              <path d="M4.5 2.5 8 6 4.5 9.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        <p aria-live="polite" className="sr-only">
          {shown.title}, rank {index + 1} of {RANKS.length}
        </p>
      </div>
    </Dialog>
  );
}
