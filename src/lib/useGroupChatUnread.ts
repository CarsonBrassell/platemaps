"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useLeaderboardNudgeAccess } from "@/lib/auth";

/** Raised by the chat once it has marked a group read, so the nav dot and Friends cards refresh at once. */
export const GROUP_CHAT_READ_EVENT = "pm:group-chat-read";

/**
 * Total unread group chat messages, for the dot on the Friends item in the
 * bottom nav. Gated like the rest of Group Challenges: for anyone who is not on
 * the leaderboard-nudge list this does nothing at all (no request, always 0),
 * and /api/groups/unread answers `{ enabled: false }` to them regardless.
 */
export function useGroupChatUnread(): number {
  const access = useLeaderboardNudgeAccess();
  const pathname = usePathname();
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!access) return;
    let dead = false;
    const load = () => {
      if (document.hidden) return;
      fetch("/api/groups/unread", { cache: "no-store" })
        .then((r) => r.json())
        .then((j: { enabled?: boolean; total?: number }) => {
          if (!dead && j?.enabled) setTotal(j.total ?? 0);
        })
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 20_000);
    window.addEventListener(GROUP_CHAT_READ_EVENT, load);
    document.addEventListener("visibilitychange", load);
    return () => {
      dead = true;
      clearInterval(t);
      window.removeEventListener(GROUP_CHAT_READ_EVENT, load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [access, pathname]);

  return access ? total : 0;
}
