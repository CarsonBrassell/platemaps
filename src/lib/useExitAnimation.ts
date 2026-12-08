"use client";

import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";

/** Backstop if the exit animation never reports back (hidden tab, no layout). */
const EXIT_FALLBACK_MS = 300;

/**
 * Lets an overlay play its exit before the parent unmounts it.
 *
 * Call `requestClose()` from every close path (Escape, backdrop, X). It sets
 * `closing` so the component can swap in its `animate-*-out` classes, then
 * calls the real `onClose` once the exit animation (or transition) ends, with
 * a short timeout as a fallback. A second request while closing is ignored,
 * and under `prefers-reduced-motion` it closes immediately.
 *
 * Spread `exitEndProps` on the element that carries the exit animation.
 * `requestClose` is referentially stable, so it is safe in effect deps.
 */
export function useExitAnimation(onClose: () => void) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const finish = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    onCloseRef.current();
  }, []);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      finish();
      return;
    }
    setClosing(true);
    timerRef.current = setTimeout(finish, EXIT_FALLBACK_MS);
  }, [finish]);

  const exitEndProps = {
    onAnimationEnd: (e: SyntheticEvent<HTMLElement> & { animationName?: string }) => {
      if (
        closingRef.current &&
        e.target === e.currentTarget &&
        String(e.animationName).endsWith("-out")
      ) {
        finish();
      }
    },
    onTransitionEnd: (e: SyntheticEvent<HTMLElement> & { propertyName?: string }) => {
      if (closingRef.current && e.target === e.currentTarget && e.propertyName === "transform") {
        finish();
      }
    },
  };

  return { closing, requestClose, exitEndProps };
}
