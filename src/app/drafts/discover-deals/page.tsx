"use client";

import { useState, type ReactNode } from "react";
import { Header } from "@/components/Header";
import { DRAFT_PHOTOS } from "../discover-split/photos";

/**
 * DRAFT: where the bold Deals button goes on Discover, and the page of codes it opens. Every deal and code
 * below is SAMPLE copy for the layout, not a real offer. Nothing imports this page; deleting
 * the folder removes it. Dev only.
 */

type Deal = { id: string; name: string; cuisine: string; off: string; short: string; code: string; terms: string; mi: number; x: number; y: number };

const DEALS: Deal[] = [
  { id: "8080", name: "Pizza On Pearl North Park", cuisine: "Pizza", off: "20% off", short: "20%", code: "PEARL20", terms: "Dine-in or pickup. Once per table. Ends Dec 31.", mi: 2.9, x: 62, y: 38 },
  { id: "2607", name: "The Taco Stand", cuisine: "Mexican", off: "Free chips and guac", short: "FREE", code: "TACOGUAC", terms: "With any two tacos. Show this at the counter.", mi: 2.5, x: 48, y: 30 },
  { id: "7703", name: "Relic Bakery & Kitchen", cuisine: "Bakery", off: "$3 off a pastry box", short: "$3", code: "RELIC3", terms: "Orders over $15. Weekdays before noon.", mi: 0.6, x: 30, y: 62 },
  { id: "154", name: "Enoteca Adriano", cuisine: "Italian", off: "Free dessert with 2 entrees", short: "FREE", code: "ADRIANO", terms: "Dinner only. One dessert per table.", mi: 4.1, x: 20, y: 24 },
  { id: "197", name: "La Puerta", cuisine: "Mexican", off: "15% off after 9pm", short: "15%", code: "LATE15", terms: "Late night menu. Dine-in only.", mi: 0.3, x: 70, y: 66 },
  { id: "251", name: "Kensington Cafe", cuisine: "Brunch", off: "Buy one coffee, get one", short: "BOGO", code: "BOGOCOFFEE", terms: "Any size. Before 11am.", mi: 3.3, x: 40, y: 78 },
];

const photo = (d: Deal) => DRAFT_PHOTOS[d.id];

function Img({ d, className = "" }: { d: Deal; className?: string }) {
  return (
    <div className={`relative overflow-hidden bg-pm-orange-tint ${className}`}>
      {photo(d) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo(d)} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      )}
    </div>
  );
}

function Search() {
  return (
    <div className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm text-zinc-500">
      <span aria-hidden>⌕</span> Search restaurants, dishes, deals
    </div>
  );
}

