import { NextResponse } from "next/server";
import { AX } from "@/lib/tryNext";
import { getCurrentUser } from "@/lib/session";
import { flavorPicksFor } from "@/lib/flavorPicks";

/**
 * Discover's flavor row. Read-only, takes no user id (the caller is the session), and signed-in only: it answers
 * 401 to a visitor with no session. The candidate logic and its rules live in lib/flavorPicks.ts.
 */
const MAX_FLAVORS = 8;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("day") ?? "") ? (url.searchParams.get("day") as string) : new Date().toISOString().slice(0, 10);
  const flavors = (url.searchParams.get("flavors") ?? "").split(",").filter((k) => AX.includes(k)).slice(0, MAX_FLAVORS);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const has = url.searchParams.has("lat") && Number.isFinite(lat) && Number.isFinite(lng);
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    return NextResponse.json({ picks: await flavorPicksFor({ flavors, day, who: user.id, lat, lng, has }) });
  } catch {
    return NextResponse.json({ picks: [] });
  }
}
