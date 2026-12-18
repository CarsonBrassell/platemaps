"use client";

import Link from "next/link";
import { useState } from "react";

/**
 * Live discounts. Real entries go in DEALS as { name, offer }. It starts empty on purpose:
 * nothing here is invented. Opened from the pulsing button on the phone Discover screen.
 */
export type Deal = { name: string; offer: string; id?: string };
export const DEFAULT_OFFER = "Code PlateMaps at the register";
export const DEALS: Deal[] = [{ id: "1947", name: "Bahia PB Mexican Grill And Juice Bar", offer: "15% off the Cali burrito · Code PLATEMAPS at the register" }];

export function Search({ value, onChange, placeholder = "Search restaurants, dishes, deals" }: { value?: string; onChange?: (v: string) => void; placeholder?: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm text-zinc-500">
      <span aria-hidden>⌕</span>
      <input
        type="search"
        value={value ?? ""}
        onChange={(e) => onChange?.(e.target.value)}
        readOnly={!onChange}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-zinc-900 outline-none placeholder:text-zinc-500"
      />
    </label>
  );
}

/** The page the button opens: a plain list of active discounts. */
export function CodesPage({ onBack, overlay = false }: { onBack: () => void; overlay?: boolean }) {
  const [q, setQ] = useState("");
  const shown = DEALS.filter((d) => d.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className={`${overlay ? "fixed" : "absolute"} inset-0 z-[60] overflow-y-auto bg-[#F7F4EC] px-3 pb-6 pt-[calc(4.25rem+env(safe-area-inset-top))]`}>
      <button type="button" onClick={onBack} className="mono-label fixed left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] inline-flex min-h-12 items-center gap-2 rounded-full bg-zinc-900 px-5 text-[13px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">← Back to Discover</button>
      <h3 className="font-display text-2xl font-semibold text-zinc-900">PlateMaps discounts</h3>
      <div className="mt-3"><Search value={q} onChange={setQ} placeholder="Search discounts" /></div>
      {shown.length === 0 ? (
        <p className="mt-10 text-center text-sm text-pm-grey-text">
          {DEALS.length === 0 ? "No active discounts yet. Check back soon." : "No discounts match that search."}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {shown.map((d) => (
            <li key={d.name}>
              {(() => {
                const body = (
                  <>
                    <span aria-hidden className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-[#2fb344]" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-base font-semibold text-zinc-900">{d.name}</span>
                      <span className="mono-label block text-[11px] text-pm-grey-text">{d.offer || DEFAULT_OFFER}</span>
                    </span>
                    {d.id && <span aria-hidden className="mt-1 text-pm-orange-text">→</span>}
                  </>
                );
                const cls = "flex min-h-11 items-start gap-3 rounded-2xl bg-white px-4 py-3";
                return d.id ? (
                  <Link href={`/m/restaurant/${d.id}`} className={`${cls} focus-visible:outline-2 focus-visible:outline-pm-orange`}>{body}</Link>
                ) : (
                  <div className={cls}>{body}</div>
                );
              })()}
            </li>
          ))}
        </ul>
      )}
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
