"use client";

import { useState } from "react";
import { DRAFT_PHOTOS } from "../discover-split/photos";

/** DRAFT, sample copy: every deal and code here is made up for the layout. Shared by /drafts/discover-deals and /drafts/discover-split. Dev only. */

export type Deal = { id: string; name: string; cuisine: string; off: string; short: string; code: string; terms: string; mi: number; x: number; y: number };

export const DEALS: Deal[] = [
  { id: "8080", name: "Pizza On Pearl North Park", cuisine: "Pizza", off: "20% off", short: "20%", code: "PEARL20", terms: "Dine-in or pickup. Once per table. Ends Dec 31.", mi: 2.9, x: 62, y: 38 },
  { id: "2607", name: "The Taco Stand", cuisine: "Mexican", off: "Free chips and guac", short: "FREE", code: "TACOGUAC", terms: "With any two tacos. Show this at the counter.", mi: 2.5, x: 48, y: 30 },
  { id: "7703", name: "Relic Bakery & Kitchen", cuisine: "Bakery", off: "$3 off a pastry box", short: "$3", code: "RELIC3", terms: "Orders over $15. Weekdays before noon.", mi: 0.6, x: 30, y: 62 },
  { id: "154", name: "Enoteca Adriano", cuisine: "Italian", off: "Free dessert with 2 entrees", short: "FREE", code: "ADRIANO", terms: "Dinner only. One dessert per table.", mi: 4.1, x: 20, y: 24 },
  { id: "197", name: "La Puerta", cuisine: "Mexican", off: "15% off after 9pm", short: "15%", code: "LATE15", terms: "Late night menu. Dine-in only.", mi: 0.3, x: 70, y: 66 },
  { id: "251", name: "Kensington Cafe", cuisine: "Brunch", off: "Buy one coffee, get one", short: "BOGO", code: "BOGOCOFFEE", terms: "Any size. Before 11am.", mi: 3.3, x: 40, y: 78 },
];

const photo = (d: Deal) => DRAFT_PHOTOS[d.id];

export function Img({ d, className = "" }: { d: Deal; className?: string }) {
  return (
    <div className={`relative overflow-hidden bg-pm-orange-tint ${className}`}>
      {photo(d) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo(d)} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      )}
    </div>
  );
}

export function Search() {
  return (
    <div className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm text-zinc-500">
      <span aria-hidden>⌕</span> Search restaurants, dishes, deals
    </div>
  );
}

/** The page the button opens: live codes, each copyable. */
export function CodesPage({ onBack, overlay = false }: { onBack: () => void; overlay?: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className={`${overlay ? "fixed" : "absolute"} inset-0 z-[60] overflow-y-auto bg-[#F7F4EC] px-3 pb-6 pt-4`}>
      <button type="button" onClick={onBack} className="mono-label min-h-11 text-xs text-pm-orange-text">← Discover</button>
      <h3 className="font-display text-2xl font-semibold text-zinc-900">Live deals</h3>
      <p className="mb-3 text-sm text-pm-grey-text">{DEALS.length} codes you can use right now. Sample copy.</p>
      <Search />
      <div className="mt-3 flex gap-2">
        {["All", "Near me", "Ends soon"].map((c, i) => (
          <span key={c} className={`mono-label rounded-full px-3 py-2 text-[11px] ${i === 0 ? "bg-pm-orange text-white" : "bg-white text-zinc-900"}`}>{c}</span>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {DEALS.map((d) => (
          <div key={d.id} className="overflow-hidden rounded-2xl bg-white">
            <div className="flex gap-3 p-2">
              <Img d={d} className="h-16 w-16 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-sm font-semibold text-zinc-900">{d.name}</p>
                <p className="font-display text-base font-semibold text-pm-orange-text">{d.off}</p>
                <p className="mono-label text-[10px] text-zinc-500">{d.cuisine} · {d.mi} mi</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 bg-pm-orange-tint px-3 py-2">
              <span className="font-mono text-base tracking-widest text-zinc-900">{copied === d.id ? d.code : "••••••••"}</span>
              <button
                type="button"
                onClick={() => { setCopied(d.id); navigator.clipboard?.writeText(d.code).catch(() => {}); }}
                className="mono-label min-h-11 rounded-full bg-pm-orange px-4 text-[11px] text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
              >
                {copied === d.id ? "Copied" : "Reveal code"}
              </button>
            </div>
            <p className="px-3 pb-2 pt-1 text-[11px] text-pm-grey-text">{d.terms}</p>
          </div>
        ))}
      </div>
    </div>
  );
}


/** The skinny pulsing entry button. Opens the page of live codes. */
export function DealsButton({ onClick }: { onClick: () => void }) {
  return (
    <>
      <style>{`@keyframes dealpulse{0%,100%{transform:scale(1);box-shadow:0 0 0 0 rgba(212,98,31,.4)}50%{transform:scale(1.02);box-shadow:0 0 0 6px rgba(212,98,31,0)}}@keyframes dealdot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(1.5)}}.dealpulse{animation:dealpulse 2s ease-in-out infinite}.dealdot{animation:dealdot 2s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.dealpulse,.dealdot{animation:none}}`}</style>
      <button type="button" onClick={onClick} className="dealpulse flex h-11 w-full items-center justify-between rounded-full bg-pm-orange px-4 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
        <span className="flex items-center gap-2 whitespace-nowrap">
          <span aria-hidden className="dealdot h-2 w-2 rounded-full bg-[#39ff14]" />
          <span className="text-sm font-semibold">PlateMaps discounts active now</span>
        </span>
        <span aria-hidden className="text-base leading-none">→</span>
      </button>
    </>
  );
}
