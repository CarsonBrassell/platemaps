"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_MARKET, MARKET_EVENT, readMarket, type Market } from "@/lib/market";

function subscribe(onChange: () => void) {
  window.addEventListener(MARKET_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(MARKET_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The device's city, live: every surface holding it re-reads when Settings changes it. */
export function useMarket(): Market {
  return useSyncExternalStore(subscribe, readMarket, () => DEFAULT_MARKET);
}
