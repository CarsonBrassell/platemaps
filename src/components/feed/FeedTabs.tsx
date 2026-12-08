"use client";

import type { FeedTab } from "./types";
import { useSlidingIndicator } from "@/lib/tabMotion";

/**
 * Three feeds, named as feeds. The friend feed is a separate feed and not a
 * filter on the first one: its own query (getFriendsFeed), its own order
 * (chronological, nothing buried) and its own reaction (a like, with no count
 * and no points). The map feed is the same two audiences drawn as pins, picked
 * with the switch inside the map card.
 */
const TABS: ReadonlyArray<{ value: FeedTab; label: string }> = [
  { value: "discover", label: "Feed" },
  { value: "friends", label: "Friend feed" },
  { value: "map", label: "Map feed" },
];

export function FeedTabs({
  active,
  onChange,
  /** Lets a caller that owns the row's spacing cancel the default `mb-5`. */
  className = "",
}: {
  active: FeedTab;
  onChange: (tab: FeedTab) => void;
  className?: string;
}) {
  const { listRef, indicatorRef, tabRef } = useSlidingIndicator(active, "web-feed-tabs");
  return (
    /* Plain text tabs (design swapped with the global header nav): the active
       tab is marked by weight and a short orange underline, not a pill. */
    <div
      role="tablist"
      aria-label="Feed filter"
      ref={listRef}
      className={`relative mb-5 flex items-center gap-5 text-sm ${className}`}
    >
      {TABS.map((tab) => {
        const on = tab.value === active;
        return (
          <button
            key={tab.value}
            ref={tabRef(tab.value)}
            role="tab"
            aria-selected={on}
            /* First-run walkthrough anchor — see CoachTour.tsx. The map step
               is the one that is not a nav destination, which is why it sits
               immediately after the step that lands you on this screen. */
            data-coach={tab.value === "map" ? "map" : tab.value === "discover" ? "feedtab" : undefined}
            onClick={() => onChange(tab.value)}
            className={`relative inline-flex min-h-11 items-center whitespace-nowrap rounded-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pm-orange ${
              on
                ? "font-semibold text-zinc-900"
                : "text-zinc-500 hover:text-zinc-900"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
      {/* One bar that slides (transform only) to the active tab. */}
      <span
        ref={indicatorRef}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 left-0 h-[2px] w-5 rounded-full bg-pm-orange opacity-0"
      />
    </div>
  );
}
