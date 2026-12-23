"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLeaderboardNudgeAccess, useAuth } from "@/lib/auth";
import type { GroupInvite, GroupListItem } from "@/lib/groupChallenges";
import { BubbleStack } from "./GroupBubbles";
import { GROUP_CHAT_READ_EVENT } from "@/lib/useGroupChatUnread";
import { getJson, postJson, timeLeft } from "./groupsClient";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const ordinal = (n: number) => {
  const v = n % 100;
  return `${n}${["th", "st", "nd", "rd"][(v - 20) % 10] ?? ["th", "st", "nd", "rd"][v] ?? "th"}`;
};

/**
 * "Groups" on the Friends tab: your groups, invites waiting on you, and the
 * New group button. Rendered only for the gated account
 * (useLeaderboardNudgeAccess); everyone else gets null and the screen is what
 * it was. The API answers `{ enabled: false }` to anyone else regardless.
 */
export function PhoneGroupsSection({ to }: { to: (href: string) => string }) {
  const access = useLeaderboardNudgeAccess();
  const { account } = useAuth();
  const [data, setData] = useState<{ groups: GroupListItem[]; invites: GroupInvite[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    getJson<{ groups: GroupListItem[]; invites: GroupInvite[] }>("/api/groups").then((j) => {
      if (j?.enabled && j.groups) setData({ groups: j.groups, invites: j.invites ?? [] });
    });
  }, []);
  useEffect(() => {
    if (access) load();
  }, [access, load]);
  // A group read elsewhere clears its badge here without a reload.
  useEffect(() => {
    if (!access) return;
    window.addEventListener(GROUP_CHAT_READ_EVENT, load);
    return () => window.removeEventListener(GROUP_CHAT_READ_EVENT, load);
  }, [access, load]);

  if (!access) return null;

  async function answer(id: string, action: "accept" | "decline") {
    setBusy(id);
    await postJson(`/api/groups/${id}`, { action });
    setBusy(null);
    load();
  }

  return (
    <section className="mx-4 mt-6" aria-label="Groups">
      <div className="flex items-center justify-between pb-2.5">
        <h2 className="font-display text-[20px] font-semibold tracking-tight text-zinc-900">Groups</h2>
        <Link
          href={to("/m/groups/new")}
          className={`flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-semibold text-pm-orange-text ${FOCUS}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          New group
        </Link>
      </div>
      {data?.invites.map((inv) => (
        <div key={inv.id} className="mb-2 flex items-center gap-2 rounded-[18px] bg-white px-3 py-2.5">
          <p className="min-w-0 flex-1">
            <span className="font-display block truncate text-[16px] font-semibold leading-tight text-zinc-900">{inv.name}</span>
            <span className="block font-mono text-[10.5px] text-pm-grey-text">{inv.invitedBy} invited you</span>
          </p>
          <button
            type="button"
            disabled={busy === inv.id}
            onClick={() => answer(inv.id, "accept")}
            className={`min-h-11 rounded-full bg-pm-orange px-4 text-[13px] font-bold text-[#F7F4EC] disabled:opacity-60 ${FOCUS}`}
          >
            Join
          </button>
          <button
            type="button"
            disabled={busy === inv.id}
            onClick={() => answer(inv.id, "decline")}
            className={`min-h-11 rounded-full bg-pm-grey-tint px-3 text-[13px] font-bold text-pm-charcoal disabled:opacity-60 ${FOCUS}`}
          >
            Decline
          </button>
        </div>
      ))}
      {data && data.groups.length === 0 && data.invites.length === 0 && (
        <p className="rounded-[18px] bg-white px-4 py-4 text-sm text-zinc-500">
          Race your friends for a week or two. Points come from your posts and challenges.
        </p>
      )}
      {data?.groups.map((g) => {
        const over = g.state === "over";
        const lobby = g.state === "lobby";
        const unread = g.chat?.unread ?? 0;
        const latest = g.chat?.latest;
        return (
          <Link key={g.id} href={to(`/m/groups/${g.id}`)} className={`mb-[9px] block rounded-[18px] bg-white px-4 pt-4 ${latest ? "" : "pb-4"} ${FOCUS}`}>
            <span className="flex items-start gap-3">
              <span className="min-w-0 flex-1">
                <span className="font-display block truncate text-[20px] font-semibold leading-[1.3] tracking-tight text-zinc-900">{g.name}</span>
                {g.stakeLine && <span className="mt-0.5 block truncate text-[13px] text-pm-grey-text">{g.stakeLine}</span>}
              </span>
              {!lobby && g.yourRank && (
                <span className="shrink-0">
                  <span className="sr-only">You&apos;re </span>
                  <span className="pm-rank-heat block pr-px font-mono text-[30px] font-bold leading-none tracking-[-0.05em]">{ordinal(g.yourRank)}</span>
                </span>
              )}
            </span>
            <span className={`mt-3 flex items-center justify-between gap-3 ${latest ? "mb-3.5" : ""}`}>
              <BubbleStack people={g.members} youId={account?.id} />
              <span className="whitespace-nowrap font-mono text-xs text-pm-grey-text">
                {lobby ? "Not started" : over ? "Round over" : timeLeft(g.endsAt, new Date().toISOString())}
              </span>
            </span>
            {latest && (
              <span className="flex min-h-[46px] items-center gap-2.5 border-t border-pm-grey-tint text-[13.5px] text-pm-grey-text">
                <span className="min-w-0 flex-1 truncate">
                  {latest.spot ? (
                    <>
                      <b className="font-bold text-pm-charcoal">{latest.name}</b> suggested {latest.text}
                    </>
                  ) : (
                    <>
                      <b className="font-bold text-pm-charcoal">{latest.name}:</b> {latest.text}
                    </>
                  )}
                </span>
                {unread > 0 && (
                  <span className="shrink-0 font-mono text-xs font-bold text-pm-orange-text">
                    {unread} new<span className="sr-only"> {unread === 1 ? "message" : "messages"}</span>
                  </span>
                )}
              </span>
            )}
          </Link>
        );
      })}
    </section>
  );
}
