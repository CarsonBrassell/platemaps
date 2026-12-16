import { NextResponse } from "next/server";
import { groupsUser } from "@/lib/groups";
import { setIn } from "@/lib/groupChat";
import { limitOrReject } from "@/lib/rateLimit";

/** I'm in (`{ in: true }`) or I'm out (`{ in: false }`) on a suggested spot. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; mid: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:chat-in", key: user.id, max: 120, windowMinutes: 60 });
  if (limited) return limited;
  const { id, mid } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const on = (body as { in?: unknown } | null)?.in !== false;
  const res = await setIn(id, mid, user.id, on);
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: res.status });
  return NextResponse.json({ enabled: true, ok: true });
}
