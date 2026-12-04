"use client";

import { buildFlashPlan, openFlavorFlash } from "@/lib/flavorFlash";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";

/**
 * Dev-only: plays the flavor flash from made-up wheel data, with no post and
 * no request. The pages that render it 404 outside `next dev`. The plan goes
 * through the real `buildFlashPlan`, so it also exercises the diff logic.
 */
const SCORES: Record<string, number> = {
  Spicy: 0.75, Smoky: 0.5, "Sweet heat": 0.3, Charred: 0.35, Cheese: 0.8, Creamy: 0.55, Nutty: 0.15, Premium: 0.3,
  Meat: 0.3, Cured: 0.4, Poultry: 0.2, "Red meat": 0.15, Brunch: 0.35, Crispy: 0.25, "Garlic, onion": 0.15,
  "Pasta, noodles": 0.3, "Bread, dough": 0.2, Carbs: 0.2, Bitter: 0.3, Herbs: 0.2, Fruity: 0.15, "Pickled, tangy": 0.1,
  Greens: 0.2, Sour: 0.3, Seafood: 0.1, Sweet: 0.45, Drinks: 0.1,
};

/* gain: [how much the spoke really changes (may be tiny or negative), how strong the flavor is in the dish out of 10].
   Strength sets the bumps: under 6 one, 6 to under 8 two, 8 and up three. Dish E is the established account: every
   spoke moves by under 1%, so the kicks are judged in the realistic case. A is the new account with real growth. */
const DISHES = [
  { name: "Placeholder dish A (new account, real growth)", gain: { Smoky: [0.25, 9], "Red meat": [0.3, 7], Herbs: [0.1, 4] } as Record<string, [number, number]> },
  { name: "Placeholder dish B", gain: { Cheese: [0.15, 5], Buttery: [0.3, 8], Bitter: [0.25, 6.5] } as Record<string, [number, number]> },
  { name: "Placeholder dish C", gain: { Spicy: [0.15, 8.5], "Garlic, onion": [0.25, 6], "Pasta, noodles": [0.2, 5], Seafood: [0.3, 9] } as Record<string, [number, number]> },
  { name: "Placeholder dish E (established account)", gain: { Cheese: [0.004, 9], Smoky: [0.003, 7], Bitter: [-0.003, 5], Herbs: [0.002, 6.5] } as Record<string, [number, number]> },
  { name: "Placeholder dish D (one flavor)", gain: { Seafood: [0.4, 7] } as Record<string, [number, number]> },
];

function wheelOf(scores: Record<string, number>, dishes: { key: string; fl: [string, number][] }[]): FlavorWheel {
  return {
    wheel: Object.entries(scores).sort((a, b) => b[1] - a[1]).map(([n, s]) => [n, s, 2] as [string, number, number]),
    flavors: Object.fromEntries(dishes.map((d) => [d.key, { read: "", fl: d.fl }])),
    next: [],
  };
}

export function FlavorFlashPreview() {
  const play = (i: number) => {
    const d = DISHES[i];
    const after = { ...SCORES };
    for (const [n, [g]] of Object.entries(d.gain)) after[n] = Math.max(0, Math.min(1, (after[n] ?? 0) + g));
    const before = wheelOf(SCORES, [{ key: "Old Spot|Old dish", fl: [["Cheese", 8]] }]);
    const fl = Object.entries(d.gain).map(([n, [, str]]) => [n, str] as [string, number]);
    const next = wheelOf(after, [{ key: "Old Spot|Old dish", fl: [["Cheese", 8]] }, { key: `Sample Spot|${d.name}`, fl }]);
    const plan = buildFlashPlan(before, next, d.name);
    if (plan) openFlavorFlash(plan);
    else window.alert("buildFlashPlan returned null (no spoke grew): the old animation would play.");
  };
  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-6">
      <h1 className="font-display text-2xl font-semibold">Flavor flash preview</h1>
      <p className="text-sm text-zinc-600">Dev only. Plays the flash from sample data; nothing is posted. Tap the overlay to skip.</p>
      {DISHES.map((d, i) => (
        <button key={d.name} type="button" onClick={() => play(i)} className="min-h-11 rounded-full bg-pm-orange px-6 font-semibold text-white">
          Play: {d.name}
        </button>
      ))}
    </main>
  );
}
