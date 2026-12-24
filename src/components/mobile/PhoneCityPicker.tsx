"use client";

import { useState } from "react";
import { LedgerSection } from "@/components/account/ledger";
import { Dialog } from "@/components/feed/Dialog";
import { CheckIcon, ChevronIcon } from "@/components/icons";
import { MARKETS, MARKET_ORDER, writeMarket } from "@/lib/market";
import { useMarket } from "@/lib/useMarket";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/**
 * Which city the app shows: one row naming the current one, and a list to pick
 * another from. A list, never a switch: more cities are coming (Calvin,
 * 2026-12-23), and a segmented track has room for two. The sheet scrolls and
 * reads its rows from lib/market.ts, so a new city needs nothing here.
 *
 * Kept on the device, not the account, so it works signed out and a trip does
 * not follow you to another phone.
 */
export function PhoneCityPicker() {
  const market = useMarket();
  const [open, setOpen] = useState(false);

  return (
    <>
      <LedgerSection variant="phone" label="City">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-sm py-3 text-left ${FOCUS}`}
        >
          <span className="text-[15px] font-medium text-zinc-800">Your city</span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-[11px] tracking-[0.04em] text-zinc-500">{MARKETS[market].label}</span>
            <ChevronIcon className="h-3.5 w-3.5 text-zinc-400" />
          </span>
        </button>
      </LedgerSection>

      {/* Outside the section: its row dividers would draw a line for the sheet too. */}
      {open && (
        <Dialog title="Choose your city" variant="sheet" look="glass" onClose={() => setOpen(false)}>
          <div role="radiogroup" aria-label="City" className="mx-4 mb-5 divide-y divide-[#eee8dc] rounded-[22px] bg-white px-4">
            {MARKET_ORDER.map((m) => {
              const selected = m === market;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    writeMarket(m);
                    setOpen(false);
                  }}
                  className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-sm py-2.5 text-left ${FOCUS}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-display text-[17px] font-semibold leading-tight text-zinc-900">
                      {MARKETS[m].label}
                    </span>
                    <span className="block text-[13px] text-zinc-500">{MARKETS[m].region}</span>
                  </span>
                  {selected && <CheckIcon className="h-5 w-5 shrink-0 text-pm-orange" />}
                </button>
              );
            })}
          </div>
        </Dialog>
      )}
    </>
  );
}
