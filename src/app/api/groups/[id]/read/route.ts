import { NextResponse } from "next/server";
import { groupsUser, isJoined } from "@/lib/groups";
import { markRead } from "@/lib/groupChat";
import { limitOrReject } from "@/lib/rateLimit";

/** Marks the chat read up to now for the caller. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:chat-read", key: user.id, max: 600, windowMinutes: 60 });
  if (limited) return limited;
  const { id } = await params;
  if (!(await isJoined(id, user.id))) return NextResponse.json({ enabled: true, error: "Not found." }, { status: 404 });
  await markRead(id, user.id);
  return NextResponse.json({ enabled: true, ok: true });
}
