"use client";

import { useLayoutEffect, useRef } from "react";
import type { FeedTab } from "@/components/feed/types";
import { useSlidingIndicator } from "@/lib/tabMotion";

/**
 * The feed's screen tabs, phone version.
 *
 * Rank 2 in DESIGN.md's control hierarchy: plain text, the active tab marked by
 * weight, orange ink and a short orange underline. **Never pills** — the phone
 * nav at the bottom is rank 1 and the comment sort inside CommentsScreen is
 * rank 3, so if this wore a pill the three would read as one menu in three
 * places. The accent moving into the label is still rank 2: the row gains no
 * track and no fill, so what separates it from rank 1 is unchanged.
 *
 * **The feed leads, and it is the screen's launch view** (PhoneFeedScreen's
 * initial tab). The order is the web's, in the same sequence, which is the
 * point: two surfaces showing the same three feeds should not disagree about
 * which one is first.
 *
 * This has been both ways. The map led for a while on the argument that the
 * map is what the feed is *for* on a phone — you are standing somewhere — and
 * that reversed the web's order deliberately. It is back to feed-first, and
 * the reversal took its cost with it: MapLibre is the largest battery and jank
 * expense in the product, and with the map behind a tap, only a visitor who
 * asks for it downloads the chunk and boots a WebGL context. `next/dynamic` in
 * PhoneFeedMapPanel is what scopes that download to the map's own mount, so
 * this ordering is the difference between everyone paying once and only the
 * people who want a map paying at all. Moving the map back to the front is a
 * product call that is allowed to be made again — just make it knowing that is
 * what it buys and spends.
 *
 * Still a separate component from the web's `FeedTabs` rather than a prop on
 * it: the hit area differs (min-h-11 thumb targets) and so does the muted
 * colour (`--pm-grey-text` on the cream ground, where the web uses zinc-500).
 * The `FeedTab` values are the web's, deliberately — the two versions must not
 * disagree about which query backs which tab.
 */
const TABS: ReadonlyArray<{ value: FeedTab; label: string }> = [
  { value: "discover", label: "Feed" },
  { value: "friends", label: "Friends feed" },
  { value: "map", label: "Map" },
];

export function PhoneFeedTabs({
  active,
  onChange,
  /**
   * Drawn over the night tiles rather than on the cream ground.
   *
   * The map tab floats this row on top of the map now (see PhoneFeedScreen), so
   * the two muted/active colours have to come off the tiles instead of off
   * `#F7F4EC`. Only the ink changes — no track, no fill, no pill. This is still
   * rank 2 wearing rank 2's clothes, which is the whole reason the row can move
   * onto the map without turning into a third kind of control. The active
   * underline stays `--pm-orange`: it is the one accent, and it reads on both
   * grounds.
   *
   * The active *label* is the one thing that does not carry across. On cream it
   * is `--pm-orange-text` (#A8481A), which is the darkened orange that clears
   * 4.5:1 at label sizes — and darkening is exactly what makes it illegible
   * against the night tiles, so here the active tab stays cream and the
   * underline alone carries the accent.
   */
  onDark = false,
  glass = false,
}: {
  active: FeedTab;
  onChange: (tab: FeedTab) => void;
  onDark?: boolean;
  /** Inside the glass bubble: equal thirds, an underline the width of the word,
      and "Friends" for short so the search and bell fit beside it. No white
      lens: that is the bottom nav's. The words are Fraunces, the bar's one bit
      of brand; New / Trending under them stays sans so it does not compete. */
  glass?: boolean;
}) {
  /* text-base, not the web's text-sm: these are read at arm's length, and the
     row can afford it. Measured at 390px: the three labels plus their two 20px
     gaps come to 202px (worst case, "Friends feed" active and so bold) inside
     the 358px `px-4` leaves, so nothing wraps or truncates. That 156px of slack
     is what the larger size is spending, and it only exists because this row
     has nothing else on it — the sort switch and search sit on the row below
     (see PhoneFeedScreen). Anything that joins this row has to re-measure. */
  const { listRef, indicatorRef, tabRef } = useSlidingIndicator(active, "phone-feed-tabs");

  /* Glass: the indicator is a whole third wide and the line inside it takes the
     width of the current word, measured, so it stretches as it slides. */
  const lineRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const line = lineRef.current;
    const word = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"] > span');
    if (!glass || !line || !word) return;
    const fit = () => {
      line.style.width = `${word.offsetWidth}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(word);
    return () => observer.disconnect();
  }, [active, glass, listRef]);
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Feed filter"
      className={glass ? "font-display relative flex min-w-0 flex-1 text-[17px]" : "relative flex items-center gap-5 text-base"}
    >
      {glass && (
        <span
          ref={indicatorRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 flex w-1/3 items-end justify-center pb-[5px] opacity-0"
        >
          <span
            ref={lineRef}
            className="h-[3px] shrink-0 rounded-full bg-pm-orange transition-[width] duration-[240ms] ease-[cubic-bezier(0.2,0.8,0.3,1)] motion-reduce:transition-none"
          />
        </span>
      )}
      {TABS.map((tab) => {
        const on = tab.value === active;
        return (
          <button
            key={tab.value}
            ref={tabRef(tab.value)}
            type="button"
            role="tab"
            aria-selected={on}
            /* First-run walkthrough anchor — the web tabs carry the same one. */
            data-coach={tab.value === "map" ? "map" : tab.value === "discover" ? "feedtab" : undefined}
            onClick={() => onChange(tab.value)}
            /* min-h-11 rather than the web's padding-free text hit area: the
               tab is a thumb target here, and the underline is positioned off
               the bottom of that 44px box rather than off the text.

               It was shaved to min-h-10 while the map was the launch view, on
               the argument that this row sat directly above a full-screen map
               and every point of height counted. The feed leads now, so the
               row usually sits above scrolling cards, and there is nothing
               left buying that 4px back from the AGENTS.md floor. */
            className={`relative inline-flex min-h-11 items-center whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-pm-orange ${
              glass ? "flex-1 basis-0 justify-center rounded-full" : "rounded-sm focus-visible:outline-offset-4"
            } ${
              glass && !onDark
                ? on
                  ? "font-bold text-[#17140f]"
                  : "font-semibold text-[#2b261d]"
                : onDark
                ? /* Cream for the active tab and the switch's own muted
                     `#d3dae1` for the rest, so the two controls floating on the
                     map agree about what "not selected" looks like. Both sit on
                     the top scrim PhoneFeedScreen lays down, which is what
                     carries them over a bright stretch of tiles. */
                  on
                  ? "font-semibold text-[#F7F4EC]"
                  : "text-[#d3dae1]"
                : on
                  ? /* --pm-orange-text, never --pm-orange: at a 16px label this
                       is small text, and the undarkened orange is a fill/large-
                       numeral colour that misses 4.5:1 on cream (AGENTS.md). */
                    "font-semibold text-pm-orange-text"
                  : /* On the cream ground, so --pm-grey-text rather than
                       zinc-500, which is only 4.28:1 here. */
                    "text-pm-grey-text"
            }`}
          >
            {glass ? <span>{tab.value === "friends" ? "Friends" : tab.label}</span> : tab.label}
          </button>
        );
      })}
      {/* One bar that slides (transform only) to the active tab. */}
      {!glass && (
        <span
          ref={indicatorRef}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1 left-0 h-[2px] w-5 rounded-full bg-pm-orange opacity-0"
        />
      )}
    </div>
  );
}
