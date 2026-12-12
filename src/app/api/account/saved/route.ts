import { NextResponse } from "next/server";
import { getSavedFor, getSavedRestaurantIds, setRestaurantSaved } from "@/lib/db";
import { isForMeUser } from "@/lib/forMeGate";
import { limitOrReject } from "@/lib/rateLimit";
import { getCurrentUser } from "@/lib/session";

/**
 * The caller's own Saved list (posts, Try next dishes, restaurants) and the restaurant bookmark.
 *
 * For me accounts only (lib/forMeGate.ts); everyone else gets the same 404 an unknown route would. Takes no
 * user id and must never grow one: the Saved list is private, and the only list it can read is the session's.
 *
 * GET            -> { items }            the whole list, newest first
 * GET ?ids=1     -> { restaurantIds }    just the saved restaurants (the restaurant page's bookmark)
 * POST { restaurantId, saved: boolean }  -> { saved }   save or unsave a restaurant
 * Saving a feed post stays on /api/posts/[id]/save; Try next dishes go through /api/account/try-next.
 */
const NO_STORE = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

async function gated() {
  const user = await getCurrentUser();
  if (!user) return { res: json({ error: "Sign in." }, 401) };
  if (!isForMeUser(user.id)) return { res: json({ error: "Not found." }, 404) };
  return { user };
}

export async function GET(req: Request) {
  const g = await gated();
  if (!g.user) return g.res;
  if (new URL(req.url).searchParams.get("ids") === "1") {
    return json({ restaurantIds: await getSavedRestaurantIds(g.user.id) });
  }
  try {
    return json({ items: await getSavedFor(g.user.id) });
  } catch {
    return json({ error: "Could not load saved." }, 500);
  }
}

export async function POST(req: Request) {
  const g = await gated();
  if (!g.user) return g.res;
  const limited = await limitOrReject({ scope: "saved:user", key: g.user.id, max: 120, windowMinutes: 15 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { restaurantId?: unknown; saved?: unknown } | null;
  const id = typeof body?.restaurantId === "string" ? body.restaurantId : "";
  if (!id || id.length > 80 || typeof body?.saved !== "boolean") return json({ error: "Bad request." }, 400);
  try {
    if (!(await setRestaurantSaved(g.user.id, id, body.saved))) return json({ error: "Restaurant not found." }, 404);
  } catch {
    return json({ error: "Could not update saved." }, 500);
  }
  return json({ saved: body.saved });
}
