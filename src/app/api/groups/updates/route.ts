import { NextResponse } from "next/server";
import { groupsUser } from "@/lib/groups";
import { groupUpdatesFor } from "@/lib/groupUpdates";

/**
 * What the Friends-tab bubble can say about my groups: invites, a round that
 * started or ended, a challenge a groupmate finished, and the standings the
 * client compares to find "passed you". Same gate as every group route:
 * anyone else gets `{ enabled: false }` and nothing is queried. Read only.
 */
export async function GET() {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const { updates, standings } = await groupUpdatesFor(user.id);
  return NextResponse.json({ enabled: true, you: user.id, updates, standings }, { headers: { "Cache-Control": "private, no-store" } });
}
