import { NextResponse } from "next/server";
import { getTopPlates } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

/** A plate needs this many ratings before Discover will recommend it. */
const MIN_RATINGS = 2;
const LIMIT = 40;

/**
 * The best-rated plates in the app (PlateMaps ratings only, never Yelp or
 * Google), for Discover's "What we recommend". Read-only, signed-in only like
 * the rest of Discover. The client joins each plate to its restaurant, orders
 * ties by distance and shows the first few.
 */
export async function GET() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const plates = await getTopPlates(MIN_RATINGS, LIMIT);
    return NextResponse.json({ plates, minRatings: MIN_RATINGS });
  } catch {
    return NextResponse.json({ plates: [], minRatings: MIN_RATINGS });
  }
}
