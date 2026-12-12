import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { AX, LABEL } from "@/lib/tryNext";
import { getCurrentUser } from "@/lib/session";
import { sql } from "@/lib/sqlClient";

/**
 * DRAFT (/drafts/discover-split): for each flavor asked for, a short list of restaurants whose dishes carry
 * that flavor, ordered by a seed of (local day, caller, flavor). The same person sees the same order all day
 * and a different one tomorrow. The client takes the first candidate not already used by another flavor.
 *
 * Flavor data is `try_next_pool`, the per-dish flavor z-scores the Try next cards are built from; `zN` is the
 * column for `AX[N]`. Read-only, takes no user id (the caller is the session), and answers a signed-out caller
 * with the same lists seeded by "anon".
 */
const MAX_FLAVORS = 8;
const CANDIDATES = 12;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("day") ?? "") ? (url.searchParams.get("day") as string) : new Date().toISOString().slice(0, 10);
  const flavors = (url.searchParams.get("flavors") ?? "")
    .split(",")
    .filter((k) => AX.includes(k))
    .slice(0, MAX_FLAVORS);
  // Near the reader: a box of about 10 miles around the point asked for, else the whole county.
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const box = Number.isFinite(lat) && Number.isFinite(lng) && url.searchParams.has("lat") ? [lat - 0.15, lat + 0.15, lng - 0.18, lng + 0.18] : [-90, 90, -180, 180];
  const user = await getCurrentUser().catch(() => null);
  const who = user?.id ?? "anon";
  const out: { flavor: string; label: string; ids: string[] }[] = [];
  try {
    for (const key of flavors) {
      const z = `z${AX.indexOf(key)}`;
      const rows = (await sql.query(
        `SELECT t.restaurant_id AS id, max(t.${z}) AS z
           FROM try_next_pool t JOIN restaurants r ON r.id = t.restaurant_id
          WHERE t.eligible AND r.listed AND r.hold_reason IS NULL AND r.lat IS NOT NULL AND r.lng IS NOT NULL
            AND r.lat BETWEEN $1 AND $2 AND r.lng BETWEEN $3 AND $4
          GROUP BY t.restaurant_id
          ORDER BY max(t.${z}) DESC NULLS LAST
          LIMIT 60`,
        box,
      )) as { id: string }[];
      const ids = rows
        .map((r) => r.id)
        .map((id) => ({ id, h: createHash("sha1").update(`${day}|${who}|${key}|${id}`).digest("hex") }))
        .sort((a, b) => (a.h < b.h ? -1 : 1))
        .slice(0, CANDIDATES)
        .map((x) => x.id);
      out.push({ flavor: key, label: LABEL[key] ?? key, ids });
    }
  } catch {
    return NextResponse.json({ picks: [] });
  }
  return NextResponse.json({ picks: out });
}
