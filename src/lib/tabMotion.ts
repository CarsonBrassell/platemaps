"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FeedTab } from "@/components/feed/types";

/** The repo's one easing curve (DESIGN.md motion section). */
export const MOTION_EASE = "cubic-bezier(0.2, 0.8, 0.3, 1)";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Where the underline last came to rest, per control, so a tab row that is
 * remounted by a tab change (the phone's map and list are two separate trees,
 * each with its own copy of the row) can start the new copy where the old one
 * ended and slide from there instead of appearing in place. Only honoured for
 * a moment after it was written, so coming back to the screen later snaps.
 */
const lastPlaced = new Map<string, { x: number; t: number }>();
const CARRY_MS = 800;

/**
 * A sliding orange underline for a row of text tabs.
 *
 * Transform only: the underline is a fixed-width element that is translated to
 * the active tab's `offsetLeft`, so nothing about it touches layout. Offsets
 * are measured with refs and re-measured by a ResizeObserver (the active tab
 * is bolder, so the row's widths change with the selection and when the font
 * lands). The first placement never animates in from zero. A CSS transition
 * does the move, so a second tap mid-slide retargets from wherever the bar
 * currently is.
 *
 * Usage: put `listRef` on the `relative` tablist, `tabRef(key)` on each tab,
 * `indicatorRef` on a `className="absolute left-0 w-5 ... opacity-0"` span.
 */
export function useSlidingIndicator(activeKey: string, scope: string) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const tabs = useRef(new Map<string, HTMLElement>());
  const placed = useRef(false);

  const tabRef = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) tabs.current.set(key, el);
      else tabs.current.delete(key);
    },
    [],
  );

  useLayoutEffect(() => {
    const ind = indicatorRef.current;
    const list = listRef.current;
    if (!ind || !list) return;

    const place = () => {
      const el = tabs.current.get(activeKey);
      if (!el) return;
      const x = el.offsetLeft;
      const reduce = prefersReducedMotion();
      if (!placed.current) {
        const prev = lastPlaced.get(scope);
        const from = prev && !reduce && performance.now() - prev.t < CARRY_MS ? prev.x : x;
        ind.style.transition = "none";
        ind.style.transform = `translateX(${from}px)`;
        ind.style.opacity = "1";
        void ind.offsetWidth; // commit the start position before the move
        placed.current = true;
      }
      ind.style.transition = reduce ? "none" : `transform 240ms ${MOTION_EASE}`;
      ind.style.transform = `translateX(${x}px)`;
      lastPlaced.set(scope, { x, t: performance.now() });
    };

    place();
    const ro = new ResizeObserver(place);
    ro.observe(list);
    tabs.current.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [activeKey, scope]);

  return { listRef, indicatorRef, tabRef };
}

const TAB_ORDER: ReadonlyArray<FeedTab> = ["discover", "friends", "map"];

/**
 * The class that slides a tab's content in from the side you are travelling
 * toward (`tab-in` for a tab to the right, `tab-in-back` for one to the left;
 * see globals.css). Empty on first render and for any render where the tab has
 * not changed since mount, so the screen never animates on arrival. Put it on a
 * wrapper with `key={tab}`.
 */
export function useTabDirection(tab: FeedTab): string {
  const [state, setState] = useState<{ tab: FeedTab; dir: 0 | 1 | -1 }>({ tab, dir: 0 });
  let dir = state.dir;
  if (state.tab !== tab) {
    dir = TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(state.tab) ? 1 : -1;
    setState({ tab, dir });
  }
  return dir === 1 ? "tab-in" : dir === -1 ? "tab-in-back" : "";
}
