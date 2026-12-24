import { groupOf } from "@/lib/discoverFunnel";
import { milesBetween } from "@/lib/geo";
import type { Hours } from "@/lib/openState";
import { isVegDish, type SamplePlace } from "@/lib/platelySample";

/**
 * Real restaurants for Ask Platey. The same matching the sample runs on invented data, fed from the app's own
 * restaurants (`/api/restaurants`) and menus (`/api/restaurants/dishes`), so exact matching, taste and the finale
 * work on real places without a second code path. Client-safe: no imports of db.ts.
 *
 * A missing price is never a reason to drop a place. A dish with no listed price takes its price band's middle,
 * and a place with no band takes the middle of "$$".
 */
export type RealRow = {
  id: string; name: string; lat: number; lng: number; cuisine: string | null; neighborhood?: string | null;
  hours?: Hours; cuisineTags?: string | null; cuisineSecondary?: string[] | null;
  priceBand?: "$" | "$$" | "$$$" | "$$$$" | null; reviewCount?: number | null; rating?: number | null; plateScore?: { percent: number | null } | null;
};
export type RealDish = { name: string; section?: string | null; price?: string | null };

const BAND_MID: Record<string, number> = { "$": 8, "$$": 16, "$$$": 30, "$$$$": 45 };
const priceOf = (raw: string | null | undefined, fallback: number): number => {
  const m = /(\d+(?:\.\d{1,2})?)/.exec(raw ?? "");
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) && v > 0 && v < 400 ? v : fallback;
};

/** Everything we know about the kind of place it is: "Bars brewery Pub". */
export const tagsOf = (r: RealRow) => [r.cuisine, ...(r.cuisineSecondary ?? []), (r.cuisineTags ?? "").replace(/[{}"]/g, " ")].filter(Boolean).join(" , ");

/** The nearest `limit` places worth asking about within `miles`, as the shape the matcher uses (menus filled in later). */
/** `gated` is the review-count floor, which only San Diego rows can clear: Denver has no review counts and is listed by menu. */
export function nearbyReal(rows: readonly RealRow[], center: { lat: number; lng: number }, miles: number, limit: number, gated = true): (RealRow & { mi: number })[] {
  const out: (RealRow & { mi: number })[] = [];
  for (const r of rows) {
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
    const mi = milesBetween(center, { lat: r.lat, lng: r.lng });
    if (mi <= miles && (!gated || (r.reviewCount ?? 0) > 5 || r.plateScore?.percent != null)) out.push({ ...r, mi });
  }
  return out.sort((a, b) => a.mi - b.mi).slice(0, limit);
}

/**
 * Places with a menu become matchable. One whose cuisine is in none of the big groups (African, French, Hawaiian) is
 * "other", which no group search returns but a search for its food or its name does. Leaving those out hid every
 * Ethiopian restaurant in the city from "ethiopian food".
 */
export function realPlaces(rows: readonly (RealRow & { mi: number })[], menus: Record<string, RealDish[]>): SamplePlace[] {
  const out: SamplePlace[] = [];
  for (const r of rows) {
    const dishes = menus[r.id];
    const group = groupOf({ cuisine: r.cuisine, name: r.name } as Parameters<typeof groupOf>[0]) ?? "other";
    if (!dishes || dishes.length === 0) continue;
    const band = r.priceBand === "$$$$" ? "$$$" : r.priceBand ?? "$$";
    const mid = BAND_MID[r.priceBand ?? "$$"] ?? 16;
    const menu = dishes.filter((d) => d.name?.trim()).map((d) => ({ name: d.name.trim(), section: d.section?.trim() || "Menu", price: priceOf(d.price, mid), priced: priceOf(d.price, -1) > 0 }));
    if (menu.length === 0) continue;
    out.push({
      id: r.id, name: r.name, lat: r.lat, lng: r.lng, cuisine: r.cuisine ?? "Restaurant", group, band,
      plate: r.plateScore?.percent ?? null, stars: r.rating ?? null, reviews: r.reviewCount ?? null, hood: r.neighborhood ?? "", menu, mi: r.mi, hours: null, style: null,
      tags: tagsOf(r),
      veg: menu.filter((m) => isVegDish(m.name)).length,
    });
  }
  return out;
}
