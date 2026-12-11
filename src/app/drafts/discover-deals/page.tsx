"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Header } from "@/components/Header";
import { DRAFT_PHOTOS } from "../discover-split/photos";

/**
 * DRAFT: five places restaurant discount codes could live on Discover. Every deal and code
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

/** The one thing every variant ends in: tap a deal, get its code. */
function Sheet({ d, onClose }: { d: Deal; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end bg-black/40" onClick={onClose}>
      <div className="rounded-t-3xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <p className="mono-label text-[11px] text-pm-orange-text">Sample deal</p>
        <h3 className="mt-1 font-display text-2xl font-semibold text-zinc-900">{d.off}</h3>
        <p className="text-sm text-zinc-500">{d.name} · {d.mi} mi</p>
        <div className="mt-4 flex items-center justify-between rounded-2xl bg-pm-orange-tint px-4 py-3">
          <span className="font-mono text-2xl tracking-widest text-zinc-900">{d.code}</span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(d.code).catch(() => {});
              setCopied(true);
            }}
            className="mono-label min-h-11 rounded-full bg-pm-orange px-4 text-xs text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="mt-3 text-xs text-pm-grey-text">{d.terms}</p>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onClose} className="mono-label min-h-12 w-24 rounded-full bg-[#F7F4EC] text-xs text-zinc-900">Close</button>
          <Link href={`/restaurant/${d.id}`} className="mono-label flex min-h-12 flex-1 items-center justify-center rounded-full bg-zinc-900 text-xs text-white">Open restaurant</Link>
        </div>
      </div>
    </div>
  );
}

function Frame({ n, title, why, children }: { n: number; title: string; why: string; children: (open: (d: Deal) => void) => ReactNode }) {
  const [deal, setDeal] = useState<Deal | null>(null);
  return (
    <section className="mx-auto w-full max-w-[380px]">
      <p className="mono-label text-[11px] text-pm-orange-text">Option {n}</p>
      <h2 className="font-display text-2xl font-semibold text-zinc-900">{title}</h2>
      <p className="mb-3 text-sm text-pm-grey-text">{why}</p>
      <div className="relative h-[680px] overflow-hidden rounded-[2rem] bg-[#F7F4EC] outline outline-8 outline-zinc-900">
        <div className="h-full overflow-y-auto overscroll-contain px-3 pb-6 pt-4">
          <p className="font-display text-xl font-semibold text-zinc-900">Discover</p>
          {children(setDeal)}
        </div>
        {deal && <Sheet d={deal} onClose={() => setDeal(null)} />}
      </div>
    </section>
  );
}

function MiniMap({ children, h = 190 }: { children?: ReactNode; h?: number }) {
  return (
    <div className="relative mt-3 w-full overflow-hidden rounded-2xl bg-[#191c22]" style={{ height: h }}>
      <div className="absolute inset-0 opacity-25" style={{ backgroundImage: "linear-gradient(90deg,#3a3f48 1px,transparent 1px),linear-gradient(#3a3f48 1px,transparent 1px)", backgroundSize: "34px 34px" }} />
      {children}
    </div>
  );
}

const Row = ({ d, right, onClick }: { d: Deal; right: ReactNode; onClick?: () => void }) => (
  <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-white p-2 text-left focus-visible:outline-2 focus-visible:outline-pm-orange">
    <Img d={d} className="h-11 w-11 shrink-0 rounded-xl" />
    <span className="min-w-0 flex-1">
      <span className="block truncate font-display text-sm font-semibold text-zinc-900">{d.name}</span>
      <span className="mono-label text-[10px] text-zinc-500">{d.cuisine} · {d.mi} mi</span>
    </span>
    {right}
  </button>
);

const Tag = ({ children }: { children: ReactNode }) => (
  <span className="mono-label shrink-0 rounded-full bg-pm-orange px-2.5 py-1 text-[11px] text-white">{children}</span>
);

