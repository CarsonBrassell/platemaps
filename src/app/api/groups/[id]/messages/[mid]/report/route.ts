import { NextResponse } from "next/server";
import { groupsUser } from "@/lib/groups";
import { reportMessage } from "@/lib/groupChat";
import { limitOrReject } from "@/lib/rateLimit";

/**
 * Report a message in a group chat. Its own table (challenge_group_message_reports)
 * rather than content_reports, whose targets are posts, comments and people.
 * A repeat report from the same person is answered 200 like the first.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; mid: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:chat-report", key: user.id, max: 20, windowMinutes: 60 });
  if (limited) return limited;
  const { id, mid } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const { reason, note } = (body ?? {}) as { reason?: unknown; note?: unknown };
  const res = await reportMessage(id, mid, user.id, reason, note);
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: res.status });
  return NextResponse.json({ enabled: true, ok: true });
}
