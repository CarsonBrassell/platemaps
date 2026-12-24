import { NextResponse } from "next/server";
import { restaurantIdsServing } from "@/lib/db";
import { clientIp } from "@/lib/loginThrottle";
import { parseMarket } from "@/lib/market";
import { sqlWord } from "@/lib/platelySearch";
import { limitOrReject } from "@/lib/rateLimit";
import { getCurrentUser } from "@/lib/session";

/**
 * Who, anywhere in the city the app is showing, has these foods on the menu. Ask Platey carries only the nearest menus on the phone, so
 * when those do not turn up enough places this says which others are worth loading.
 *
 * A shortlist, not an answer: the client runs its own exact matching on the menus it then loads, so "does this place
 * serve it" is still decided in one place. No position is sent here; the client sorts by distance itself. No model call.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const limited = await limitOrReject({ scope: "plately-farther:ip", key: clientIp(req), max: 60, windowMinutes: 10 });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const { words } = (body ?? {}) as { words?: unknown };
  // A word may only be letters, digits, spaces, ', & and -, so nothing typed can become a pattern of its own.
  const patterns = (Array.isArray(words) ? words.slice(0, 20) : []).filter((w): w is string => typeof w === "string" && /^\p{L}[\p{L}0-9' &-]{1,28}$/u.test(w)).map(sqlWord);
  if (!patterns.length) return NextResponse.json({ ids: [] });
  return NextResponse.json({ ids: await restaurantIdsServing(patterns, parseMarket(new URL(req.url).searchParams.get("market"))) });
}