export default function DiscoverDealsDraft() {
  const [tab, setTab] = useState<"discover" | "deals">("deals");
  return (
    <div className="mx-auto w-full max-w-5xl pb-20">
      <Header />
      <div className="px-4 pt-2 sm:px-6">
        <p className="mono-label text-pm-orange-text">Draft surface · sample deals only</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-zinc-900">Where discount codes could live on Discover</h1>
        <p className="mt-1 max-w-xl text-sm text-pm-grey-text">
          Five placements, all tappable. Tap any deal to see the code sheet. Every offer and code here is made up for the layout.
        </p>

        <div className="mt-8 flex flex-col gap-14">
          {/* 1 */}
          <Frame n={1} title="Deals strip at the very top" why="First thing they see. Swipe ticket cards before they ever answer a question.">
            {(open) => (
              <>
                <div className="mt-3 flex items-baseline justify-between">
                  <p className="font-display text-lg font-semibold text-zinc-900">Deals near you</p>
                  <span className="mono-label text-[10px] text-pm-orange-text">{DEALS.length} live</span>
                </div>
                <div className="-mx-3 mt-2 flex gap-2 overflow-x-auto px-3 pb-1">
                  {DEALS.map((d) => (
                    <button key={d.id} type="button" onClick={() => open(d)} className="relative w-40 shrink-0 overflow-hidden rounded-2xl bg-white text-left focus-visible:outline-2 focus-visible:outline-pm-orange">
                      <Img d={d} className="h-24 w-full" />
                      <span className="absolute left-2 top-2"><Tag>{d.short}</Tag></span>
                      <span className="block p-2.5">
                        <span className="block truncate font-display text-sm font-semibold text-zinc-900">{d.name}</span>
                        <span className="block truncate text-xs text-zinc-500">{d.off}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <MiniMap />
                <div className="mt-3 rounded-2xl bg-white p-3 text-xs text-zinc-500">The meal, cuisine and price questions continue here...</div>
              </>
            )}
          </Frame>

          {/* 2 */}
          <Frame n={2} title="Deals on the map itself" why="Deal places wear an orange tag. Tap one and its offer slides up under the map.">
            {(open) => {
              return <MapDeals open={open} />;
            }}
          </Frame>

          {/* 3 */}
          <Frame n={3} title="Deal tag on every row + a Deals filter" why="Deals sit inside the normal browse, and one chip hides everything without one.">
            {(open) => (
              <>
                <div className="mt-3 flex gap-2">
                  {["All", "Deals 6", "Open now"].map((c, i) => (
                    <span key={c} className={`mono-label rounded-full px-3 py-2 text-[11px] ${i === 1 ? "bg-pm-orange text-white" : "bg-white text-zinc-900"}`}>{c}</span>
                  ))}
                </div>
                <div className="mt-3 flex flex-col gap-2">
                  {DEALS.map((d) => (
                    <Row key={d.id} d={d} onClick={() => open(d)} right={<Tag>{d.short} off</Tag>} />
                  ))}
                  <div className="rounded-2xl bg-white/60 p-3 text-center text-xs text-zinc-500">More places without deals appear below, unmarked.</div>
                </div>
              </>
            )}
          </Frame>

          {/* 4 */}
          <Frame n={4} title="At the end of the funnel" why="After the questions, deal places float to the top of your picks with a Get code button.">
            {(open) => (
              <>
                <MiniMap h={140} />
                <div className="mt-3 flex items-baseline justify-between">
                  <p className="mono-label text-[11px] text-pm-orange-text">Left on the map</p>
                  <p className="font-mono text-xs text-zinc-900">12 places left</p>
                </div>
                <p className="mt-1 rounded-xl bg-pm-orange-tint px-3 py-2 text-xs text-zinc-900">3 of your picks have a deal today.</p>
                <div className="mt-2 flex flex-col gap-2">
                  {DEALS.slice(0, 3).map((d) => (
                    <div key={d.id} className="flex items-center gap-3 rounded-2xl bg-white p-2">
                      <Img d={d} className="h-11 w-11 shrink-0 rounded-xl" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-sm font-semibold text-zinc-900">{d.name}</span>
                        <span className="mono-label text-[10px] text-pm-orange-text">{d.off}</span>
                      </span>
                      <button type="button" onClick={() => open(d)} className="mono-label min-h-11 shrink-0 rounded-full bg-pm-orange px-3 text-[11px] text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Get code</button>
                    </div>
                  ))}
                  {DEALS.slice(3).map((d) => (
                    <Row key={d.id} d={d} onClick={() => open(d)} right={<span className="mono-label text-[10px] text-zinc-500">{d.mi} mi</span>} />
                  ))}
                </div>
              </>
            )}
          </Frame>

          {/* 5 */}
          <Frame n={5} title="A Deals tab with a hero deal" why="Its own home next to Discover. One big featured deal, then the rest zig-zagged.">
            {(open) => (
              <>
                <div className="mt-2 flex gap-5 text-sm">
                  {(["discover", "deals"] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setTab(t)} className={`min-h-11 border-b-2 font-medium capitalize ${tab === t ? "border-pm-orange text-pm-orange-text" : "border-transparent text-zinc-500"}`}>{t}</button>
                  ))}
                </div>
                {tab === "discover" ? (
                  <div className="mt-3 rounded-2xl bg-white p-4 text-sm text-zinc-500">The Discover funnel lives here. Tap Deals.</div>
                ) : (
                  <>
                    <button type="button" onClick={() => open(DEALS[0])} className="relative mt-3 block h-52 w-full overflow-hidden rounded-2xl bg-pm-orange-tint text-left focus-visible:outline-2 focus-visible:outline-pm-orange">
                      <Img d={DEALS[0]} className="absolute inset-0 h-full w-full" />
                      <span className="absolute left-3 top-3"><Tag>Deal of the day</Tag></span>
                      <span className="absolute inset-x-2 bottom-2 rounded-xl bg-white p-3">
                        <span className="block font-display text-lg font-semibold text-zinc-900">{DEALS[0].off}</span>
                        <span className="text-xs text-zinc-500">{DEALS[0].name} · {DEALS[0].mi} mi</span>
                      </span>
                    </button>
                    <div className="mt-3 flex flex-col gap-2">
                      {[DEALS.slice(1, 3), DEALS.slice(3, 5)].map((pair, i) => (
                        <div key={i} className="grid grid-cols-12 gap-2">
                          {pair.map((d, j) => (
                            <button key={d.id} type="button" onClick={() => open(d)} className={`relative h-36 overflow-hidden rounded-2xl bg-pm-orange-tint text-left focus-visible:outline-2 focus-visible:outline-pm-orange ${(j === 0) === (i % 2 === 0) ? "col-span-7" : "col-span-5"}`}>
                              <Img d={d} className="absolute inset-0 h-full w-full" />
                              <span className="absolute left-2 top-2"><Tag>{d.short}</Tag></span>
                              <span className="absolute inset-x-1.5 bottom-1.5 rounded-lg bg-white px-2 py-1.5">
                                <span className="block truncate font-display text-xs font-semibold text-zinc-900">{d.name}</span>
                                <span className="block truncate text-[10px] text-zinc-500">{d.off}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </Frame>
        </div>
      </div>
    </div>
  );
}

function MapDeals({ open }: { open: (d: Deal) => void }) {
  const [sel, setSel] = useState<Deal>(DEALS[0]);
  return (
    <>
      <MiniMap h={300}>
        {DEALS.map((d) => (
          <button key={d.id} type="button" onClick={() => setSel(d)} className="absolute -translate-x-1/2 -translate-y-1/2 focus-visible:outline-2 focus-visible:outline-pm-orange" style={{ left: `${d.x}%`, top: `${d.y}%` }} aria-label={d.name}>
            <span className={`mono-label block rounded-full px-2.5 py-1 text-[11px] ${sel.id === d.id ? "bg-[#39ff14] text-zinc-900" : "bg-pm-orange text-white"}`}>{d.short}</span>
          </button>
        ))}
        {[[10, 50], [35, 45], [55, 55], [80, 25], [15, 80], [88, 70], [52, 12], [75, 85]].map(([x, y], i) => (
          <span key={i} className="absolute h-1.5 w-1.5 rounded-full bg-[#f3e0d3]/40" style={{ left: `${x}%`, top: `${y}%` }} />
        ))}
      </MiniMap>
      <button type="button" onClick={() => open(sel)} className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-white p-2 text-left focus-visible:outline-2 focus-visible:outline-pm-orange">
        <Img d={sel} className="h-14 w-14 shrink-0 rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-base font-semibold text-zinc-900">{sel.name}</span>
          <span className="mono-label text-[11px] text-pm-orange-text">{sel.off}</span>
        </span>
        <span className="mono-label shrink-0 rounded-full bg-pm-orange px-3 py-2 text-[11px] text-white">Get code</span>
      </button>
      <p className="mt-2 text-center text-xs text-zinc-500">Orange tags are deals. The green one is the place you tapped.</p>
    </>
  );
}
