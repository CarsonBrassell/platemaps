"use client";

import { useLayoutEffect, useRef } from "react";
import { FEED_SORTS, type FeedSort } from "@/lib/feedSort";
import { MOTION_EASE, prefersReducedMotion } from "@/lib/tabMotion";
import { FlameIcon } from "@/components/icons";

/** The same brick-red `RestaurantMap.tsx`'s `heatColorForPercent` gives a
    hot rating percent — reused here rather than invented fresh, so
    "Trending" reads with the same warmth the app already uses for a
    scorching number instead of a second, unrelated red. */
const HEAT_RED = "#9a2c10";

/**
 * Trending / New, for the Discover feed.
 *
 * **Rank 3 in DESIGN.md's control hierarchy** — a segmented control on a tan
 * track, selected segment white with ink text, mono labels. That rank is the
 * whole reason it does not look like the tabs directly above it: those are
 * rank 2 (plain text, orange underline) and pick *which feed you are reading*;
 * this picks how that one feed is ordered. Three ranks of control must never
 * wear the same clothes, and a sort that looked like a tab would read as a
 * fourth feed.
 *
 * Shared by `/feed` and `/m/feed` rather than written twice: the two surfaces
 * duplicate layout on purpose, but an ordering they disagree about is a bug,
 * not a phone shape. It is sized to the labels rather than stretched full
 * width — this is a modifier on the feed, not the feed's own navigation.
 *
 * Only ever rendered on Discover. The Friends feed is chronological by
 * specification, so there is nothing there to switch between.
 */
export function FeedSortSwitch({
  active,
  onChange,
  glass = false,
}: {
  active: FeedSort;
  onChange: (sort: FeedSort) => void;
  /** Its own see-through bubble over the feed (phone.css, "Glass bars"). */
  glass?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const btns = useRef(new Map<string, HTMLButtonElement>());
  const placed = useRef(false);

  /* The white segment glides (220ms) to the selected option. It is sized to the
     option instantly and moved FLIP-style with transform only: the pill is
     given its final left/width, then animated from the previous visual
     rectangle (translateX + scaleX) back to identity, so it rests undistorted
     and a second tap mid-glide restarts from where the pill currently is. */
  useLayoutEffect(() => {
    const pill = pillRef.current;
    const track = trackRef.current;
    if (!pill || !track) return;
    const place = () => {
      const el = btns.current.get(active);
      if (!el) return;
      const before = placed.current ? pill.getBoundingClientRect() : null;
      pill.getAnimations().forEach((a) => a.cancel());
      pill.style.left = `${el.offsetLeft}px`;
      pill.style.width = `${el.offsetWidth}px`;
      pill.style.opacity = "1";
      placed.current = true;
      if (!before || before.width === 0 || prefersReducedMotion()) return;
      const after = pill.getBoundingClientRect();
      const dx = before.left - after.left;
      const sx = before.width / after.width;
      if (Math.abs(dx) < 0.5 && Math.abs(sx - 1) < 0.01) return;
      pill.animate(
        [
          { transform: `translateX(${dx}px) scaleX(${sx})` },
          { transform: "translateX(0) scaleX(1)" },
        ],
        { duration: 220, easing: MOTION_EASE },
      );
    };
    place();
    let initial = true;
    const ro = new ResizeObserver(() => {
      /* Observing fires once straight away; that is not a resize. */
      if (initial) {
        initial = false;
        return;
      }
      /* A re-measure from a size change must snap, not glide. */
      placed.current = false;
      place();
    });
    ro.observe(track);
    return () => ro.disconnect();
  }, [active]);

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label="Feed order"
      className={`relative inline-flex rounded-full p-1 ${glass ? "pm-glass pm-glass-thick" : "bg-pm-grey-tint"}`}
    >
      <span
        ref={pillRef}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 top-1 rounded-full bg-white opacity-0"
        style={{ transformOrigin: "left center" }}
      />
      {FEED_SORTS.map((sort) => {
        const on = sort.value === active;
        const trending = sort.value === "trending";
        return (
          <button
            key={sort.value}
            ref={(el) => {
              if (el) btns.current.set(sort.value, el);
              else btns.current.delete(sort.value);
            }}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(sort.value)}
            style={trending && on ? { color: HEAT_RED } : undefined}
            className={`relative z-10 flex min-h-8 items-center gap-1 whitespace-nowrap rounded-full px-3.5 font-mono text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
              trending
                ? on
                  ? ""
                  : glass
                    ? "text-[#7a2b06]"
                    : "text-pm-orange-text/80 hover:text-pm-orange-text"
                : on
                  ? "text-zinc-900"
                  : glass
                    ? "text-[#2b261d]"
                    : "text-pm-grey-text hover:text-zinc-900"
            }`}
          >
            {/* The flame's fills are its own fixed orange-to-red gradient
                (see FlameIcon) — it isn't recolored here, it's why "Trending"
                gets one at all. */}
            {trending && <FlameIcon className="h-3 w-3" />}
            {sort.label}
          </button>
        );
      })}
    </div>
  );
}
