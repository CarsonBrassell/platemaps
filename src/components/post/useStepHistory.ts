"use client";

import { useEffect, useRef } from "react";

/** What a step writes into the history entry, alongside whatever the router keeps there. */
type StepState = Record<string, unknown> & {
  __pmStep?: number;
  __pmDepth?: number;
  __pmGuard?: boolean;
};

/** Optional: hold back on the first step while there is something to lose. */
export type StepGuard = {
  /** True while leaving the composer would throw work away. */
  active: boolean;
  /** A back press on the first step was caught; ask before leaving. */
  onBlocked: () => void;
};

/**
 * A composer step is a history entry, so back goes back a step.
 *
 * The five steps lived in a `useState` index and nowhere else, which meant the
 * browser only ever knew about one screen: the phone's back gesture, the
 * WebView's edge swipe and a desktop back button all popped the *composer*, and
 * took the photo, the restaurant and the rating with it. Half way through
 * answering five questions, "back" means the previous question — nobody has
 * ever meant "throw all of this away" by it.
 *
 * So every forward step pushes an entry at the same URL carrying its own index,
 * and `popstate` reads that index back out. The entry the composer opened on is
 * the only one with no index of its own, and that is exactly the entry where
 * back *should* leave: there is no step behind the first one.
 *
 * Backwards is never a bare `setIndex`. It asks the history to go back and lets
 * the pop apply the step, because moving the index without moving the history
 * leaves entries stacked behind the flow — and the next real back press then
 * lands on a step already left, which reads as a dead button.
 *
 * `__pmDepth` climbs with it so `PhoneSwipeBack` counts steps as the screens
 * they now are; without that, a composer opened as the app's first screen holds
 * its edge swipe back on every step of the flow.
 *
 * The first step has nothing behind it but the screen before the composer, so
 * a back press there used to leave — and with a photo already taken it threw
 * the photo away without the "Discard this post?" question the close button
 * asks. With `guard.active`, step 0 gets a second entry (`__pmGuard`) stacked
 * on the one it opened on. Back then lands on the opening entry, still inside
 * the composer, and `guard.onBlocked` asks. `rearm()` puts the guard back when
 * the answer is "keep editing" — called from that button's click, so the entry
 * is pushed under a user gesture and Chrome does not skip it on the next back.
 *
 * @param index the step showing now
 * @param apply moves the flow to a step — called for a pop as well as a push
 * @param guard optional hold on the first step while there is work to lose
 * @returns `go`, the only way the flow should change step, and `rearm`
 */
export function useStepHistory(
  index: number,
  apply: (next: number) => void,
  guard?: StepGuard,
) {
  /* Read through a ref so the pop handler, which is registered once, still
     calls the current render's closure and sees the current index. Assigned in
     an effect rather than in the body: a ref written during a render is a
     render with a side effect, which React is entitled to throw away and run
     again. */
  const applyRef = useRef(apply);
  const indexRef = useRef(index);
  const guardRef = useRef(guard);
  useEffect(() => {
    applyRef.current = apply;
    indexRef.current = index;
    guardRef.current = guard;
  });
  /** Entries of our own behind this one — never trust `history.length` for it. */
  const pushed = useRef(0);

  useEffect(() => {
    const state = window.history.state as StepState | null;
    if (typeof state?.__pmStep !== "number") {
      // Merged, never replaced: the App Router keeps its own cache key in here.
      window.history.replaceState({ ...state, __pmStep: 0 }, "");
    }

    function onPop(e: PopStateEvent) {
      const popped = e.state as StepState | null;
      /* No step on the entry means it belongs to whatever was open before the
         composer. That back leaves the flow, which is what it should do, and
         the router owns it from here. */
      if (typeof popped?.__pmStep !== "number") return;
      /* Off the guard and onto the entry step 0 opened on: a back press on the
         first step, so ask rather than move. Only from step 0 itself — popping
         back from step 1 lands on step 0 too, and that is a plain step. */
      if (
        popped.__pmStep === 0 &&
        !popped.__pmGuard &&
        indexRef.current === 0 &&
        guardRef.current?.active
      ) {
        guardRef.current.onBlocked();
        return;
      }
      pushed.current = Math.max(0, popped.__pmStep);
      applyRef.current(popped.__pmStep);
    }

    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /** Stacks the guard entry on step 0, unless it is already the entry showing. */
  function rearm() {
    const state = window.history.state as StepState | null;
    if (state?.__pmGuard || state?.__pmStep !== 0) return;
    const depth = typeof state.__pmDepth === "number" ? state.__pmDepth : 0;
    window.history.pushState({ ...state, __pmDepth: depth + 1, __pmGuard: true }, "");
  }

  /* Armed as soon as there is work on the first step — in practice the shutter
     tap, which is the user gesture the push needs to count. */
  const armed = Boolean(guard?.active) && index === 0;
  useEffect(() => {
    if (armed) {
      rearm();
      return;
    }
    /* Work gone (a retake) while the guard is the entry showing: step off it,
       or the next back press only lands on the entry beneath and looks dead. */
    const state = window.history.state as StepState | null;
    if (state?.__pmGuard && indexRef.current === 0) window.history.back();
  }, [armed]);

  function go(next: number) {
    if (next === index) return;

    if (next < index) {
      /* Only as far back as entries we actually pushed. If the two ever
         disagree, move the step by hand rather than run a `go` that would walk
         off the front of the flow and out of the app. */
      if (pushed.current >= index - next) {
        window.history.go(next - index);
        return;
      }
      applyRef.current(next);
      return;
    }

    /* `__pmGuard` is dropped: a step pushed from the guard entry is a step,
       and carrying the flag would make the pop handler read it as the guard. */
    const { __pmGuard: _guard, ...state } = (window.history.state as StepState | null) ?? {};
    void _guard;
    const depth = typeof state.__pmDepth === "number" ? state.__pmDepth : 0;
    window.history.pushState({ ...state, __pmDepth: depth + 1, __pmStep: next }, "");
    pushed.current += 1;
    applyRef.current(next);
  }

  return { go, rearm };
}
