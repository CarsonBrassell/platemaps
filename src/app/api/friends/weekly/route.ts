import { NextResponse } from "next/server";
import { getFriendsWeekly } from "@/lib/db";
import { isLeaderboardNudgeUser } from "@/lib/forMeGate";
import { getCurrentUser } from "@/lib/session";
import { previousWeekStart, weekEnd, weekStart } from "@/lib/weekWindow";

/**
 * Friends' Plate Points for this calendar week and last, Monday 00:00 to
 * Sunday 23:59:59 America/Los_Angeles (lib/weekWindow.ts).
 *
 * Behind lib/forMeGate.ts' leaderboard-nudge gate, checked on the session's
 * own id: anyone else, signed in or out, gets `{ enabled: false }` and
 * nothing is queried, so the endpoint tells a stranger nothing and costs no
 * database work. Never cached (private, and the standings move with every
 * vote).
 *
 * `people` holds the viewer and each friend with `thisWeek` and `lastWeek`
 * points; ranking is the client's, the same way the all-time board ranks.
 * `weekStart`/`weekEnd` bound this week (end exclusive: the reset instant),
 * `lastWeekStart` opens last week, and `now` is the server's clock. No count
 * of friends is returned as a field, and none may be rendered from this.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !isLeaderboardNudgeUser(user.id)) {
    return NextResponse.json({ enabled: false });
  }

  const now = new Date();
  const thisStart = weekStart(now);
  const lastStart = previousWeekStart(now);
  const { people } = await getFriendsWeekly(user.id, { lastStart, thisStart });

  return NextResponse.json(
    {
      enabled: true,
      you: user.id,
      now: now.toISOString(),
      weekStart: thisStart.toISOString(),
      weekEnd: weekEnd(now).toISOString(),
      lastWeekStart: lastStart.toISOString(),
      people,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