/** The page the button opens: live codes, each copyable. */
function CodesPage({ onBack }: { onBack: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="absolute inset-0 z-20 overflow-y-auto bg-[#F7F4EC] px-3 pb-6 pt-4">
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

const BigButton = ({ onClick, className = "", children }: { onClick: () => void; className?: string; children: ReactNode }) => (
  <button type="button" onClick={onClick} className={`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}>{children}</button>
);

function Frame({ n, title, why, render }: { n: number; title: string; why: string; render: (open: () => void) => { top?: ReactNode; mid?: ReactNode; map?: ReactNode; fixed?: ReactNode } }) {
  const [page, setPage] = useState(false);
  const open = () => setPage(true);
  const v = render(open);
  return (
    <section className="mx-auto w-full max-w-[380px]">
      <p className="mono-label text-[11px] text-pm-orange-text">Option {n}</p>
      <h2 className="font-display text-2xl font-semibold text-zinc-900">{title}</h2>
      <p className="mb-3 text-sm text-pm-grey-text">{why}</p>
      <div className="relative h-[680px] overflow-hidden rounded-[2rem] bg-[#F7F4EC] outline outline-8 outline-zinc-900">
        <div className="h-full overflow-y-auto px-3 pb-24 pt-4">
          <p className="font-display text-xl font-semibold text-zinc-900">Discover</p>
          <div className="mt-2"><Search /></div>
          {v.top}
          <div className="relative mt-3 h-52 overflow-hidden rounded-2xl bg-[#191c22]">
            <div className="absolute inset-0 opacity-25" style={{ backgroundImage: "linear-gradient(90deg,#3a3f48 1px,transparent 1px),linear-gradient(#3a3f48 1px,transparent 1px)", backgroundSize: "34px 34px" }} />
            {[[20, 30], [45, 55], [70, 25], [60, 70], [30, 75], [82, 52]].map(([x, y], i) => (
              <span key={i} className="absolute h-2 w-2 rounded-full bg-pm-orange" style={{ left: `${x}%`, top: `${y}%` }} />
            ))}
            {v.map}
          </div>
          {v.mid}
          <div className="mt-3 rounded-2xl bg-white p-4">
            <p className="mono-label text-[11px] text-pm-orange-text">1 of 4 · Meal</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {["Breakfast", "Lunch", "Dinner", "Late night"].map((m) => (
                <span key={m} className="rounded-xl bg-[#F7F4EC] px-3 py-3 font-display text-base font-semibold text-zinc-900">{m}</span>
              ))}
            </div>
          </div>
        </div>
        {v.fixed}
        {page && <CodesPage onBack={() => setPage(false)} />}
      </div>
    </section>
  );
}

export default function DiscoverDealsDraft() {
  return (
    <div className="mx-auto w-full max-w-5xl pb-20">
      <Header />
      <div className="px-4 pt-2 sm:px-6">
        <p className="mono-label text-pm-orange-text">Draft · sample deals only</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-zinc-900">Where the Deals button goes</h1>
        <p className="mt-1 max-w-xl text-sm text-pm-grey-text">
          Every option has the search bar at the top and one bold Deals button. Tap the button in any frame and it opens the page of live codes. Offers and codes are made up for the layout.
        </p>
        <div className="mt-8 flex flex-col gap-14">
          <Frame n={1} title="Skinny pulsing button under search" why="Slim, gently pulsing, right under search: PlateMaps discounts active now."
            render={(open) => ({ top: (
              <>
                <style>{`@keyframes dealpulse{0%,100%{transform:scale(1);box-shadow:0 0 0 0 rgba(212,98,31,.4)}50%{transform:scale(1.02);box-shadow:0 0 0 6px rgba(212,98,31,0)}}@keyframes dealdot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(1.5)}}.dealpulse{animation:dealpulse 2s ease-in-out infinite}.dealdot{animation:dealdot 2s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.dealpulse,.dealdot{animation:none}}`}</style>
                <BigButton onClick={open} className="dealpulse mt-2 flex h-11 w-full items-center justify-between rounded-full bg-pm-orange px-4 text-white">
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span aria-hidden className="dealdot h-2 w-2 rounded-full bg-[#39ff14]" />
                    <span className="text-sm font-semibold">PlateMaps discounts active now</span>
                  </span>
                  <span aria-hidden className="text-base leading-none">→</span>
                </BigButton>
              </>
            ) })} />
          <Frame n={2} title="Big banner above the map" why="A taller card with the best deal teased, so people see what they get before tapping."
            render={(open) => ({ top: (
              <BigButton onClick={open} className="relative mt-2 block h-28 w-full overflow-hidden rounded-2xl bg-pm-orange text-left text-white">
                <Img d={DEALS[0]} className="absolute inset-y-0 right-0 w-32 opacity-90" />
                <span className="absolute inset-y-0 left-4 flex flex-col justify-center">
                  <span className="mono-label text-[11px] text-white/85">{DEALS.length} live codes</span>
                  <span className="font-display text-2xl font-semibold leading-tight">Deals near you</span>
                  <span className="text-xs text-white/90">Up to 20% off · tap to see</span>
                </span>
              </BigButton>
            ) })} />
          <Frame n={3} title="Floating pill on the map" why="Lives on the map itself, like a map control. Always in reach while they explore."
            render={(open) => ({ map: (
              <BigButton onClick={open} className="mono-label absolute bottom-3 left-3 flex min-h-12 items-center gap-2 rounded-full bg-pm-orange px-5 text-xs text-white">
                <span className="rounded-full bg-white px-2 py-0.5 text-pm-orange-text">{DEALS.length}</span> Deals
              </BigButton>
            ) })} />
          <Frame n={4} title="Sticky bottom bar" why="Stays on screen the whole time they scroll the funnel, so the deals are always one tap away."
            render={(open) => ({ fixed: (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#F7F4EC] to-transparent px-3 pb-4 pt-8">
                <BigButton onClick={open} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-zinc-900 text-white">
                  <span className="mono-label text-xs">See live deals</span>
                  <span className="rounded-full bg-pm-orange px-2 py-0.5 font-mono text-xs">{DEALS.length}</span>
                </BigButton>
              </div>
            ) })} />
          <Frame n={5} title="Next to the search bar" why="A square orange Deals tile right beside search, like a primary action in the header."
            render={(open) => ({ top: (
              <div className="mt-2 flex gap-2">
                <BigButton onClick={open} className="flex min-h-14 flex-1 flex-col items-center justify-center rounded-2xl bg-pm-orange text-white">
                  <span className="font-display text-lg font-semibold">Deals</span>
                  <span className="mono-label text-[10px]">{DEALS.length} live</span>
                </BigButton>
                <BigButton onClick={() => {}} className="flex min-h-14 flex-1 flex-col items-center justify-center rounded-2xl bg-white text-zinc-900">
                  <span className="font-display text-lg font-semibold">Friends</span>
                  <span className="mono-label text-[10px] text-zinc-500">Where they ate</span>
                </BigButton>
              </div>
            ) })} />
        </div>
      </div>
    </div>
  );
}
