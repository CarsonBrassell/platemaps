import { NextResponse } from "next/server";
import { groupsUser, skipCard } from "@/lib/groups";
import { limitOrReject } from "@/lib/rateLimit";

/** Skips the card in one slot (Easy, Medium or Hard). Calvin only; the group's members only. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:skip", key: user.id, max: 30, windowMinutes: 60 });
  if (limited) return limited;
  const { id } = await params;
  let body: { tier?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const res = await skipCard(user.id, id, body?.tier);
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: res.status });
  return NextResponse.json({ enabled: true, ok: true });
}
