"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Keeps the phone's black clock readable while the feed runs behind it: photos
 * go lighter under it, and a white card's words fade out. Nothing is drawn when
 * neither is there. The clock itself is never recoloured (Calvin, 2026-12-22).
 *
 * An observer on a one-pixel line at the clock's height, not a scroll handler:
 * it only runs when a photo or a card crosses that line.
 */
export function PhoneClockFade({ watch }: { /** Changes when the cards do. */ watch: unknown }) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const fadeRef = useRef<HTMLDivElement>(null);
  const [shell, setShell] = useState<HTMLElement | null>(null);
  const [over, setOver] = useState<"photo" | "card" | null>(null);

  useEffect(() => {
    setShell(anchorRef.current?.closest<HTMLElement>(".pm-phone-shell") ?? null);
  }, []);

  useEffect(() => {
    const scroller = anchorRef.current?.closest<HTMLElement>(".pm-phone-content");
    if (!scroller || !shell) return;
    const under = new Set<Element>();
    let line: IntersectionObserver | null = null;
    const start = () => {
      line?.disconnect();
      under.clear();
      const tall = fadeRef.current?.offsetHeight ?? 0;
      if (!tall) return setOver(null);
      const y = Math.round(tall * 0.3);
      line = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) under.add(e.target);
            else under.delete(e.target);
          }
          const hit = [...under];
          setOver(hit.some((el) => el.matches("[data-feed-hero]")) ? "photo" : hit.length ? "card" : null);
        },
        { root: scroller, rootMargin: `-${y}px 0px -${Math.max(0, scroller.clientHeight - y - 1)}px 0px` },
      );
      scroller.querySelectorAll("article, [data-feed-hero]").forEach((el) => line?.observe(el));
    };
    /* Runs once on observe, then again on a rotation. */
    const size = new ResizeObserver(start);
    size.observe(scroller);
    return () => {
      size.disconnect();
      line?.disconnect();
    };
  }, [shell, watch]);

  return (
    <>
      <div ref={anchorRef} aria-hidden="true" className="h-0" />
      {shell &&
        createPortal(
          <div ref={fadeRef} aria-hidden="true" className="pm-clock-fade" data-over={over ?? undefined} />,
          shell,
        )}
    </>
  );
}
