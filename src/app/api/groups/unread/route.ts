import { NextResponse } from "next/server";
import { groupsUser } from "@/lib/groups";
import { myGroupIds, unreadFor } from "@/lib/groupChat";

/**
 * Unread chat across all of my groups, for the dot on the Friends tab and the
 * count on the Chat segment. Same gate as every group route: anyone else gets
 * `{ enabled: false }` and nothing is queried.
 */
export async function GET() {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const ids = await myGroupIds(user.id);
  const sums = await unreadFor(user.id, ids);
  const groups: Record<string, number> = {};
  let total = 0;
  for (const [id, s] of sums) {
    groups[id] = s.unread;
    total += s.unread;
  }
  return NextResponse.json({ enabled: true, total, groups }, { headers: { "Cache-Control": "private, no-store" } });
}
