import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { MIN_RATINGS, recommendedPlates } from "@/lib/recommendedPlates";
import { parseMarket } from "@/lib/market";

/**
 * The plates behind Discover's "What we recommend" (PlateMaps ratings only, never Yelp or Google). Read-only,
 * signed-in only like the rest of Discover. Already in display order (editorial picks first, then the ranking, see
 * lib/recommendedPlates.ts); the client joins each plate to its restaurant and shows the first 10.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    return NextResponse.json({ plates: await recommendedPlates(parseMarket(new URL(req.url).searchParams.get("market"))), minRatings: MIN_RATINGS });
  } catch {
    return NextResponse.json({ plates: [], minRatings: MIN_RATINGS });
  }
}
