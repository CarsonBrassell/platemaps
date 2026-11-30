"use client";

import { useEffect, useState } from "react";
import { FlavorConstellation } from "@/components/mobile/FlavorConstellation";
import type { EaterType } from "@/lib/eaterType";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";

/**
 * Your own flavor wheel on the Profile tab, for every account (Calvin,
 * 2026-11-29): the flavor personality's name, the three strongest flavors,
 * "Why" for the reading, and the wheel itself, in one white card.
 *
 * The data is the caller's own, from /api/account/flavor-wheel, which takes no
 * user id. Renders nothing until that answers with a wheel, so an account
 * with too few plates sees no empty card: the food personality card under the
 * plates already says to post a few more.
 *
 * The five trial accounts do not reach this component; their Profile tab is
 * `PhoneFlavorProfile`, which draws the wheel inside the rank card.
 */
export function PhoneOwnFlavorWheel({ className = "" }: { className?: string }) {
  const [wheel, setWheel] = useState<FlavorWheel | null>(null);
  const [eater, setEater] = useState<EaterType | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/flavor-wheel")
      .then((res) => res.json())
      .then((d: { wheel: FlavorWheel | null; eaterType?: EaterType | null }) => {
        if (cancelled) return;
        setWheel(d.wheel);
        setEater(d.eaterType ?? null);
      })
      .catch(() => {
        /* No wheel is a valid state; the card simply does not draw. */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!wheel || wheel.wheel.length === 0) return null;
  const top = wheel.wheel
    .filter(([, score]) => score > 0)
    .slice(0, 3)
    .map(([n]) => n);

  return (
    <section aria-label="Your flavor wheel" className={`rounded-[28px] bg-white px-5 pb-5 pt-3 ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        disabled={!eater}
        className="-mx-2 flex min-h-11 w-[calc(100%+16px)] items-center gap-3 rounded-2xl px-2 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
      >
        <span className="min-w-0 flex-1">
          <span className="font-display block truncate text-[20px] font-semibold leading-tight text-zinc-900">
            {eater?.name ?? "Your flavor wheel"}
          </span>
          {top.length > 0 && <span className="mono-label mt-1 block truncate text-zinc-500">{top.join(" · ")}</span>}
        </span>
        {eater && (
          <span className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-pm-orange-text">
            {open ? "Less" : "Why"}
            <svg
              aria-hidden="true"
              viewBox="0 0 12 12"
              className={`h-3 w-3 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
            >
              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        )}
      </button>
      {open && eater && <p className="mt-2 text-[13.5px] leading-snug text-zinc-600">{eater.read}</p>}
      <FlavorConstellation data={wheel} />
    </section>
  );
}
