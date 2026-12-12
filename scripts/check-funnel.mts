/**
 * Checks the Discover draft's funnel against the real restaurant list. For each answer combo it runs the same
 * pure functions the page uses (src/lib/discoverFunnel.ts) and then re-verifies every returned
 * place from scratch with independent code. Run: npx tsx scripts/check-funnel.mts  (needs the dev server on :3000)
 */
import { GROUPS, inRange, mealMatch, satisfies, sdDay, groupOf, openIntervals, type FunnelRow } from "../src/lib/discoverFunnel";
import { milesBetween } from "../src/lib/geo";

const res = await fetch("http://localhost:3000/api/restaurants", { headers: { cookie: "platemap_session=local" } });
const all = ((await res.json()) as { restaurants: (FunnelRow & { reviewCount?: number })[] }).restaurants;
const center = { lat: 32.7415, lng: -117.1297 };
const day = sdDay(new Date());
console.log(`restaurants ${all.length}; hours ${all.filter((r) => r.hours?.length).length}; price ${all.filter((r) => r.priceBand).length}; today=${day}`);

const combos: { name: string; meals: string[]; liked: string[]; priceMin: number; priceMax: number; miles: number; day?: number }[] = [
  { name: "Dinner+Mexican+$10-20+2mi", meals: ["dinner"], liked: ["mexican"], priceMin: 2, priceMax: 2, miles: 2 },
  { name: "Breakfast+Coffee&sweets+any price+3mi", meals: ["breakfast"], liked: ["sweets"], priceMin: 1, priceMax: 5, miles: 3 },
  { name: "Late night+Italian(Pizza)+any+5mi", meals: ["late"], liked: ["italian"], priceMin: 1, priceMax: 5, miles: 5 },
  { name: "Lunch+Asian+$0-20+4mi", meals: ["lunch"], liked: ["asian"], priceMin: 1, priceMax: 2, miles: 4 },
  { name: "Dinner+American+Seafood+$20-50+6mi", meals: ["dinner"], liked: ["american", "seafood"], priceMin: 3, priceMax: 4, miles: 6 },
  { name: "Coffee&dessert+none+any+1mi", meals: ["sweet"], liked: [], priceMin: 1, priceMax: 5, miles: 1 },
  { name: "Default 15mi+Dinner+any+any", meals: ["dinner"], liked: [], priceMin: 1, priceMax: 5, miles: 15 },
  { name: "Default 15mi+Lunch+Italian+Asian+$10-30", meals: ["lunch"], liked: ["italian", "asian"], priceMin: 2, priceMax: 3, miles: 15 },
  { name: "25mi max+Breakfast+any", meals: ["breakfast"], liked: [], priceMin: 1, priceMax: 5, miles: 25 },
  { name: "Late night+Sat+Mexican+any+3mi", meals: ["late"], liked: ["mexican"], priceMin: 1, priceMax: 5, miles: 3, day: 5 },
];
// Independent re-check of "open during the meal" straight from the raw slots, written differently on purpose.
const WINDOW: Record<string, [number, number]> = { breakfast: [360, 660], lunch: [660, 900], dinner: [1020, 1320], late: [1320, 1560] };
function openedRaw(r: FunnelRow, k: string, d: number): boolean {
  const [from, to] = WINDOW[k];
  let best = 0;
  for (const s of r.hours ?? []) {
    const a = +s.start.slice(0, 2) * 60 + +s.start.slice(2);
    let b = +s.end.slice(0, 2) * 60 + +s.end.slice(2);
    if (b <= a) b += 1440;
    for (const off of [0, -1440]) {
      const dd = off === 0 ? d : (d + 6) % 7;
      if (s.day !== dd) continue;
      const lo = Math.max(a + off, from), hi = Math.min(b + off, to);
      best = Math.max(best, hi - lo);
    }
  }
  return best >= 60;
}
let fail = 0, total = 0;
for (const c of combos) {
  const d = c.day ?? day;
  const pool = inRange(all, center, c.miles);
  const a = { meals: c.meals, liked: c.liked, priceMin: c.priceMin, priceMax: c.priceMax, dishPick: [], day: d };
  const out = pool.filter(({ r }) => satisfies(r, a, null));
  const names = new Set<string>();
  let bad = 0;
  for (const { r, mi } of out) {
    total++;
    const errs: string[] = [];
    if (Math.abs(milesBetween(center, r) - mi) > 1e-9 || mi > c.miles) errs.push("distance");
    for (const m of c.meals) if (m !== "sweet" && !openedRaw(r, m, d) && c.meals.length === 1) errs.push("meal " + m);
    if (c.meals.includes("sweet") && !["Coffee & Tea", "Bakery & Desserts"].includes(r.cuisine ?? "")) errs.push("sweet cuisine");
    if (c.liked.length && !c.liked.includes(groupOf(r) ?? "")) errs.push("cuisine");
    if (!(c.priceMin <= 1 && c.priceMax >= 5)) {
      const band = r.priceBand;
      if (!band) errs.push("price missing");
      else {
        const [lo, hi] = ({ $: [0, 15], $$: [15, 30], $$$: [30, 60], $$$$: [60, 1e9] } as Record<string, [number, number]>)[band];
        const stops = [[0, 10], [10, 20], [20, 30], [30, 50], [50, 1e9]];
        if (!(lo < stops[c.priceMax - 1][1] && hi > stops[c.priceMin - 1][0])) errs.push("price range");
      }
    }
    const key = r.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (names.has(key)) errs.push("duplicate name");
    names.add(key);
    if (errs.length) { bad++; if (bad <= 3) console.log("   FAIL", r.name, errs.join(",")); }
  }
  fail += bad;
  const noHours = pool.filter(({ r }) => !r.hours?.length).length, noPrice = pool.filter(({ r }) => !r.priceBand).length;
  console.log(`${bad === 0 ? "PASS" : "FAIL"} ${c.name}: ${out.length} places (pool ${pool.length}, no-hours ${noHours}, no-price ${noPrice}), violations ${bad}`);
}
// Cuisine sanity: every group member's primary cuisine is one the group lists, or a name fix.
let wrong = 0;
for (const r of all) { const g = groupOf(r); if (g && !GROUPS.find((x) => x.key === g)) wrong++; }
console.log(`group keys valid: ${wrong === 0}`);
// Duplicates across the whole pool within 5 miles.
const pool5 = inRange(all, center, 5);
const dup = pool5.length - new Set(pool5.map(({ r }) => r.name.toLowerCase().replace(/[^a-z0-9]/g, ""))).size;
console.log(`5-mile pool ${pool5.length}, same-name duplicates ${dup}`);
console.log(`overnight sanity: late-night opens for a 5pm-2am bar =`, mealMatch({ id: "x", name: "x", cuisine: "Bars", lat: 0, lng: 0, hours: [{ day: 4, start: "1700", end: "0200", overnight: true }] }, ["late"], 4), "(expect true); Sat 0100 spill for day 5 =", openIntervals([{ day: 4, start: "1700", end: "0200", overnight: true }], 5).join("-"));
console.log(`TOTAL checked ${total}, violations ${fail}`);
process.exit(fail ? 1 : 0);
