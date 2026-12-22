"use client";

import { useCallback, useLayoutEffect, useRef } from "react";
import { MOTION_EASE, prefersReducedMotion } from "@/lib/tabMotion";

/**
 * The white segment of a small switch, gliding (220ms) to the selected option.
 *
 * It is sized to the option instantly and moved FLIP-style with transform only:
 * the pill is given its final left/width, then animated from the previous visual
 * rectangle (translateX + scaleX) back to identity, so it rests undistorted and
 * a second tap mid-glide restarts from where the pill currently is.
 *
 * The pill must be absolutely placed in the track with `transform-origin: left`
 * and start at opacity 0.
 */
export function useSlidingPill(active: string) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const items = useRef(new Map<string, HTMLElement>());
  const placed = useRef(false);

  useLayoutEffect(() => {
    const pill = pillRef.current;
    const track = trackRef.current;
    if (!pill || !track) return;
    const place = () => {
      const el = items.current.get(active);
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

  /** `ref={item(value)}` on each option. */
  const item = useCallback(
    (value: string) => (el: HTMLElement | null) => {
      if (el) items.current.set(value, el);
      else items.current.delete(value);
    },
    [],
  );

  return { trackRef, pillRef, item };
}
