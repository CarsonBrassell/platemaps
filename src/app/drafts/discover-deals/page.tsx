"use client";

import { useState, type ReactNode } from "react";
import { Header } from "@/components/Header";
import { CodesPage, DealsButton, Search } from "./DealsBar";

/**
 * DRAFT: where the bold Deals button goes on Discover, and the page of codes it opens. Every deal and code
 * below is SAMPLE copy for the layout, not a real offer. Nothing imports this page; deleting
 * the folder removes it. Dev only.
 */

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
        <h1 className="mt-1 font-display text-3xl font-semibold text-zinc-900">Deals button: option 1 (chosen)</h1>
        <p className="mt-1 max-w-xl text-sm text-pm-grey-text">
          Search bar on top, the pulsing Deals button under it. Tap the button to open the page of live codes. Offers and codes are made up for the layout.
        </p>
        <div className="mt-8 flex flex-col gap-14">
          <Frame n={1} title="Skinny pulsing button under search" why="Slim, gently pulsing, right under search: PlateMaps discounts active now."
            render={(open) => ({ top: (
              <div className="mt-2"><DealsButton onClick={open} /></div>
            ) })} />
        </div>
      </div>
    </div>
  );
}
