"use client";

/**
 * Which state's feed this phone is looking at: San Diego (California) or Colorado.
 *
 * The rule, in order:
 *  1. A choice the person made (the first-open question, or the header chip)
 *     wins, and is remembered on this device.
 *  2. Otherwise a location fix decides, with no question: the nearer of the
 *     two. Someone allowed to be somewhere else (a third state) simply gets
 *     the closer one; the chip changes it.
 *  3. Otherwise, if location was refused or is unavailable, `needsChoice` is
 *     true and the screen asks once.
 *  While the first fix is still being taken the answer is San Diego, the home
 *  market, so the feed never blanks. Only the region name is stored, never a
 *  position. This module adds no location prompt of its own: it reads what
 *  `useNearby` already knows.
 */

import { useCallback, useSyncExternalStore } from "react";
import type { Nearby } from "@/lib/nearby";
import { milesBetween } from "@/lib/geo";

export type RegionId = "sd" | "co";

export const REGIONS: Record<RegionId, { name: string; place: string; lat: number; lng: number }> = {
  sd: { name: "California", place: "San Diego", lat: 32.7157, lng: -117.1611 },
  co: { name: "Colorado", place: "Denver, Boulder and more", lat: 39.7392, lng: -104.9903 },
};

const KEY = "platemaps:region";

export function nearestRegion(lat: number, lng: number): RegionId {
  const d = (r: RegionId) => milesBetween({ lat, lng }, { lat: REGIONS[r].lat, lng: REGIONS[r].lng });
  return d("sd") <= d("co") ? "sd" : "co";
}

function read(): RegionId | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "sd" || v === "co" ? v : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
/** "loading" on the server and during hydration, so nothing flashes the wrong state. */
const LOADING = "loading";
const snapshot = (): string => read() ?? "";

export function useRegion(nearby: Nearby) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => LOADING);
  const loaded = raw !== LOADING;
  const chosen: RegionId | null = raw === "sd" || raw === "co" ? raw : null;

  const choose = useCallback((r: RegionId | null) => {
    try {
      if (r) localStorage.setItem(KEY, r);
      else localStorage.removeItem(KEY);
    } catch {
      // Private mode: nothing persists, so the choice would be lost on reload.
    }
    listeners.forEach((l) => l());
  }, []);

  const fromFix = nearby.coords ? nearestRegion(nearby.coords.lat, nearby.coords.lng) : null;
  const refused = nearby.state === "denied" || nearby.state === "failed" || nearby.state === "unsupported";
  return {
    region: (chosen ?? fromFix ?? "sd") as RegionId,
    /** True only once we know nothing is stored and there is no position to use. */
    needsChoice: loaded && !chosen && !fromFix && refused,
    /** Where the phone is, when it says: lets the sheet offer "follow my location". */
    located: fromFix,
    chosen,
    choose,
  };
}
