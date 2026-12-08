"use client";

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { MOTION_EASE, prefersReducedMotion } from "@/lib/tabMotion";

const DURATION_MS = 260;
const FADE_MS = 220;
const STAGGER_MS = 8;
const STAGGER_CAP_MS = 40;
/** A capture older than this belongs to a request that never answered. */
const PENDING_TTL_MS = 8000;

type Pending = { rects: Map<string, DOMRect>; endpoint: string; at: number };

/**
 * FLIP the post cards when the feed's sort changes, and only then.
 *
 * Sorting is a server round trip, not a client reorder: changing it changes the
 * endpoint, and `usePostFeed` drops the list to null until the new one lands.
 * So this does two things around that gap.
 *
 * - `begin(nextEndpoint)` is called from the sort handler *before* the state
 *   change. It measures every `[data-flip-id]` card inside `containerRef` (the
 *   FIRST rects, which include any in-flight transform) and holds the current
 *   list so the screen can keep showing it, inert, instead of flashing a
 *   skeleton. The held list is returned as `held`; it is null as soon as the
 *   new list arrives or the endpoint moves on.
 * - When `posts` becomes non-null for that endpoint, a layout effect measures
 *   the LAST rects, inverts, and plays with WAAPI `element.animate` (transform
 *   only, 260ms, stagger capped at 40ms). Cards present in both lists move;
 *   cards only in the new list fade in; cards well off-screen skip. Load-more,
 *   pull-to-refresh and optimistic patches never play, because no capture is
 *   pending for them.
 *
 * Reduced motion keeps the hold (no skeleton flash) but plays nothing.
 */
export function useFlip<T extends { id: string }>({
  posts,
  shown,
  endpoint,
}: {
  /** The feed hook's raw list: null while a fetch is in flight. */
  posts: T[] | null;
  /** What is rendered when `posts` is loaded (after filters). */
  shown: T[];
  endpoint: string;
}): {
  containerRef: RefObject<HTMLDivElement | null>;
  begin: (nextEndpoint: string) => void;
  held: T[] | null;
} {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pending = useRef<Pending | null>(null);
  const running = useRef(new Map<Element, Animation>());
  const [heldState, setHeldState] = useState<{ endpoint: string; items: T[] } | null>(null);

  const held =
    posts === null && heldState && heldState.endpoint === endpoint ? heldState.items : null;

  const displayed = held ?? shown;
  const displayedRef = useRef(displayed);
  useLayoutEffect(() => {
    displayedRef.current = displayed;
  });

  const begin = useCallback((nextEndpoint: string) => {
    const root = containerRef.current;
    const rects = new Map<string, DOMRect>();
    root?.querySelectorAll<HTMLElement>("[data-flip-id]").forEach((el) => {
      rects.set(el.dataset.flipId as string, el.getBoundingClientRect());
    });
    pending.current = { rects, endpoint: nextEndpoint, at: performance.now() };
    const items = displayedRef.current;
    if (items.length > 0) setHeldState({ endpoint: nextEndpoint, items });
  }, []);

  useLayoutEffect(() => {
    const p = pending.current;
    if (!p || posts === null) return;
    pending.current = null;
    if (p.endpoint !== endpoint) return;
    if (performance.now() - p.at > PENDING_TTL_MS) return;
    const root = containerRef.current;
    if (!root || prefersReducedMotion()) return;

    // Anything of ours still in flight would distort the LAST measurement.
    running.current.forEach((a) => a.cancel());
    running.current.clear();

    const vh = window.innerHeight;
    const near = (r: { top: number; bottom: number }) => r.bottom > -200 && r.top < vh + 200;
    let rank = 0;
    root.querySelectorAll<HTMLElement>("[data-flip-id]").forEach((el) => {
      const last = el.getBoundingClientRect();
      const first = p.rects.get(el.dataset.flipId as string);
      let anim: Animation | null = null;
      if (first) {
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        if (!near(first) && !near(last)) return;
        anim = el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
          {
            duration: DURATION_MS,
            easing: MOTION_EASE,
            delay: Math.min(rank * STAGGER_MS, STAGGER_CAP_MS),
            fill: "backwards",
          },
        );
      } else if (p.rects.size > 0 && near(last)) {
        anim = el.animate(
          [
            { opacity: 0, transform: "translateY(10px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          {
            duration: FADE_MS,
            easing: MOTION_EASE,
            delay: Math.min(rank * STAGGER_MS, STAGGER_CAP_MS),
            fill: "backwards",
          },
        );
      }
      if (!anim) return;
      rank += 1;
      running.current.set(el, anim);
      const done = anim;
      done.onfinish = done.oncancel = () => {
        if (running.current.get(el) === done) running.current.delete(el);
      };
    });
  }, [posts, endpoint]);

  return { containerRef, begin, held };
}
