import { NextResponse } from "next/server";
import { createGroup, groupsUser, listGroups } from "@/lib/groups";
import { unreadFor } from "@/lib/groupChat";
import { limitOrReject } from "@/lib/rateLimit";

/**
 * Group Challenges: my groups and pending invites (GET), start a group (POST).
 * Calvin only, like /api/friends/weekly: anyone else gets `{ enabled: false }`
 * and nothing is queried.
 */
export async function GET() {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const { groups, invites } = await listGroups(user.id);
  const chat = await unreadFor(user.id, groups.map((g) => g.id));
  for (const g of groups) g.chat = chat.get(g.id) ?? { unread: 0, latest: null };
  return NextResponse.json({ enabled: true, groups, invites }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:create", key: user.id, max: 20, windowMinutes: 60 });
  if (limited) return limited;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const res = await createGroup(user.id, (body ?? {}) as Record<string, unknown>);
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: 400 });
  return NextResponse.json({ enabled: true, id: res.id });
}
