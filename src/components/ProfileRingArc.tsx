"use client";

import { useLayoutEffect, useRef } from "react";
import { reducedMotion } from "@/lib/popIn";

/**
 * The progress ring on someone else's profile (phone `PhoneProfileCard`, web
 * `/u/[id]`): a grey track and an orange arc that, on arrival, fills from
 * empty to exactly where that person is (Calvin, 2026-12-07). Not the whole
 * ring, only up to `frac`. Fills by stroke-dashoffset, then a soft flash on
 * the crest of the arc.
 *
 * The server renders the final state; the layout effect starts the fill before
 * first paint, so there is no flash of the finished ring and no hydration
 * mismatch. It runs once per mount (one page visit) and not at all under
 * `prefers-reduced-motion`. Only used where `animateIn` is asked for.
 */
export const RING_START_DELAY_MS = 120;
/** Roughly when the arc lands, for anything that wants to follow it (the flavor pop). */
export const RING_LAND_MS = RING_START_DELAY_MS + 650;

export function ProfileRingArc({
  size,
  r,
  frac,
  strokeWidth = 4,
  animateIn = false,
  className = "",
}: {
  size: number;
  r: number;
  /** 0..1, how far round the ring this person is. */
  frac: number;
  strokeWidth?: number;
  animateIn?: boolean;
  className?: string;
}) {
  const arcRef = useRef<SVGCircleElement>(null);
  const tipRef = useRef<SVGCircleElement>(null);
  const C = 2 * Math.PI * r;
  const target = C * (1 - Math.max(0, Math.min(1, frac)));
  const mid = size / 2;
  const angle = 2 * Math.PI * Math.max(0, Math.min(1, frac));
  const tipX = mid + r * Math.cos(angle);
  const tipY = mid + r * Math.sin(angle);

  useLayoutEffect(() => {
    const arc = arcRef.current;
    if (!animateIn || !arc || reducedMotion() || frac <= 0) return;
    // Intentionally past DESIGN.md's <=300ms motion budget: the owner asked for this fill.
    const dur = Math.round(500 + 300 * Math.min(1, frac));
    const fill = arc.animate(
      [{ strokeDashoffset: C + strokeWidth * 2 }, { strokeDashoffset: target }],
      { duration: dur, delay: RING_START_DELAY_MS, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" },
    );
    const tip = tipRef.current;
    const flash =
      tip && frac > 0.03
        ? tip.animate(
            [
              { opacity: 0.85, transform: "scale(0.6)" },
              { opacity: 0, transform: "scale(2.4)" },
            ],
            { duration: 420, delay: RING_START_DELAY_MS + dur - 80, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" },
          )
        : null;
    return () => {
      fill.cancel();
      flash?.cancel();
    };
  }, [animateIn, frac, C, target, strokeWidth]);

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={`absolute inset-0 -rotate-90 ${className}`} aria-hidden="true">
      <circle cx={mid} cy={mid} r={r} fill="none" stroke="var(--pm-grey-tint)" strokeWidth={strokeWidth} />
      <circle
        ref={arcRef}
        cx={mid}
        cy={mid}
        r={r}
        fill="none"
        stroke="var(--pm-orange)"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={`${C} ${C}`}
        strokeDashoffset={target}
      />
      {animateIn && frac > 0.03 && (
        <circle ref={tipRef} className="rank-ring-tipflash" cx={tipX} cy={tipY} r={strokeWidth * 1.4} />
      )}
    </svg>
  );
}
