import { NextResponse } from "next/server";
import { setTryNextReaction, type SavedCard } from "@/lib/db";
import { isForMeUser } from "@/lib/forMeGate";
import { limitOrReject } from "@/lib/rateLimit";
import { getCurrentUser } from "@/lib/session";

/**
 * A reaction to a Try next card: Looks good ("want", saved to Saved, +0.4 in the ranking), Not for me
 * ("pass", the dish never returns, -0.6), or "clear" to undo either. See getTryNextFor in lib/db.ts.
 *
 * Body: { dish, spot, reaction, card? }. `card` (flavors, from, restaurantId) is what the Saved tile
 * draws from; it is only kept for "want" and only ever read back by the same person.
 * For me accounts only; takes no user id.
 */
const NO_STORE = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

const str = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in." }, 401);
  if (!isForMeUser(user.id)) return json({ error: "Not found." }, 404);
  const limited = await limitOrReject({ scope: "trynext:user", key: user.id, max: 200, windowMinutes: 15 });
  if (limited) return limited;

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const dish = str(b?.dish, 200);
  const spot = str(b?.spot, 200);
  const reaction = b?.reaction;
  if (!dish || !spot || (reaction !== "want" && reaction !== "pass" && reaction !== "clear")) {
    return json({ error: "Bad request." }, 400);
  }
  let card: SavedCard | null = null;
  if (reaction === "want") {
    const c = (b?.card ?? {}) as Record<string, unknown>;
    const flavors = Array.isArray(c.flavors) ? c.flavors.map((f) => str(f, 40)).filter((f): f is string => !!f).slice(0, 2) : [];
    const from = Array.isArray(c.from) && c.from.length === 2 ? [str(c.from[0], 60), str(c.from[1], 120)] : null;
    card = {
      flavors,
      from: from && from[0] && from[1] ? [from[0], from[1]] : null,
      restaurantId: str(c.restaurantId, 80),
    };
  }
  try {
    if (!(await setTryNextReaction(user.id, dish, spot, reaction, card))) return json({ error: "Dish not found." }, 404);
  } catch {
    return json({ error: "Could not save that." }, 500);
  }
  return json({ ok: true });
}
