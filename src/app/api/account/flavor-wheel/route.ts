import { NextResponse } from "next/server";
import { eaterTypeOf, type EaterRow } from "@/lib/eaterType";
import { getFlavorWheelFor, getPlatePhotos } from "@/lib/db";
import { nameKey } from "@/lib/brandName";
import { FLAVOR_WHEELS } from "@/lib/flavorWheelSnapshots";
import { getCurrentUser } from "@/lib/session";
import { sql } from "@/lib/sqlClient";

/**
 * The caller's own flavor wheel.
 *
 * No `userId` parameter, and there must never be one: a wheel holds what a
 * person ate, plate by plate, and the only id that can reach it is the
 * session's own. Signed out gets `wheel: null` rather than a status code, the
 * same way /api/account/activity answers.
 *
 * Every signed-in account, since 2026-11-29. The five hand-built snapshots
 * (lib/flavorWheelSnapshots.ts) are served as they are, with their Try next;
 * everyone else gets the wheel calculated from their own posts
 * (`getFlavorWheelFor` in lib/db.ts), or null until they have 5 posts.
 *
 * `eaterType` (lib/eaterType.ts) is read off that same wheel, with the caller's
 * own posts for the Explorer/Regular half.
 */
export async function GET(req: Request) {
  /* `?lite=1` (the post flash) skips Try next: it needs only the wheel and the plates. */
  const lite = new URL(req.url).searchParams.get("lite") === "1";
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ wheel: null, eaterType: null });
  let eaterType = null;
  let wheel = null;
  try {
    const rows = (await sql`SELECT p.dish_name, p.rating, p.rating_kind, p.text, p.restaurant, p.restaurant_id, r.cuisine
      FROM posts p LEFT JOIN restaurants r ON r.id = p.restaurant_id
      WHERE p.user_id = ${user.id} ORDER BY p.created_at`) as (EaterRow & {
      rating: number | string | null;
      text: string | null;
      restaurant: string | null;
      rating_kind: string | null;
    })[];
    wheel = await getFlavorWheelFor(
      user.id,
      rows.map((r) => ({
        restaurant: r.restaurant,
        restaurantId: r.restaurant_id,
        dishName: r.dish_name,
        text: r.text,
        rating: r.rating == null ? null : Number(r.rating),
        ratingKind: r.rating_kind,
      })),
      { withNext: !lite },
    );
    /* The type is read off the wheel that was just built, so the two can never disagree. */
    eaterType = eaterTypeOf(wheel?.wheel, rows);
  } catch {
    // No wheel and no type is a valid answer; the profile draws without them.
    wheel = wheel ?? FLAVOR_WHEELS[user.id] ?? null;
  }
  // Try next cards link to the restaurant (Calvin 2026-11-30). Picks carry
  // only the name, so resolve it here against listed rows; a chain with
  // several locations takes the first by sort_order, and a name that matches
  // nothing leaves the card unlinked rather than guessing.
  if (wheel && wheel.next.length) try {
    const w = wheel;
    const names = [...new Set(w.next.map((d) => d.spot.trim().toLowerCase()))];
    const rows = (await sql`SELECT DISTINCT ON (lower(name)) id, lower(name) n FROM restaurants
      WHERE listed AND market = 'sd' AND lower(name) = ANY(${names}) ORDER BY lower(name), sort_order, id`) as { id: string; n: string }[];
    const byName = new Map(rows.map((r) => [r.n, r.id]));
    wheel = { ...w, next: w.next.map((d) => ({ ...d, restaurantId: d.restaurantId ?? byName.get(d.spot.trim().toLowerCase()) })) };
  } catch {
    // Cards render unlinked.
  }
  /* Discover's "Based on your flavor profile" cards show a photo OF THAT DISH when someone posted one, never the
     restaurant's cover (same rule as the old flavor row). No photo leaves `photo` unset and the card draws its tone block. */
  if (!lite && wheel && wheel.next.some((d) => d.restaurantId)) try {
    const w = wheel;
    const photos = await getPlatePhotos(w.next.map((d) => d.restaurantId).filter((x): x is string => !!x));
    wheel = { ...w, next: w.next.map((d) => ({ ...d, photo: d.restaurantId ? (photos.get(`${d.restaurantId}|${nameKey(d.dish)}`) ?? null) : null })) };
  } catch {
    // Cards draw without photos.
  }
  return NextResponse.json({ wheel, eaterType });
}
