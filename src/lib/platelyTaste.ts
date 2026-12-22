import { getFlavorWheelFor } from "@/lib/db";
import { sql } from "@/lib/sqlClient";

/**
 * What the signed-in person tends to like and avoid, read off their own flavor wheel (the same wheel as "Your
 * taste", built from the plates they rated). Server-only, and only ever the session's own: no user id comes in
 * from a request. Returns null when they have no wheel yet (it needs a few rated plates), and Plately then ranks
 * exactly as it did before. The names are the wheel's own ("Spicy", "Smoky", "Sweet heat", "Cheese" ...).
 */
export type TasteSummary = { likes: string[]; dislikes: string[] };

const LIKE_SCORE = 0.2, LIKE_SURE = 1.3, DISLIKE_SCORE = -0.2, DISLIKE_SURE = -1.0;

export async function tasteOf(userId: string): Promise<TasteSummary | null> {
  try {
    const rows = (await sql`SELECT dish_name, rating, rating_kind, text, restaurant, restaurant_id
      FROM posts WHERE user_id = ${userId} ORDER BY created_at`) as {
      dish_name: string | null; rating: number | string | null; rating_kind: string | null; text: string | null; restaurant: string | null; restaurant_id: string | null;
    }[];
    const wheel = await getFlavorWheelFor(
      userId,
      rows.map((r) => ({ restaurant: r.restaurant, restaurantId: r.restaurant_id, dishName: r.dish_name, text: r.text, rating: r.rating == null ? null : Number(r.rating), ratingKind: r.rating_kind })),
    );
    if (!wheel || !wheel.wheel.length) return null;
    const likes = wheel.wheel.filter(([, s, c]) => s >= LIKE_SCORE && c >= LIKE_SURE).slice(0, 4).map(([n]) => n);
    const dislikes = wheel.wheel.filter(([, s, c]) => s <= DISLIKE_SCORE && c <= DISLIKE_SURE).slice(-3).map(([n]) => n);
    return likes.length || dislikes.length ? { likes, dislikes } : null;
  } catch {
    return null; // no taste is a valid answer; never log what they ate
  }
}
