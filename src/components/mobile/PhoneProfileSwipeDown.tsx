"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Swipe down to leave a public profile (Calvin, 2026-11-28).
 *
 * The profile has no back arrow any more: the card sits at the top of the
 * screen and the screen is put away by pulling it down, the way a sheet is.
 * `PhoneSwipeBack`'s left-edge swipe still works alongside this; they claim
 * different directions and this one stands down for a touch that starts in
 * that edge.
 *
 * It only starts when the screen is scrolled to the top, so scrolling back up
 * through someone's plates never throws you out of their profile. The drag
 * moves `.pm-phone-content`, the same element `PhoneSwipeBack` moves, and for
 * the same reason leaves the transform in place until the next screen
 * arrives: that component clears it when the path changes, and releasing any
 * earlier snaps the page you are leaving back into view first.
 *
 * Where it goes: back, when there is a screen behind this one (`__pmDepth`,
 * written by `PhoneSwipeBack`); otherwise to `fallbackHref`, which is what the
 * old back arrow pointed at. A profile opened from a shared link has nothing
 * behind it, and `history.back()` there would leave the app.
 */

/** Travel before the direction of a gesture can be read, in px. See `PhoneSwipeBack`. */
const DECIDE_AT = 4;
/** `PhoneSwipeBack`'s edge. A touch that starts in it is that gesture's. */
const EDGE = 28;
/** Share of the screen height it has to cross to count. */
const LEAVE_FRACTION = 0.22;
/** px/ms that leaves whatever the distance. */
const LEAVE_VELOCITY = 0.5;
const VELOCITY_WINDOW = 60;
const EXIT_MS = 190;
const EXIT_BAILOUT_MS = 700;

export function PhoneProfileSwipeDown({ fallbackHref }: { fallbackHref: string }) {
  const router = useRouter();

  useEffect(() => {
    const content = document.querySelector<HTMLElement>(".pm-phone-content");
    if (!content) return;

    let gesture: {
      id: number;
      x: number;
      y: number;
      markAt: number;
      markY: number;
      velocity: number;
      settled: boolean;
      owned: boolean;
    } | null = null;
    let leaving = false;
    let bailout: ReturnType<typeof setTimeout> | null = null;

    const atTop = () => window.scrollY <= 0 && content.scrollTop <= 0;

    function release() {
      const dragging = gesture?.owned;
      gesture = null;
      if (!dragging || !content) return;
      content.style.transition = `transform ${EXIT_MS}ms cubic-bezier(0.2,0,0,1)`;
      content.style.transform = "translateY(0px)";
      const clear = () => {
        content.removeEventListener("transitionend", clear);
        if (leaving) return;
        content.style.transition = "";
        content.style.transform = "";
      };
      content.addEventListener("transitionend", clear);
    }

    function onStart(e: TouchEvent) {
      if (leaving) return;
      if (e.touches.length !== 1) {
        release();
        return;
      }
      const t = e.touches[0];
      if (t.clientX <= EDGE) return;
      if (!atTop()) return;
      if (document.querySelector('[role="dialog"]')) return;
      if ((e.target as HTMLElement).closest?.("[data-no-swipe-back]")) return;
      gesture = {
        id: t.identifier,
        x: t.clientX,
        y: t.clientY,
        markAt: e.timeStamp,
        markY: t.clientY,
        velocity: 0,
        settled: false,
        owned: false,
      };
    }

    function onMove(e: TouchEvent) {
      const g = gesture;
      if (!g) return;
      const t = e.touches[0];
      if (e.touches.length !== 1 || !t || t.identifier !== g.id) {
        release();
        return;
      }
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (!g.settled) {
        if (Math.abs(dx) < DECIDE_AT && Math.abs(dy) < DECIDE_AT) return;
        g.settled = true;
        // Not cancelable once the page is scrolling; a drag we cannot stop the
        // scroll under is one we should not start.
        g.owned = dy > 0 && dy >= Math.abs(dx) && e.cancelable && atTop();
      }
      if (!g.owned) return;
      e.preventDefault();
      if (e.timeStamp - g.markAt > VELOCITY_WINDOW) {
        g.velocity = (t.clientY - g.markY) / (e.timeStamp - g.markAt);
        g.markAt = e.timeStamp;
        g.markY = t.clientY;
      }
      content!.style.transition = "none";
      content!.style.transform = `translateY(${Math.max(0, dy)}px)`;
    }

    function onEnd(e: TouchEvent) {
      const g = gesture;
      if (!g) return;
      if (!g.owned) {
        gesture = null;
        return;
      }
      const t = e.changedTouches[0];
      const dy = t ? t.clientY - g.y : 0;
      const far = dy > window.innerHeight * LEAVE_FRACTION;
      const fast = g.velocity > LEAVE_VELOCITY && dy > 24;
      if (!far && !fast) {
        release();
        return;
      }

      gesture = null;
      leaving = true;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      content!.style.transition = reduce ? "none" : `transform ${EXIT_MS}ms cubic-bezier(0.3,0,1,1)`;
      content!.style.transform = "translateY(100%)";
      window.setTimeout(
        () => {
          const state = window.history.state as { __pmDepth?: number } | null;
          if (typeof state?.__pmDepth === "number" && state.__pmDepth > 1) router.back();
          else router.replace(fallbackHref);
        },
        reduce ? 0 : EXIT_MS,
      );
      // If nothing arrives, do not leave the screen parked off the bottom.
      bailout = setTimeout(() => {
        leaving = false;
        content!.style.transition = "";
        content!.style.transform = "";
      }, EXIT_MS + EXIT_BAILOUT_MS);
    }

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", release);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", release);
      if (bailout) clearTimeout(bailout);
    };
  }, [router, fallbackHref]);

  return null;
}
