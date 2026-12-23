"use client";

import { FEED_SORTS, type FeedSort } from "@/lib/feedSort";
import { useSlidingPill } from "@/lib/useSlidingPill";
import { FlameIcon } from "@/components/icons";

/** The same brick-red `RestaurantMap.tsx`'s `heatColorForPercent` gives a
    hot rating percent — reused here rather than invented fresh, so
    "Trending" reads with the same warmth the app already uses for a
    scorching number instead of a second, unrelated red. */
const HEAT_RED = "#9a2c10";

type SortProps = {
  active: FeedSort;
  onChange: (sort: FeedSort) => void;
};

/** The small mark beside each word. Its moving parts are classed for phone.css
    ("New / Trending marks"), which plays them when the word is picked. */
const SORT_MARKS: Record<FeedSort, React.ReactNode> = {
  new: (
    <>
      <path className="pm-mark-spark" d="M11 2c.8 6 4 9.2 10 10-6 .8-9.2 4-10 10-.8-6-4-9.2-10-10 6-.8 9.2-4 10-10z" />
      <path
        className="pm-mark-twinkle"
        fill="currentColor"
        stroke="none"
        d="M19.5 0c.4 2.9 1.6 4.1 4.5 4.5-2.9.4-4.1 1.6-4.5 4.5-.4-2.9-1.6-4.1-4.5-4.5 2.9-.4 4.1-1.6 4.5-4.5z"
      />
    </>
  ),
  trending: (
    <>
      <path className="pm-mark-line" pathLength={1} d="M2 18l7-7 4 4 8-8" />
      <path className="pm-mark-head" d="M14.5 7H21v6.5" />
    </>
  ),
};

/**
 * New / Trending on the phone: two words on the second line of the feed's glass
 * pill, centred with near me under the camera (Calvin, 2026-12-21: the pills
 * under the bar were "too many", so there is no track, no lens and no flame).
 * The mark beside the picked one turns orange and moves once: New's sparkle
 * spins in and twinkles, Trending's arrow draws itself upward.
 *
 * It must not compete with Feed / Friends / Map above (Calvin, same day): same
 * typeface but clearly smaller, lighter and softer, with the orange underline
 * left to the row that picks the feed. The ink cannot go any paler than this and
 * still clear 4.5:1 when the bar is over a black photo.
 */
export function FeedSortWords({ active, onChange }: SortProps) {
  return (
    <div role="tablist" aria-label="Feed order" className="flex">
      {FEED_SORTS.map((sort) => {
        const on = sort.value === active;
        return (
          <button
            key={sort.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(sort.value)}
            className={`flex h-11 items-center gap-[5px] rounded-full px-3 text-[12.5px] text-[#3b3325] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-pm-orange ${
              on ? "font-semibold" : "font-normal"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={`h-[15px] w-[15px] shrink-0 overflow-visible transition-colors ${
                on ? "text-pm-orange" : "text-[#5c5140]"
              }`}
            >
              {SORT_MARKS[sort.value]}
            </svg>
            {/* Holds the heavier width in both states, so nothing shifts. */}
            <span className="pm-glass-word" data-word={sort.label}>
              {sort.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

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
 * `/feed` draws this one and `/m/feed` draws `FeedSortWords` above, both from
 * `FEED_SORTS`, so the two cannot disagree about the orderings. It is sized to the labels rather than stretched full
 * width — this is a modifier on the feed, not the feed's own navigation.
 *
 * Only ever rendered on Discover. The Friends feed is chronological by
 * specification, so there is nothing there to switch between.
 */
export function FeedSortSwitch({ active, onChange }: SortProps) {
  const { trackRef, pillRef, item } = useSlidingPill(active);

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label="Feed order"
      className="relative inline-flex rounded-full bg-pm-grey-tint p-1"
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
            ref={item(sort.value)}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(sort.value)}
            style={trending && on ? { color: HEAT_RED } : undefined}
            className={`relative z-10 flex min-h-8 items-center gap-1 whitespace-nowrap rounded-full px-3.5 font-mono text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
              trending
                ? on
                  ? ""
                  : "text-pm-orange-text/80 hover:text-pm-orange-text"
                : on
                  ? "text-zinc-900"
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
