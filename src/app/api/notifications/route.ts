import { NextResponse } from "next/server";
import {
  getActivityForAuthor,
  getNotificationReads,
  getNotificationsSeenAt,
  getPendingFriendRequests,
} from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

/**
 * The notification center's feed: other people's comments, hearts and
 * upvotes on the caller's plates, plus incoming friend requests,
 * the caller's "mark all read" floor (`seenAt`) and per-row read times
 * (`reads`, row key → ISO), which lib/notifications.ts turns into unread.
 *
 * Like /api/account/activity there is no `userId` parameter — only the
 * session's own id goes down, which keeps hearts author-only. Upvoters are
 * named — they are public anyway (see getPostUpvoters). Signed out returns an empty center, not a 401.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ activity: [], requests: [], seenAt: null, reads: {} });

  const [activity, pending, seenAt, reads] = await Promise.all([
    getActivityForAuthor(user.id, 50),
    getPendingFriendRequests(user.id),
    getNotificationsSeenAt(user.id),
    getNotificationReads(user.id),
  ]);
  return NextResponse.json({ activity, requests: pending.incoming, seenAt, reads });
}
