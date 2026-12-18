import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createShoot, getShootBoard, isTeamMember } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";
import { isShootDay } from "@/lib/shootSlots";

/**
 * The content-shoot board, team only.
 *
 * Anyone not on the team gets a 404, not a 403: the feature is not announced
 * to people it is not for. `is_team` is also applied inside every query this
 * calls (see the scheduler section of lib/db.ts), so this check is the first
 * gate rather than the only one.
 */

async function teamCaller() {
  const user = await getCurrentUser();
  if (!user || !(await isTeamMember(user.id))) return null;
  return user;
}

const notFound = () => NextResponse.json({ error: "Not found." }, { status: 404 });

export async function GET() {
  const user = await teamCaller();
  if (!user) return notFound();
  return NextResponse.json(await getShootBoard(user.id));
}

/** Adds a shoot: a title, who is needed, and optionally a due date and length. */
export async function POST(req: Request) {
  const user = await teamCaller();
  if (!user) return notFound();

  const limited = await limitOrReject({ scope: "shoots:create", key: user.id, max: 20, windowMinutes: 60 });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const { title, peopleIds, dueDate, lengthMin, ideaRef } = (body ?? {}) as Record<string, unknown>;

  const cleanTitle = typeof title === "string" ? title.trim().slice(0, 120) : "";
  if (!cleanTitle) return NextResponse.json({ error: "Give the shoot a name." }, { status: 400 });

  const people = Array.isArray(peopleIds)
    ? [...new Set(peopleIds.filter((p): p is string => typeof p === "string" && p.length > 0 && p.length < 100))].slice(0, 12)
    : [];
  if (people.length === 0) return NextResponse.json({ error: "Pick who's needed." }, { status: 400 });

  const due = isShootDay(dueDate) ? dueDate : null;
  const length =
    typeof lengthMin === "number" && Number.isInteger(lengthMin) && lengthMin >= 15 && lengthMin <= 600 ? lengthMin : 90;
  const idea = typeof ideaRef === "string" && ideaRef.length <= 64 ? ideaRef : null;

  const added = await createShoot({
    id: `s_${randomUUID().slice(0, 8)}`,
    title: cleanTitle,
    ideaRef: idea,
    dueDate: due,
    lengthMin: length,
    peopleIds: people,
    createdBy: user.id,
  });
  if (added === 0) return NextResponse.json({ error: "None of those people are on the team." }, { status: 400 });

  return NextResponse.json(await getShootBoard(user.id));
}
