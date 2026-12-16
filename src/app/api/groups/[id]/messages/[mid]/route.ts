import { NextResponse } from "next/server";
import { groupsUser } from "@/lib/groups";
import { deleteMessage } from "@/lib/groupChat";
import { limitOrReject } from "@/lib/rateLimit";

/** Delete my own message. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; mid: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:chat-delete", key: user.id, max: 60, windowMinutes: 60 });
  if (limited) return limited;
  const { id, mid } = await params;
  const res = await deleteMessage(id, mid, user.id);
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: res.status });
  return NextResponse.json({ enabled: true, ok: true });
}
