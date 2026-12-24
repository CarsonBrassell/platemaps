import { NextRequest, NextResponse } from "next/server";
import { cachedJson } from "@/lib/httpCache";
import { clientIp } from "@/lib/loginThrottle";
import { limitOrReject } from "@/lib/rateLimit";
import { getRestaurantPageData } from "@/lib/restaurantPage";

/**
 * Everything the restaurant page shows, as JSON: what `PlaceSheet` needs to
 * open that page as a pop-up over a map instead of navigating to it.
 *
 * The same cached bundle both pages render from, so the pop-up cannot say
 * something the page does not. Public and viewer-independent, like the pages.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{1,64}$/.test(id)) return NextResponse.json({ error: "No such restaurant." }, { status: 404 });

  const limited = await limitOrReject({ scope: "restaurant-detail:ip", key: clientIp(req), max: 300, windowMinutes: 10 });
  if (limited) return limited;

  const data = await getRestaurantPageData(id);
  if (!data.restaurant) return NextResponse.json({ error: "No such restaurant." }, { status: 404 });
  return cachedJson(req, data);
}
