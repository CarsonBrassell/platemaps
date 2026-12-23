import { groupOf } from "@/lib/discoverFunnel";
import { milesBetween } from "@/lib/geo";
import { isVegDish, type SamplePlace } from "@/lib/platelySample";

/**
 * Real restaurants for Ask Plately. The same matching the sample runs on invented data, fed from the app's own
 * restaurants (`/api/restaurants`) and menus (`/api/restaurants/dishes`), so exact matching, taste and the finale
 * work on real places without a second code path. Client-safe: no imports of db.ts.
 *
 * A missing price is never a reason to drop a place. A dish with no listed price takes its price band's middle,
 * and a place with no band takes the middle of "$$".
 */
export type RealRow = {
  id: string; name: string; lat: number; lng: number; cuisine: string | null; neighborhood?: string | null;
  priceBand?: "$" | "$$" | "$$$" | "$$$$" | null; reviewCount?: number | null; plateScore?: { percent: number | null } | null;
};
export type RealDish = { name: string; section?: string | null; price?: string | null };

const BAND_MID: Record<string, number> = { "$": 8, "$$": 16, "$$$": 30, "$$$$": 45 };
const priceOf = (raw: string | null | undefined, fallback: number): number => {
  const m = /(\d+(?:\.\d{1,2})?)/.exec(raw ?? "");
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) && v > 0 && v < 400 ? v : fallback;
};

/** The nearest `limit` places worth asking about within `miles`, as the shape the matcher uses (menus filled in later). */
export function nearbyReal(rows: readonly RealRow[], center: { lat: number; lng: number }, miles: number, limit: number): (RealRow & { mi: number })[] {
  const out: (RealRow & { mi: number })[] = [];
  for (const r of rows) {
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
    const mi = milesBetween(center, { lat: r.lat, lng: r.lng });
    if (mi <= miles && ((r.reviewCount ?? 0) > 5 || r.plateScore?.percent != null)) out.push({ ...r, mi });
  }
  return out.sort((a, b) => a.mi - b.mi).slice(0, limit);
}

/**
 * Quick bite or sit-down, only when the evidence is clear: a counter-service word in the name, or a $$$ price band
 * (or a fine-dining word) for sit-down. Anything else stays null, which both answers keep, so nobody loses a good
 * match to a guess.
 */
const QUICK_WORDS = /\b(taco shop|taqueria|food truck|express|drive[- ]?thru|to go|bakery|donuts?|bagels?|coffee|caf[eé]|juice|smoothies?|boba|ice cream|creamery|gelato|deli|hot dogs?|by the slice|snack shack)\b/i;
const SIT_WORDS = /\b(steak ?house|bistro|trattoria|ristorante|osteria|brasserie|supper club|wine bar|fine dining|chophouse|tasting menu|omakase)\b/i;
function styleOf(r: RealRow): "quick" | "sit" | null {
  const text = `${r.name} ${r.cuisine ?? ""}`;
  const quick = QUICK_WORDS.test(text);
  if (quick) return SIT_WORDS.test(text) ? null : "quick";
  if (SIT_WORDS.test(text) || r.priceBand === "$$$" || r.priceBand === "$$$$") return "sit";
  return null;
}

/** Places with a menu and a cuisine group become matchable. Everything else is left out, never guessed. */
export function realPlaces(rows: readonly (RealRow & { mi: number })[], menus: Record<string, RealDish[]>): SamplePlace[] {
  const out: SamplePlace[] = [];
  for (const r of rows) {
    const dishes = menus[r.id];
    const group = groupOf({ cuisine: r.cuisine, name: r.name } as Parameters<typeof groupOf>[0]);
    if (!dishes || dishes.length === 0 || !group) continue;
    const band = r.priceBand === "$$$$" ? "$$$" : r.priceBand ?? "$$";
    const mid = BAND_MID[r.priceBand ?? "$$"] ?? 16;
    const menu = dishes.filter((d) => d.name?.trim()).map((d) => ({ name: d.name.trim(), section: d.section?.trim() || "Menu", price: priceOf(d.price, mid) }));
    if (menu.length === 0) continue;
    out.push({
      id: r.id, name: r.name, lat: r.lat, lng: r.lng, cuisine: r.cuisine ?? "Restaurant", group, band,
      plate: r.plateScore?.percent ?? null, hood: r.neighborhood ?? "", menu, mi: r.mi, hours: null, style: styleOf(r),
      veg: menu.filter((m) => isVegDish(m.name)).length,
    });
  }
  return out;
}
