import { NextResponse } from "next/server";
import { getShootCheckin, isTeamMember, saveTeamReply } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";
import { MAX_SHOOT_REPLY } from "@/lib/shootSlots";

/**
 * The in-app shoot check-in (components/mobile/PhoneShootCheckin).
 *
 * GET answers whether this person owes a reply today. Every signed-in visitor
 * may ask, because the app asks on every open; anyone who is not on the team,
 * or not on an open shoot, gets `{ due: false }` and nothing else, so the
 * answer reveals no shoot and not even that the feature exists.
 *
 * POST saves a reply in their own words ("Sat after 2 or Sun morning").
 * Nothing is parsed or booked here — Claude reads the replies on Calvin's
 * laptop and books with scripts/shoots.mjs.
 */

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ due: false, shoots: [] });
  /* Asked on every app open by everyone, so a failure here (the tables not
     migrated yet, the database briefly down) answers "nothing due" rather
     than putting a 500 behind every launch. Logged as a fixed string. */
  try {
    return NextResponse.json(await getShootCheckin(user.id), { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("shoots: check-in read failed");
    return NextResponse.json({ due: false, shoots: [] }, { headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !(await isTeamMember(user.id))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const limited = await limitOrReject({ scope: "shoots:reply", key: user.id, max: 30, windowMinutes: 60 });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const text = (body as { body?: unknown } | null)?.body;
  const clean = typeof text === "string" ? text.trim().slice(0, MAX_SHOOT_REPLY) : "";
  if (!clean) return NextResponse.json({ error: "Write when you're free." }, { status: 400 });

  await saveTeamReply(user.id, clean);
  return NextResponse.json({ ok: true });
}
