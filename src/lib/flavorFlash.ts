"use client";

import { useSyncExternalStore } from "react";
import { FLAVOR_BASICS } from "@/components/mobile/FlavorConstellation";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";
import { usePostFlash } from "@/lib/postCelebration";

/**
 * The flavor flash: after a post, the poster's own flavor wheel with that
 * dish's flavors growing (components/FlavorFlash.tsx draws it).
 *
 * Nothing new is scored here. The wheel is `/api/account/flavor-wheel`, the
 * same route the profile reads, so the flash can only show what the profile
 * will show. "Before" is that wheel fetched when the composer opens; "after"
 * is the same route asked again once the post is saved. The dish's flavors
 * are the plates that appeared in `flavors` between the two (keys are
 * "restaurant|dish"), and a flavor grows when its spoke is longer after.
 *
 * Whoever can see their own wheel on the profile gets this: that route
 * answers a wheel for every signed-in account with enough plates, and null
 * for the rest. Null, a failed fetch, a slow answer (`AFTER_TIMEOUT_MS`) or a
 * dish that moved no spoke all mean `planFlavorFlash` returns null, and the
 * composer carries on exactly as it did before this existed.
 */

export type FlashPlan = {
  dishName: string;
  before: FlavorWheel;
  after: FlavorWheel;
  /** The wheel flavors the dish carries, strongest first (at most `MAX_FLASH_FLAVORS`). */
  names: string[];
  /** Bumps per flavor name: 1 a little, 2 some, 3 a lot. See `bumpsFor`. */
  bumps: Record<string, number>;
};

/**
 * How many bumps a spoke grows in, from how much of the flavor the dish has.
 * The amount is real: each plate's `fl` entry is that flavor's strength in the
 * dish out of 10 (the plate's scored vector, already in the wheel response).
 * Across the plates seen so far the top-six values run roughly a third below
 * 6, a third from 6 to under 8, and a third 8 and up, so: under 6 is a little
 * (1 bump), 6 to under 8 is some (2), 8 and up is a lot (3). The bumps only
 * split the spoke's real growth; they never add to it.
 */
export function bumpsFor(strength: number): 1 | 2 | 3 {
  return strength >= 8 ? 3 : strength >= 6 ? 2 : 1;
}

/** The most flavors one flash highlights, strongest first, so the wheel stays readable. */
const MAX_FLASH_FLAVORS = 5;

/** How long a saved post waits for the second wheel before settling for the old animation. */
const AFTER_TIMEOUT_MS = 2500;

async function fetchWheel(signal?: AbortSignal): Promise<FlavorWheel | null> {
  const res = await fetch("/api/account/flavor-wheel?lite=1", { signal });
  if (!res.ok) return null;
  const d = (await res.json()) as { wheel?: FlavorWheel | null };
  return d.wheel && d.wheel.wheel.length > 0 ? d.wheel : null;
}

let beforeWheel: FlavorWheel | null = null;
let priming = false;

/** Called when the composer opens: take the wheel as it is before this post. */
export function primeFlavorFlash() {
  if (priming) return;
  priming = true;
  beforeWheel = null;
  fetchWheel()
    .then((w) => {
      beforeWheel = w;
    })
    .catch(() => {})
    .finally(() => {
      priming = false;
    });
}

/** True when the composer should expect a flash, so it skips the old animation's early cover. */
export function flavorFlashReady() {
  return beforeWheel !== null;
}

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Pure: which flavors to highlight. These are the flavors the posted dish
 * carries (its `fl` strengths), not the spokes that got longer: once an account
 * has many plates a new one barely moves a spoke, and the flash is a beat on
 * the dish's flavors rather than a measure of growth. Null when there is
 * nothing honest to show (no new plate, or none of its flavors is on the wheel).
 */
export function buildFlashPlan(before: FlavorWheel, after: FlavorWheel, dishName: string): FlashPlan | null {
  let keys = Object.keys(after.flavors).filter((k) => !(k in before.flavors));
  if (keys.length === 0) {
    /* The same dish posted again reuses its key; fall back to the name. */
    keys = Object.keys(after.flavors).filter((k) => fold(k.split("|").slice(1).join("|")) === fold(dishName));
  }
  if (keys.length === 0) return null;
  const s1 = new Map(after.wheel.map(([n, s]) => [n, s]));
  /* A flavor in more than one new plate (a meal) takes its strongest. */
  const strength = new Map<string, number>();
  for (const k of keys) for (const [n, v] of after.flavors[k].fl) if (v > 0) strength.set(n, Math.max(v, strength.get(n) ?? 0));
  /* On the wheel as the after-wheel draws it: a flavor still at zero stays a locked "?", so it is not lit. */
  const names = [...strength.keys()]
    .filter((n) => FLAVOR_BASICS.has(n) && (s1.get(n) ?? 0) > 0)
    .sort((a, b) => strength.get(b)! - strength.get(a)! || (s1.get(b) ?? 0) - (s1.get(a) ?? 0))
    .slice(0, MAX_FLASH_FLAVORS);
  const bumps = Object.fromEntries(names.map((n) => [n, bumpsFor(strength.get(n) ?? 0)]));
  return names.length > 0 ? { dishName, before, after, names, bumps } : null;
}

/** Called once a post is saved. Resolves to a plan, or null for "use the old animation". Never rejects. */
export async function planFlavorFlash(dishName: string): Promise<FlashPlan | null> {
  const before = beforeWheel;
  if (!before) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), AFTER_TIMEOUT_MS);
  try {
    const after = await fetchWheel(ctl.signal);
    if (!after) return null;
    beforeWheel = after; // the next post starts from here
    return buildFlashPlan(before, after, dishName);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* --- the store the overlay reads --- */
let plan: FlashPlan | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openFlavorFlash(p: FlashPlan) {
  plan = p;
  emit();
}
export function closeFlavorFlash() {
  if (!plan) return;
  plan = null;
  emit();
}
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
export function useFlavorFlash(): FlashPlan | null {
  return useSyncExternalStore(subscribe, () => plan, () => null);
}

/** Either celebration is covering the screen: the feed's landing and the points flight wait on this. */
export function usePostCelebrating(): boolean {
  const old = usePostFlash();
  const flavor = useFlavorFlash();
  return old || flavor !== null;
}

/** "+3 flavors" / "+1 flavor" */
export const flavorCountLine = (n: number) => `+${n} ${n === 1 ? "flavor" : "flavors"}`;
