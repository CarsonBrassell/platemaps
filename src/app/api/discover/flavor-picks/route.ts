import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { AX, LABEL } from "@/lib/tryNext";
import { getCurrentUser } from "@/lib/session";
import { sql } from "@/lib/sqlClient";
import { storedPhotoSqlPattern } from "@/lib/photos";

/**
 * Discover's flavor row: for each flavor asked for, restaurants whose dishes carry that flavor, in
 * the order the client should try them. Two lists per flavor:
 *   `ids`      places WITH a cover PlateMaps hosts (read from restaurants.photo here, never from the caller), widening the
 *              search from 10 to 25 to 50 miles; each ring is ordered by a seed of (local day, caller, flavor),
 *              so the order is stable all day and different tomorrow. `miles` says which ring each came from.
 *   `fallback` the best no-photo matches within 10 miles, same seed, used only when no photo place is left.
 *
 * Flavor data is `try_next_pool`, the per-dish flavor z-scores the Try next cards are built from; `zN` is the
 * column for `AX[N]`. Read-only, takes no user id (the caller is the session), and signed-in only: it answers 401 to
 * a visitor with no session, like every other /api route that reads someone's taste.
 */
const MAX_FLAVORS = 8;
const CANDIDATES = 12;
/** Degrees of latitude for 10, 25 and 50 miles (longitude is widened by 1.2 for San Diego's latitude). */
const RINGS: [number, number][] = [[10, 0.145], [25, 0.362], [50, 0.725]];

export async function GET(req: Request) {
  const url = new URL(req.url);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("day") ?? "") ? (url.searchParams.get("day") as string) : new Date().toISOString().slice(0, 10);
  const flavors = (url.searchParams.get("flavors") ?? "").split(",").filter((k) => AX.includes(k)).slice(0, MAX_FLAVORS);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const has = url.searchParams.has("lat") && Number.isFinite(lat) && Number.isFinite(lng);
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const who = user.id;
  /* A cover counts only if displayablePhoto() (lib/db.ts) would show it: a path we serve ourselves, or a file in our own
     blob store. Third-party photo URLs are hidden app-wide, so a place that has only one of those is a no-photo place. */
  const blob = storedPhotoSqlPattern();
  const seeded = (key: string, ids: string[]) =>
    ids
      .map((id) => ({ id, h: createHash("sha1").update(`${day}|${who}|${key}|${id}`).digest("hex") }))
      .sort((a, b) => (a.h < b.h ? -1 : 1))
      .map((x) => x.id);
  const out: { flavor: string; label: string; ids: { id: string; miles: number }[]; fallback: string[] }[] = [];
  try {
    for (const key of flavors) {
      const z = `z${AX.indexOf(key)}`;
      const q = (d: number, onlyPhoto: boolean) =>
        sql.query(
          `SELECT t.restaurant_id AS id, max(t.${z}) AS z
             FROM try_next_pool t JOIN restaurants r ON r.id = t.restaurant_id
            WHERE t.eligible AND r.listed AND r.hold_reason IS NULL AND r.lat IS NOT NULL AND r.lng IS NOT NULL
              AND r.lat BETWEEN $1 AND $2 AND r.lng BETWEEN $3 AND $4
              AND ($5::boolean = false OR r.photo LIKE '/%' OR ($6::text IS NOT NULL AND r.photo ~ $6::text))
            GROUP BY t.restaurant_id ORDER BY max(t.${z}) DESC NULLS LAST LIMIT 60`,
          has ? [lat - d, lat + d, lng - d * 1.2, lng + d * 1.2, onlyPhoto, blob] : [-90, 90, -180, 180, onlyPhoto, blob],
        ) as unknown as Promise<{ id: string }[]>;
      const ids: { id: string; miles: number }[] = [];
      const seen = new Set<string>();
      for (const [miles, d] of RINGS) {
        const rows = await q(d, true);
        // Within a ring, the best flavor matches (top 12 by score) are the pool, then the daily seed orders them.
        const fresh = seeded(key + miles, rows.slice(0, CANDIDATES).map((r) => r.id).filter((id) => !seen.has(id)));
        for (const id of fresh) {
          seen.add(id);
          ids.push({ id, miles });
        }
        if (ids.length >= CANDIDATES || !has) break;
      }
      const fb = await q(RINGS[0][1], false);
      out.push({ flavor: key, label: LABEL[key] ?? key, ids: ids.slice(0, CANDIDATES), fallback: seeded(key, fb.slice(0, CANDIDATES).map((r) => r.id)) });
    }
  } catch {
    return NextResponse.json({ picks: [] });
  }
  return NextResponse.json({ picks: out });
}
