import { getBestPlatesFor, getTopPlates } from "@/lib/db";

/** A plate needs this many ratings before the ranking will recommend it. */
export const MIN_RATINGS = 2;
const LIMIT = 40;
/**
 * Editorial picks, for everyone, wherever they are. They lead the row in this order, each with its own single
 * best-rated plate. Marisi, C Level, Sushi One N Half. Everything else is the normal ranking, one per restaurant
 * and brand. EXCLUDED places never appear (Corner Thai Kitchen was swapped out for Sushi One N Half).
 */
const PINNED = ["4401", "191", "10981"];
const EXCLUDED = new Set(["7230"]);

export type RecommendedPlate = { restaurantId: string; dishName: string; average: number; ratings: number; photo: string | null };

/** The recommend row in display order: the pinned picks, then the ranking (one plate per restaurant and brand). */
export async function recommendedPlates(): Promise<RecommendedPlate[]> {
  const [ranked, pinnedPlates] = await Promise.all([getTopPlates(MIN_RATINGS, LIMIT), getBestPlatesFor(PINNED)]);
  const pinned = PINNED.flatMap((id) => {
    const p = pinnedPlates.get(id);
    return p ? [{ restaurantId: id, ...p }] : [];
  });
  return [...pinned, ...ranked.filter((p) => !PINNED.includes(p.restaurantId) && !EXCLUDED.has(p.restaurantId))];
}
