import { NextResponse } from "next/server";
import { getPlatePhotos, getTryNextFor, type TryNextFilters } from "@/lib/db";
import { nameKey } from "@/lib/brandName";
import { isForMeUser } from "@/lib/forMeGate";
import { limitOrReject } from "@/lib/rateLimit";
import { getCurrentUser } from "@/lib/session";
import { sql } from "@/lib/sqlClient";

/**
 * The caller's own flavor picks with Discover's filters applied (Calvin 2026-12-14): distance, dish price and
 * quick bite or sit-down. Same formula as /api/account/flavor-wheel's `next` (getTryNextFor), narrowed before it
 * ranks, so the cards are still ordered by taste.
 *
 * POST because the body carries the person's position, and coordinates never go in a URL. No `userId`: the
 * picks are worked out from the session's own posts only. For me accounts only while it is tried out; everyone
 * else gets 404, like /api/account/try-next.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !isForMeUser(user.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const limited = await limitOrReject({ scope: "flavorpicks:user", key: user.id, max: 120, windowMinutes: 15 });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const filters: TryNextFilters = {};
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const lat = n(body.lat), lng = n(body.lng), miles = n(body.miles);
  if (miles != null && lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    filters.near = { lat, lng, miles: Math.min(Math.max(miles, 0.25), 50) };
  }
  if (body.price === "lo" || body.price === "mid" || body.price === "hi") filters.price = body.price;
  if (body.kind === "quick" || body.kind === "sit") filters.kind = body.kind;

  try {
    const rows = (await sql`SELECT p.dish_name, p.rating, p.rating_kind, p.text, p.restaurant, p.restaurant_id
      FROM posts p WHERE p.user_id = ${user.id} ORDER BY p.created_at`) as {
      dish_name: string | null;
      rating: number | string | null;
      rating_kind: string | null;
      text: string | null;
      restaurant: string | null;
      restaurant_id: string | null;
    }[];
    let next =
      (await getTryNextFor(
        user.id,
        rows.map((r) => ({
          restaurant: r.restaurant,
          restaurantId: r.restaurant_id,
          dishName: r.dish_name,
          text: r.text,
          rating: r.rating == null ? null : Number(r.rating),
          ratingKind: r.rating_kind,
        })),
        filters,
      )) ?? [];
    /* Picks carry only the restaurant's name; link them as /api/account/flavor-wheel does (first listed row by
       sort_order), since the Discover cards draw only picks they can match to a restaurant. */
    try {
      const names = [...new Set(next.map((d) => d.spot.trim().toLowerCase()))];
      /* With a distance filter on, a chain links to its branch nearest the person, not its first branch. */
      const la = filters.near?.lat ?? 0, lo = filters.near?.lng ?? 0, near = filters.near ? 1 : 0;
      const found = (await sql`SELECT DISTINCT ON (lower(name)) id, lower(name) n FROM restaurants
        WHERE listed AND market = 'sd' AND lower(name) = ANY(${names})
        ORDER BY lower(name), ${near}::int * (power(lat - ${la}::float8, 2) + power(lng - ${lo}::float8, 2)) NULLS LAST, sort_order, id`) as { id: string; n: string }[];
      const byName = new Map(found.map((r) => [r.n, r.id]));
      next = next.map((d) => ({ ...d, restaurantId: d.restaurantId ?? byName.get(d.spot.trim().toLowerCase()) }));
    } catch {
      // Cards that cannot be linked are skipped on Discover.
    }
    /* Dish photos, as on the unfiltered cards: a photo of that dish when someone posted one, never the cover. */
    let photos = new Map<string, string>();
    try {
      photos = await getPlatePhotos(next.map((d) => d.restaurantId).filter((x): x is string => !!x));
    } catch {
      // Cards draw their tone blocks.
    }
    return NextResponse.json({
      next: next.map((d) => ({ ...d, photo: d.restaurantId ? (photos.get(`${d.restaurantId}|${nameKey(d.dish)}`) ?? null) : null })),
    });
  } catch {
    return NextResponse.json({ next: [] });
  }
}
