"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  MORPH_INK,
  MORPH_N,
  NavMorphEngine,
  prefersReducedMotion,
  recentLastActive,
  setLastActive,
} from "@/lib/navMorph";

/**
 * The bottom nav's "Morph" (owner-approved, probe/nav-motion-demo.html): when
 * the active tab changes, the orange icon matter flows from the old icon to
 * the new one, then hands off to the real icon + label in the frame the
 * overlay hides. The engine is in lib/navMorph.ts; this is the React glue.
 *
 * Trigger: the active tab derived from the pathname, so taps, back/forward and
 * swipe-back all play. A tap also starts the flight immediately (`tap`) so a
 * slow route change doesn't leave the nav dead; the pathname effect then sees
 * the flight already heading there and does nothing, so two never run. If the
 * route never follows the tap, the orange flies back after a grace period.
 *
 * Usage: destructure `attachRow` out of the result (the refs lint taints the whole object otherwise) and put it as `ref` on a `relative` element wrapping the slots, render
 * `overlay` inside it, mark each icon wrapper `data-nav-icon={key}` (the Post
 * disc too), colour by `lit` (not by pathname), and drop `transition-colors`
 * while `instant` is true so the handoff is a hard cut.
 */

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const Overlay = memo(function Overlay({ onSvg }: { onSvg: (el: SVGSVGElement | null) => void }) {
  return (
    <svg
      ref={onSvg}
      aria-hidden="true"
      focusable="false"
      width={0}
      height={0}
      className="pointer-events-none absolute left-0 top-0 z-[3] overflow-visible"
      style={{ visibility: "hidden" }}
    >
      {Array.from({ length: MORPH_N }, (_, i) => (
        <circle key={i} cx={0} cy={0} r={1} fill={MORPH_INK} />
      ))}
    </svg>
  );
});

export function useNavMorph(active: string | null) {
  /* State-backed callback refs, so the effect re-runs if either element
     (re)mounts and no ref object escapes into render. */
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const engine = useRef<NavMorphEngine | null>(null);
  const target = useRef<string | null>(active);
  const activeRef = useRef<string | null>(active);
  const seen = useRef(false);
  const guard = useRef(0);
  const [lit, setLit] = useState<string | null>(active);
  const [instant, setInstant] = useState(false);
  const [kick, setKick] = useState({ key: "", n: 0 });
  const [plusHidden, setPlusHidden] = useState(false);

  const light = useCallback((key: string | null) => {
    setLit(key);
    if (key && key !== "post") setKick((k) => ({ key, n: k.n + 1 }));
  }, []);

  const land = useCallback((to: string) => {
    setPlusHidden(false);
    setInstant(true);
    light(to);
    /* re-enable the colour transition once the hard cut has painted */
    requestAnimationFrame(() => requestAnimationFrame(() => setInstant(false)));
  }, [light]);

  const retarget = useCallback(
    (to: string | null) => {
      const eng = engine.current;
      const prev = target.current;
      if (to === prev) return;
      target.current = to;
      const flying = !!eng?.flying;
      if (
        eng && to !== null && (flying || prev !== null) && !prefersReducedMotion() &&
        eng.fly(flying ? null : prev, to, () => land(to))
      ) {
        setLit(null);
        setPlusHidden(eng.postActive);
        return;
      }
      eng?.cancel();
      setPlusHidden(false);
      light(to);
    },
    [land, light],
  );

  useIsoLayoutEffect(() => {
    if (!row || !svg) return;
    const eng = new NavMorphEngine(row, svg);
    engine.current = eng;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) { first = false; return; }
      eng.invalidate();
      if (eng.flying) {
        eng.cancel();
        setPlusHidden(false);
        setLit(target.current);
      }
    });
    ro.observe(row);
    const warm = requestAnimationFrame(() => eng.warm());
    document.fonts?.ready.then(() => { eng.invalidate(); eng.warm(); });
    return () => {
      cancelAnimationFrame(warm);
      ro.disconnect();
      eng.cancel();
      engine.current = null;
    };
  }, [row, svg]);

  useIsoLayoutEffect(() => {
    activeRef.current = active;
    if (!seen.current) {
      seen.current = true;
      /* A remounted nav carries the flight on from the tab it last showed. */
      const prior = recentLastActive();
      if (prior && prior !== active) target.current = prior;
    }
    retarget(active);
    setLastActive(active);
  }, [active, retarget]);

  useEffect(() => () => window.clearTimeout(guard.current), []);

  const tap = useCallback(
    (key: string) => {
      retarget(key);
      window.clearTimeout(guard.current);
      guard.current = window.setTimeout(() => retarget(activeRef.current), 2500);
    },
    [retarget],
  );

  return {
    attachRow: setRow,
    overlay: <Overlay onSvg={setSvg} />,
    lit,
    instant,
    kick,
    plusHidden,
    tap,
  };
}
