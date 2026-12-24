import { createHash } from "node:crypto";
import { AX, LABEL } from "@/lib/tryNext";
import { getPlatePhotos } from "@/lib/db";
import { nameKey } from "@/lib/brandName";
import { sql } from "@/lib/sqlClient";

/**
 * Discover's flavor row: for each flavor asked for, DISHES that carry that flavor, in the order the client should
 * try them. Every candidate is a plate, because the card shows a plate: the dish that earned the match, its
 * restaurant, and a photo OF THAT DISH or none. Never the restaurant's cover, never another dish's picture.
 *   `ids`      candidates whose matching dish has a public, displayable post photo, widening the search from
 *              10 to 25 to 50 miles; each ring is ordered by a seed of (local day, caller, flavor), so the order is
 *              stable all day and different tomorrow. `miles` says which ring each came from.
 *   `fallback` the best matches within 10 miles with no photo of the dish, same seed, used only when no
 *              photo candidate is left (the card then shows the grey "Post a plate" block under the dish name).
 * A restaurant appears once per flavor, and with its best photographed dish if it has one in its top 5.
 *
 * Flavor data is `try_next_pool`, the per-dish flavor z-scores the Try next cards are built from; `zN` is the
 * column for `AX[N]`. Read-only, takes no user id (the caller is the session), and signed-in only: it answers 401 to
 * a visitor with no session, like every other /api route that reads someone's taste.
 */
const CANDIDATES = 12;
/** Dishes considered per restaurant when looking for one with a photo. */
const DISHES_PER_PLACE = 5;
/** Degrees of latitude for 10, 25 and 50 miles (longitude is widened by 1.2 for San Diego's latitude). */
const RINGS: [number, number][] = [[10, 0.145], [25, 0.362], [50, 0.725]];

type Cand = { id: string; dish: string; photo: string | null };

export type FlavorPick = { flavor: string; label: string; ids: { id: string; miles: number; dish: string; photo: string }[]; fallback: { id: string; dish: string }[] };

/** The candidates for each flavor; see the note above. Throws on a database error. */
export async function flavorPicksFor(opts: { flavors: string[]; day: string; who: string; lat: number; lng: number; has: boolean }): Promise<FlavorPick[]> {
  const { flavors, day, who, lat, lng, has } = opts;
  const seeded = <T extends { id: string }>(key: string, items: T[]) =>
    items
      .map((it) => ({ it, h: createHash("sha1").update(`${day}|${who}|${key}|${it.id}`).digest("hex") }))
      .sort((a, b) => (a.h < b.h ? -1 : 1))
      .map((x) => x.it);
  const out: FlavorPick[] = [];
  {
    for (const key of flavors) {
      const z = `z${AX.indexOf(key)}`;
      /* Best dishes for this flavor in a box, grouped per restaurant (best restaurants first), each with its
         photographed dish if any of its top few has one. */
      const places = async (d: number): Promise<Cand[][]> => {
        const rows = (await sql.query(
          `SELECT t.restaurant_id AS id, t.dish AS dish, t.${z} AS z
             FROM try_next_pool t JOIN restaurants r ON r.id = t.restaurant_id
            WHERE t.eligible AND r.listed AND r.market = 'sd' AND r.hold_reason IS NULL AND r.lat IS NOT NULL AND r.lng IS NOT NULL
              AND r.lat BETWEEN $1 AND $2 AND r.lng BETWEEN $3 AND $4 AND t.${z} IS NOT NULL
            ORDER BY t.${z} DESC LIMIT 400`,
          has ? [lat - d, lat + d, lng - d * 1.2, lng + d * 1.2] : [-90, 90, -180, 180],
        )) as unknown as { id: string; dish: string; z: number }[];
        const byPlace = new Map<string, string[]>();
        for (const r of rows) {
          const list = byPlace.get(r.id) ?? [];
          if (list.length < DISHES_PER_PLACE) list.push(r.dish);
          byPlace.set(r.id, list);
        }
        const photos = await getPlatePhotos([...byPlace.keys()]);
        return [...byPlace.entries()].slice(0, 60).map(([id, dishes]) => {
          const withPhoto = dishes.map((dish) => ({ id, dish, photo: photos.get(`${id}|${nameKey(dish)}`) ?? null })).filter((c) => c.photo);
          return withPhoto.length ? withPhoto : [{ id, dish: dishes[0], photo: null }];
        });
      };
      const ids: { id: string; miles: number; dish: string; photo: string }[] = [];
      const seen = new Set<string>();
      let near: Cand[][] = [];
      for (const [miles, d] of RINGS) {
        const ring = await places(d);
        if (miles === RINGS[0][0]) near = ring;
        // Within a ring, the best flavor matches (top 12 by score) are the pool, then the daily seed orders them.
        const pool = ring.filter((c) => c[0].photo && !seen.has(c[0].id)).slice(0, CANDIDATES).map((c) => c[0]);
        for (const c of seeded(key + miles, pool)) {
          seen.add(c.id);
          ids.push({ id: c.id, miles, dish: c.dish, photo: c.photo as string });
        }
        if (ids.length >= CANDIDATES || !has) break;
      }
      const fb = seeded(key, near.filter((c) => !c[0].photo).slice(0, CANDIDATES).map((c) => ({ id: c[0].id, dish: c[0].dish })));
      out.push({ flavor: key, label: LABEL[key] ?? key, ids: ids.slice(0, CANDIDATES), fallback: fb });
    }
  }
  return out;
}
