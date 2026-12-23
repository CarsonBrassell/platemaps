"use client";

/**
 * Plately's picks on the map, the way a maps app shows places: a small round pin with the restaurant's name beside
 * it (Calvin, 2026-12-23, in place of the blackout-and-spotlight finale). Only ever the handful of picks, never the
 * whole city: every other restaurant stays an ember in the map's own layer.
 *
 * A name takes the first free side of its pin (right, left, below, above). If every side is taken it is hidden until
 * the map is zoomed in, except the selected one, which is placed first and always shown.
 *
 * They live inside the map's own canvas container, the way MapLibre's markers do, so a pinch, scroll or drag that
 * starts on a pin still moves the map.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as MapLibreMap } from "maplibre-gl";

export type NamedPin = { id: string; name: string; lng: number; lat: number };

type Box = { x: number; y: number; w: number; h: number };
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const R = 14; // pin radius
const GAP = 5;

export function PlatelyPins({ pins, selected, getMap, onOpen }: { pins: NamedPin[]; selected: string | null; getMap: () => MapLibreMap | null; onOpen: (id: string) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [host] = useState(() => getMap()?.getCanvasContainer() ?? null); // only rendered once there are results, so the map is up

  // Native, not onClick: the tap must stop here, or the map hears it too and opens the ember under the pin.
  useEffect(() => {
    const el = root.current; if (!el) return;
    let down: { x: number; y: number } | null = null;
    const press = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const tap = (e: MouseEvent) => {
      e.stopPropagation();
      const from = down; down = null;
      if (from && e.detail > 0 && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) return; // that was a drag
      const id = (e.target as Element).closest<HTMLElement>("[data-pin]")?.dataset.pin;
      if (id) onOpen(id);
    };
    el.addEventListener("pointerdown", press); el.addEventListener("click", tap);
    return () => { el.removeEventListener("pointerdown", press); el.removeEventListener("click", tap); };
  }, [onOpen]);

  useEffect(() => {
    const map = getMap(); const el = root.current;
    if (!map || !el) return;
    const items = [...el.querySelectorAll<HTMLElement>("[data-pin]")].map((node) => {
      const label = node.querySelector<HTMLElement>("[data-label]")!;
      return { node, label, pin: pins.find((p) => p.id === node.dataset.pin)!, w: label.offsetWidth, h: label.offsetHeight };
    });
    const place = () => {
      const W = el.clientWidth;
      const at = items.map((it) => ({ ...it, ...map.project([it.pin.lng, it.pin.lat]) }));
      const taken: Box[] = at.map((p) => ({ x: p.x - R, y: p.y - R, w: R * 2, h: R * 2 }));
      for (const p of [...at].sort((a, b) => Number(b.pin.id === selected) - Number(a.pin.id === selected))) {
        p.node.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
        const sides = [[R + GAP, -p.h / 2], [-R - GAP - p.w, -p.h / 2], [-p.w / 2, R + 2], [-p.w / 2, -R - 2 - p.h]];
        const own = taken[at.findIndex((q) => q.pin.id === p.pin.id)];
        const free = sides.find(([dx, dy]) => {
          const b = { x: p.x + dx, y: p.y + dy, w: p.w, h: p.h };
          return b.x >= 4 && b.x + b.w <= W - 4 && !taken.some((t) => t !== own && hits(b, t));
        });
        const [dx, dy] = free ?? sides[0];
        const show = !!free || p.pin.id === selected;
        p.label.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
        p.label.style.opacity = show ? "1" : "0";
        if (show) taken.push({ x: p.x + dx, y: p.y + dy, w: p.w, h: p.h });
      }
    };
    place();
    map.on("move", place); map.on("resize", place);
    return () => { map.off("move", place); map.off("resize", place); };
  }, [pins, selected, getMap]);

  if (!host) return null;
  return createPortal(
    <div ref={root} className="pointer-events-none absolute inset-0 overflow-hidden">
      {pins.map((p) => {
        const on = p.id === selected;
        return (
          <button key={p.id} data-pin={p.id} type="button" aria-label={`Open ${p.name}`}
            className={`group pointer-events-auto touch-none absolute left-0 top-0 h-0 w-0 focus-visible:outline-none ${on ? "z-10" : ""}`}>
            {/* The full 44px target, centred on the spot */}
            <span className="absolute -left-[22px] -top-[22px] flex h-11 w-11 items-center justify-center">
              <span className={`flex items-center justify-center rounded-full border-2 border-white bg-pm-orange text-white transition-transform duration-200 motion-reduce:transition-none group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-pm-orange ${on ? "scale-125" : ""}`} style={{ width: R * 2, height: R * 2 }}>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 3v7a2.5 2.5 0 0 0 2.5 2.5M12 3v7a2.5 2.5 0 0 1-2.5 2.5M9.5 3v18M17 21v-7M17 14c-2 0-2.5-2-2.5-5S15.500 3 17 3z" />
                </svg>
              </span>
            </span>
            <span data-label className="absolute left-0 top-0 max-w-[150px] truncate whitespace-nowrap py-0.5 font-display text-[14px] font-semibold leading-tight text-white"
              style={{ width: "max-content", textShadow: "0 0 3px #0b0d12, 0 0 3px #0b0d12, 0 1px 5px #0b0d12" }}>
              {p.name}
            </span>
          </button>
        );
      })}
    </div>,
    host,
  );
}
