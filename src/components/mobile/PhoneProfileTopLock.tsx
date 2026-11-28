"use client";

import { useEffect } from "react";

/**
 * Holds a public profile still at the top (Calvin, 2026-11-28): the card is
 * fixed at the top of the screen and the page cannot be pulled down.
 *
 * Without this, dragging down at the top of the page rubber-bands the whole
 * screen down with the finger, card and all, the way any iOS scroll view
 * does. Two things stop it, because neither is enough alone in a WebView:
 * `overscroll-behavior-y: none` on the scrollers while this is mounted, and a
 * `touchmove` listener that refuses a downward drag which starts at the top.
 * Scrolling down through the plates, and back up to the top, is untouched.
 *
 * This replaced a swipe-down-to-leave gesture that shipped for a few minutes
 * on a misreading of the same request. Nothing here navigates. Leaving the
 * profile is the left-edge swipe (`PhoneSwipeBack`) or the tab bar.
 */

/** Travel before the direction of a gesture can be read, in px. */
const DECIDE_AT = 4;

export function PhoneProfileTopLock() {
  useEffect(() => {
    const content = document.querySelector<HTMLElement>(".pm-phone-content");
    const root = document.documentElement;
    const prevRoot = root.style.overscrollBehaviorY;
    const prevContent = content?.style.overscrollBehaviorY ?? "";
    root.style.overscrollBehaviorY = "none";
    if (content) content.style.overscrollBehaviorY = "none";

    const atTop = () => window.scrollY <= 0 && (content?.scrollTop ?? 0) <= 0;

    let start: { id: number; x: number; y: number; decided: boolean; blocked: boolean } | null = null;

    function onStart(e: TouchEvent) {
      if (e.touches.length !== 1) {
        start = null;
        return;
      }
      // An open sheet scrolls and dismisses by its own rules.
      if (document.querySelector('[role="dialog"]')) {
        start = null;
        return;
      }
      const t = e.touches[0];
      start = { id: t.identifier, x: t.clientX, y: t.clientY, decided: false, blocked: false };
    }

    function onMove(e: TouchEvent) {
      const s = start;
      if (!s) return;
      const t = e.touches[0];
      if (e.touches.length !== 1 || !t || t.identifier !== s.id) {
        start = null;
        return;
      }
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (!s.decided) {
        if (Math.abs(dx) < DECIDE_AT && Math.abs(dy) < DECIDE_AT) return;
        s.decided = true;
        s.blocked = dy > 0 && dy >= Math.abs(dx) && atTop();
      }
      if (s.blocked && e.cancelable) e.preventDefault();
    }

    function onEnd() {
      start = null;
    }

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
      root.style.overscrollBehaviorY = prevRoot;
      if (content) content.style.overscrollBehaviorY = prevContent;
    };
  }, []);

  return null;
}
