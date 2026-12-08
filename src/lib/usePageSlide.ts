"use client";

import { useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { MOTION_EASE, prefersReducedMotion } from "@/lib/tabMotion";

/**
 * The directional screen slide from the owner-approved nav demo
 * (probe/nav-motion-demo.html, `runPane`): when the bottom-nav destination
 * changes, the incoming screen fades in from 24px on the side you are
 * travelling toward, over 200ms. Transform + opacity only, no exit animation,
 * `fill: backwards` so nothing lingers on the element once it lands — that
 * matters because a transform makes the element the containing block for
 * fixed children, and leaving one on would re-anchor every overlay.
 *
 * `order` lists the top-level destinations left to right; `match` says which
 * one a pathname belongs to. Moving into or out of a screen that is not one of
 * them (a restaurant page, a profile) plays nothing — those have swipe-back.
 */
export function usePageSlide<T extends HTMLElement>(
  order: readonly string[],
  match: (pathname: string, href: string) => boolean,
) {
  const ref = useRef<T | null>(null);
  const pathname = usePathname();
  const prev = useRef<number>(-1);

  useLayoutEffect(() => {
    const idx = order.findIndex((href) => match(pathname, href));
    const from = prev.current;
    prev.current = idx;
    const el = ref.current;
    if (!el || from < 0 || idx < 0 || from === idx || prefersReducedMotion()) return;
    const s = idx > from ? 24 : -24;
    const anim = el.animate(
      [
        { opacity: 0, transform: `translateX(${s}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 200, easing: MOTION_EASE, fill: "backwards" },
    );
    return () => anim.cancel();
    // `order` and `match` are module constants at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return ref;
}
