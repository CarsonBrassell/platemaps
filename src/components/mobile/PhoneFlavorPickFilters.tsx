"use client";

import { useEffect, useId, useState } from "react";
import { useSlidingPill } from "@/lib/useSlidingPill";

/**
 * Filters on Discover's "Based on your flavor profile" picks (Calvin 2026-12-14): distance, dish price, and quick bite
 * or sit-down. A Filters pill opens this sheet; applying sends the choice to POST /api/account/flavor-picks, which
 * runs the same formula narrowed first, so the cards stay ranked by taste. The sheet floats as glass (phone.css,
 * "Glass sheets"), so its tracks are a tint on that glass and not the tan fill, with the same sliding white lens. For me accounts only while it is tried out.
 */
export type PickFilters = { miles: number | null; price: "lo" | "mid" | "hi" | null; kind: "quick" | "sit" | null };
export const NO_PICK_FILTERS: PickFilters = { miles: null, price: null, kind: null };

const MILES: { v: number | null; label: string }[] = [
  { v: null, label: "Any" },
  { v: 1, label: "1 mi" },
  { v: 3, label: "3 mi" },
  { v: 10, label: "10 mi" },
];
const PRICES: { v: PickFilters["price"]; label: string }[] = [
  { v: null, label: "Any" },
  { v: "lo", label: "Under $15" },
  { v: "mid", label: "$15–30" },
  { v: "hi", label: "$30+" },
];
const KINDS: { v: PickFilters["kind"]; label: string }[] = [
  { v: null, label: "Any" },
  { v: "quick", label: "Quick bite" },
  { v: "sit", label: "Sit-down" },
];

export function activePickFilters(f: PickFilters): { key: keyof PickFilters; label: string }[] {
  const out: { key: keyof PickFilters; label: string }[] = [];
  if (f.miles != null) out.push({ key: "miles", label: `${f.miles} mi` });
  if (f.price) out.push({ key: "price", label: PRICES.find((p) => p.v === f.price)?.label ?? "" });
  if (f.kind) out.push({ key: "kind", label: KINDS.find((k) => k.v === f.kind)?.label ?? "" });
  return out;
}

function Track<T>({ label, options, value, onPick }: { label: string; options: { v: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  const { trackRef, pillRef, item } = useSlidingPill(options.find((o) => o.v === value)?.label ?? "");
  return (
    <div className="mt-4">
      <p className="mono-label mb-1.5 text-[11px] text-[#4f4839]">{label}</p>
      <div ref={trackRef} role="radiogroup" aria-label={label} className="relative flex gap-0.5 rounded-full bg-[rgb(90_70_40/0.13)] p-1">
        <span
          ref={pillRef}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1 top-1 rounded-full bg-white opacity-0"
          style={{ transformOrigin: "left center" }}
        />
        {options.map((o) => {
          const on = o.v === value;
          return (
            <button
              key={o.label}
              ref={item(o.label)}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(o.v)}
              className={`relative z-10 min-h-11 flex-1 whitespace-nowrap rounded-full px-1 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange ${
                on ? "font-semibold text-zinc-900" : "text-[#2b261d]"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PickFiltersSheet({
  initial,
  onDraft,
  onApply,
  onClose,
}: {
  initial: PickFilters;
  /** Called on every change so the parent can start fetching before Show picks is tapped. */
  onDraft?: (f: PickFilters) => void;
  onApply: (f: PickFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraftState] = useState<PickFilters>(initial);
  const setDraft = (next: PickFilters) => {
    setDraftState(next);
    onDraft?.(next);
  };
  const headingId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="pm-scrim fixed inset-0 z-[60] flex items-end justify-center overflow-hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="pm-glass pm-glass-sheet animate-sheet-in flex flex-col px-5 pb-5"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[rgb(60_45_20/0.28)]" aria-hidden="true" />
        <h2 id={headingId} className="mt-3 font-display text-[22px] font-semibold leading-tight text-zinc-900">
          Filters
        </h2>
        <Track label="Distance" options={MILES} value={draft.miles} onPick={(miles) => setDraft({ ...draft, miles })} />
        <Track label="Price per dish" options={PRICES} value={draft.price} onPick={(price) => setDraft({ ...draft, price })} />
        <Track label="Kind of place" options={KINDS} value={draft.kind} onPick={(kind) => setDraft({ ...draft, kind })} />
        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={() => setDraft(NO_PICK_FILTERS)}
            className="min-h-11 flex-1 rounded-full bg-white px-4 text-sm font-medium text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => onApply(draft)}
            className="min-h-11 flex-1 rounded-full bg-pm-orange px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange focus-visible:ring-offset-2"
          >
            Show picks
          </button>
        </div>
      </div>
    </div>
  );
}
