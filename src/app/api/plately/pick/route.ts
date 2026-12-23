import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { countHits, limitOrReject, recordHits } from "@/lib/rateLimit";
import { clientIpBucket } from "@/lib/loginThrottle";
import { isCrossSiteRequest } from "@/lib/originCheck";
import { contactsTier } from "@/lib/contactIdentifiers";
import { getDishesByRestaurant } from "@/lib/db";
import { sql } from "@/lib/sqlClient";
import { PICK_UNITS, pickWithHaiku, type ShortPlace } from "@/lib/platelyPick";

/**
 * Ask Plately, second look: Haiku chooses the best 5 from a short list. Built exactly like `/api/plately/parse`
 * (kill switch, same-origin, signed in, failClosed limits, breaker) and it shares that route's app-wide counters, so
 * the dollar ceiling is one number. A pick counts as PICK_UNITS on those counters, because it reads about three times
 * the tokens: one question is a parse (1) plus a pick (3) = 4 units, so the same daily ceiling now allows a quarter as
 * many questions rather than a bigger bill.
 *
 * The client sends only ids, a distance and a score for at most 12 places it already kept inside the person's mile
 * limit. Names, cuisines and dishes are read from the database here, so no client text but the craving enters the
 * prompt. The model can only return ids from that list; a refused or failed call is a 503 and the client falls back to
 * its own ranking.
 */
const PER_PERSON_DAILY = 10;
const DAILY_LIMIT = Math.max(1, Math.min(5000, Number(process.env.PLATELY_DAILY_LIMIT) || 1000));
const HOURLY_LIMIT = Math.max(1, Math.ceil(DAILY_LIMIT / 6));
const STARTER_POOL = Math.max(1, Math.round(DAILY_LIMIT / 10));
const PER_NETWORK_DAILY = 30;
const MAX_BODY = 2048;
const MAX_PLACES = 12;
const TRIP_SCOPE = "plately:tripped";
const TRIP_WINDOW = 29 * 1440;

const unavailable = (status: number) => NextResponse.json({ code: "unavailable" }, { status });
const enabled = () => !!process.env.ANTHROPIC_API_KEY && process.env.PLATELY_AI_DISABLED !== "1";

async function tripped(): Promise<boolean> {
  try { return (await countHits(TRIP_SCOPE, "all", TRIP_WINDOW)) > 0; } catch { return true; }
}

export async function POST(req: Request) {
  if (!enabled() || (await tripped())) return unavailable(404);
  if (isCrossSiteRequest(req)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return unavailable(401);

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) return NextResponse.json({ error: "Bad request." }, { status: 413 });
  let raw = "";
  try { raw = await req.text(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Bad request." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }
  const b = body as { text?: unknown; places?: unknown };
  const text = typeof b.text === "string" ? b.text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (text.length < 2 || text.length > 120 || !/\p{L}/u.test(text)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const sent = (Array.isArray(b.places) ? b.places : []).slice(0, MAX_PLACES).flatMap((p) => {
    const q = p as { id?: unknown; mi?: unknown; plate?: unknown };
    if (typeof q.id !== "string" || !/^[A-Za-z0-9:_./-]{1,80}$/.test(q.id)) return [];
    const mi = Number(q.mi), plate = q.plate == null ? null : Number(q.plate);
    return [{ id: q.id, mi: Number.isFinite(mi) ? Math.min(60, Math.max(0, mi)) : 0, plate: plate !== null && Number.isFinite(plate) ? Math.min(100, Math.max(0, Math.round(plate))) : null }];
  });
  if (sent.length < 2) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  // Room for the whole weight before anything is recorded: a pick that would push the app past its ceiling is refused.
  try {
    const [day, hour] = await Promise.all([countHits("plately:global:day", "all", 1440), countHits("plately:global:hour", "all", 60)]);
    if (day + PICK_UNITS > DAILY_LIMIT || hour + PICK_UNITS > HOURLY_LIMIT) return NextResponse.json({ code: "limit" }, { status: 429 });
  } catch { return unavailable(503); }
  const starter = contactsTier(user) === "starter";
  const limited = await limitOrReject(
    [
      { scope: "plately:pick:user:day", key: user.id, max: PER_PERSON_DAILY, windowMinutes: 1440 },
      { scope: "plately:ip:day", key: clientIpBucket(req), max: PER_NETWORK_DAILY * 2, windowMinutes: 1440 },
      { scope: "plately:global:hour", key: "all", max: HOURLY_LIMIT, windowMinutes: 60 },
      { scope: "plately:global:day", key: "all", max: DAILY_LIMIT, windowMinutes: 1440 },
      ...(starter ? [{ scope: "plately:starter:day", key: "all", max: STARTER_POOL, windowMinutes: 1440 }] : []),
    ],
    { failClosed: true },
  );
  if (limited) return limited;
  try {
    // The rest of the weight (one unit was recorded above on each shared counter).
    await recordHits("plately:global:hour", "all", PICK_UNITS - 1);
    await recordHits("plately:global:day", "all", PICK_UNITS - 1);
    if (starter) await recordHits("plately:starter:day", "all", PICK_UNITS - 1);
  } catch { return unavailable(503); }

  // The list is built here, from the database. A client id that is not a listed restaurant simply drops out.
  const ids = sent.map((p) => p.id);
  let places: ShortPlace[] = [];
  try {
    const rows = (await sql`SELECT id, name, cuisine FROM restaurants WHERE id = ANY(${ids}) AND listed AND hold_reason IS NULL`) as { id: string; name: string; cuisine: string | null }[];
    const menus = await getDishesByRestaurant(ids);
    const words = text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
    const meta = new Map(sent.map((p) => [p.id, p]));
    const addOn = /\b(upgrade|add[- ]?ons?|extras?|substitut\w*|side of|catering|party|trays?)\b/i;
    places = rows.map((r) => {
      const dishes = (menus[r.id] ?? []).filter((d) => d.name && !addOn.test(d.name));
      const hit = (n: string) => words.some((w) => n.toLowerCase().includes(w));
      const chosen = [...dishes.filter((d) => hit(d.name)), ...dishes.filter((d) => !hit(d.name))].slice(0, 6);
      const m = meta.get(r.id)!;
      return { id: r.id, name: r.name, cuisine: r.cuisine ?? "Restaurant", plate: m.plate, mi: m.mi, dishes: chosen.map((d) => ({ name: d.name, price: Number.isFinite(Number(String(d.price ?? "").replace(/[^0-9.]/g, ""))) && String(d.price ?? "").match(/\d/) ? Number(String(d.price).replace(/[^0-9.]/g, "")) : null })) };
    });
  } catch {
    return unavailable(503);
  }
  const picks = await pickWithHaiku(text, places);
  if (!picks) return unavailable(503);
  return NextResponse.json({ picks });
}
