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
        <h2 className="font-display text-[26px] font-bold tracking-tight text-zinc-900">Groups</h2>
        <Link
          href={to("/m/groups/new")}
          className={`flex min-h-11 items-center rounded-full bg-pm-orange px-4 font-mono text-[11px] font-bold text-[#F7F4EC] shadow-[0_2px_0_#8f3f14] transition-transform active:scale-[0.97] ${FOCUS}`}
        >
          + New group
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
            className={`min-h-11 rounded-full bg-pm-orange px-4 text-[13px] font-bold text-[#F7F4EC] shadow-[0_3px_0_#8f3f14] disabled:opacity-60 ${FOCUS}`}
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
        const first = g.yourRank === 1;
        const unread = g.chat?.unread ?? 0;
        const latest = g.chat?.latest;
        return (
          <Link key={g.id} href={to(`/m/groups/${g.id}`)} className={`mb-[9px] block rounded-[18px] bg-white p-3 ${unread > 0 ? "ring-2 ring-pm-orange" : ""} ${FOCUS}`}>
            <span className="flex items-center justify-between gap-2">
              <span className="font-display min-w-0 flex-1 truncate text-[18px] font-semibold leading-[1.15] tracking-tight text-zinc-900">{g.name}</span>
              <span className={`whitespace-nowrap rounded-full px-[9px] py-1 font-mono text-[11px] font-bold ${over || lobby ? "bg-pm-grey-tint text-pm-grey-text" : "bg-pm-orange-tint text-pm-orange-text"}`}>
                {lobby ? "Not started" : over ? "Round over" : timeLeft(g.endsAt, new Date().toISOString())}
              </span>
            </span>
            <span className="mb-2 mt-[9px] flex items-center justify-between">
              <BubbleStack people={g.members} youId={account?.id} />
              {!lobby && g.yourRank && (
                <span className={`whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[11px] font-bold text-[#F7F4EC] ${first ? "bg-pm-orange" : "bg-pm-charcoal"}`}>
                  You&apos;re {ordinal(g.yourRank)}
                </span>
              )}
            </span>
            {g.stakeLine && <span className="mb-[7px] block font-mono text-[10.5px] leading-[1.35] text-pm-grey-text">&#127869; {g.stakeLine}</span>}
            {!lobby && g.yourDone > 0 && (
              <span className="block font-mono text-[10.5px] font-semibold text-pm-grey-text">
                {g.yourDone} {g.yourDone === 1 ? "challenge" : "challenges"} done
              </span>
            )}
            {latest && (
              <span className="mt-[9px] flex items-center gap-2 border-t border-pm-grey-tint pt-[9px]">
                {unread > 0 && <span className="h-[9px] w-[9px] shrink-0 rounded-full bg-pm-orange" aria-hidden="true" />}
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full px-[9px] py-[3px] font-mono text-[10.5px] font-bold ${unread > 0 ? "bg-pm-orange text-white" : "bg-pm-grey-tint text-pm-grey-text"}`}
                >
                  {unread === 0 ? "No new" : unread === 1 ? "1 new message" : `${unread} new messages`}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-pm-grey-text">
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
              </span>
            )}
          </Link>
        );
      })}
    </section>
  );
}
