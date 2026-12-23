"use client";

import type { ReactNode } from "react";
import { useSlidingPill } from "@/lib/useSlidingPill";

/**
 * The small floating switch of the phone app: one glass capsule hugging its
 * words, a white lens on the current one (DESIGN.md, "Glass bars"). The same
 * clothes as New / Trending on Feed, for every other screen that switches
 * between a few views. It never touches the top edge of the screen: the bar
 * joined to that edge is Feed's alone (Calvin, 2026-12-21).
 *
 * The caller places it. 40px tall; each option answers taps over 44px.
 */
export function GlassSwitch<T extends string>({
  label,
  options,
  active,
  onChange,
  className = "",
}: {
  /** What the switch chooses, for screen readers. */
  label: string;
  options: readonly { value: T; label: ReactNode; controls?: string; id?: string }[];
  active: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const { trackRef, pillRef, item } = useSlidingPill(active);
  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={label}
      className={`pm-glass pm-glass-thick relative inline-flex max-w-full rounded-full p-1 ${className}`}
    >
      <span
        ref={pillRef}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 top-1 rounded-full bg-white opacity-0"
        style={{ transformOrigin: "left center" }}
      />
      {options.map((o) => {
        const on = o.value === active;
        return (
          <button
            key={o.value}
            ref={item(o.value)}
            id={o.id}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={o.controls}
            onClick={() => onChange(o.value)}
            className={`relative z-10 flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 font-mono text-xs font-medium transition-colors after:absolute after:-inset-y-1.5 after:inset-x-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
              on ? "text-[#17140f]" : "text-[#2b261d]"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
