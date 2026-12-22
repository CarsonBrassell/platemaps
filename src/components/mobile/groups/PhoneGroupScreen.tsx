"use client";

import { BACK_CLASS, BackMark } from "@/components/BackMark";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLeaderboardNudgeAccess, useAuth } from "@/lib/auth";
import { GlassSwitch } from "@/components/mobile/GlassSwitch";
import { TIER_LABEL, type GroupFeedPost, type GroupMemberView, type GroupView, type SlotView } from "@/lib/groupChallenges";
import { Bubble, BubbleLink, BubbleStack, PersonLink } from "./GroupBubbles";
import { GroupChat } from "./GroupChat";
import { GroupOptions } from "./GroupOptions";
import { GroupPeople } from "./GroupPeople";
import { getJson, postJson, timeLeft, type GroupResponse } from "./groupsClient";
import { LENGTHS } from "@/lib/groupChallenges";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const first = (n: string) => n.split(" ")[0];
const ordinal = (n: number) => {
  const v = n % 100;
  return `${n}${["th", "st", "nd", "rd"][(v - 20) % 10] ?? ["th", "st", "nd", "rd"][v] ?? "th"}`;
};
type Tab = "challenges" | "feed" | "chat";

function ago(iso: string, nowIso: string): string {
  const mins = Math.max(0, Math.round((new Date(nowIso).getTime() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "Yesterday" : `${d} days ago`;
}

const FALLBACK_COLORS = ["#c9591f", "#6e838a", "#7d8a6e", "#a08457", "#9c8065", "#877867"];
const hashColor = (s: string) => FALLBACK_COLORS[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % FALLBACK_COLORS.length];

/** "Everyone else" row: a bubble stack and the points range. Shared by the live and round-over screens. */
function EveryoneElse({ people, youId }: { people: GroupMemberView[]; youId?: string }) {
  if (people.length === 0) return null;
  const hi = people[0].points;
  const lo = people[people.length - 1].points;
  return (
    <div className="mt-3 flex items-center justify-between rounded-2xl bg-white px-3 py-2">
      <BubbleStack people={people} size={28} youId={youId} link />
      <span className="text-right font-mono text-[10.5px] leading-[1.35] text-pm-grey-text">
        Everyone else
        <br />
        {hi === lo ? `${hi} points` : `${hi} down to ${lo} points`}
      </span>
    </div>
  );
}

function Podium({ members, youId }: { members: GroupMemberView[]; youId?: string }) {
  const top = members.slice(0, 3);
  // 2nd, 1st, 3rd left to right. Everything is in normal flow, so the row below can never overlap a pedestal.
  const order = [top[1], top[0], top[2]].filter(Boolean) as GroupMemberView[];
  return (
    <div className="mb-1 mt-1 flex items-end justify-center gap-2">
      {order.map((m) => {
        const r = top.indexOf(m) + 1;
        return (
          <div key={m.id} className="flex w-[104px] min-w-0 flex-col items-center text-center">
            <Link href={`/m/u/${m.id}`} className={`flex min-h-11 w-full min-w-0 flex-col items-center rounded-xl ${FOCUS}`}>
              <Bubble who={m} size={r === 1 ? 54 : r === 2 ? 44 : 40} you={m.id === youId} />
              <span className="font-display mt-[5px] block w-full truncate text-sm font-semibold text-zinc-900">{m.id === youId ? "You" : first(m.name)}</span>
            </Link>
            <p className="mb-[5px] font-mono text-[11px] font-bold text-pm-orange-text">{m.points} points</p>
            <div
              className={`font-display flex w-full items-start justify-center rounded-t-xl pt-1.5 text-xl font-extrabold ${r === 1 ? "bg-pm-orange-tint text-pm-orange-text" : "bg-pm-grey-tint text-pm-grey-text"}`}
              style={{ height: r === 1 ? 50 : r === 2 ? 36 : 26 }}
            >
              {r}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FeedCard({ p, now, youId }: { p: GroupFeedPost; now: string; youId?: string }) {
  const where = [p.neighborhood, p.cuisine].filter(Boolean).join(" · ");
  const restHref = `/m/restaurant/${p.restaurantId}`;
  return (
    <li className="mb-2 rounded-[18px] bg-white px-2.5 py-[9px]">
      <Link href={`/m/u/${p.userId}`} className={`mb-[7px] flex min-h-11 items-center gap-[9px] rounded-xl ${FOCUS}`}>
        <Bubble who={{ name: p.name, avatarUrl: p.avatarUrl }} size={32} you={p.userId === youId} />
        <div className="min-w-0">
          <b className="font-display block truncate text-[15px] font-semibold leading-tight text-zinc-900">{p.userId === youId ? "You" : first(p.name)}</b>
          <small className="font-mono text-[10px] text-pm-grey-text">{ago(p.createdAt, now)}</small>
        </div>
      </Link>
      <div
        className={`relative flex items-end overflow-hidden rounded-xl p-2 ${p.photoUrl ? "h-36" : "h-[72px]"}`}
        style={p.photoUrl ? undefined : { background: `linear-gradient(135deg, ${hashColor(p.id)}, ${hashColor(p.restaurant)}99)` }}
      >
        {p.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.photoUrl} alt={p.dish ?? p.restaurant} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        )}
        {p.dish && (
          <Link
            href={p.dishId ? `${restHref}?dish=${p.dishId}` : restHref}
            className={`relative max-w-[60%] truncate rounded-full bg-[rgba(35,32,25,.65)] px-2 py-[3px] font-mono text-[10px] font-semibold text-[#F7F4EC] after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] ${FOCUS}`}
          >
            {p.dish}
          </Link>
        )}
        <span className="absolute right-[7px] top-[7px] flex flex-col items-end gap-1">
          <i className={`whitespace-nowrap rounded-full px-2 py-[3px] font-mono text-[9.5px] font-bold not-italic text-white ${p.points > 0 ? "bg-pm-orange" : "bg-pm-charcoal"}`}>
            {p.points > 0 ? `+${p.points} points` : "Over daily cap"}
          </i>
          {p.bonuses.map((b) => (
            <i key={b.key} className="whitespace-nowrap rounded-full bg-[#4d6b3a] px-2 py-[3px] font-mono text-[9.5px] font-bold not-italic text-white">
              +{b.bonus} {b.label}
            </i>
          ))}
        </span>
      </div>
      <p className="font-display mt-1.5 text-[15px] font-semibold leading-tight text-zinc-900">
        <Link
          href={restHref}
          className={`relative rounded-sm after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[''] hover:underline hover:underline-offset-[3px] ${FOCUS}`}
        >
          {p.restaurant}
        </Link>
        {where && <small className="mt-px block font-mono text-[10px] font-normal text-pm-grey-text">{where}</small>}
      </p>
    </li>
  );
}

function SlotCard({ slot, skipsLeft, busy, onSkip }: { slot: SlotView; skipsLeft: number; busy: boolean; onSkip: () => void }) {
  const word = TIER_LABEL[slot.tier].toLowerCase();
  const card = slot.card;
  return (
    <li className="mb-2 rounded-2xl bg-white px-3 py-2.5">
      <div className="flex items-center justify-between font-mono text-[10.5px] font-bold">
        <span className="uppercase tracking-wide text-pm-orange-text">
          {TIER_LABEL[slot.tier]} &middot; +{slot.points}
        </span>
        <span className="font-normal text-pm-grey-text">{slot.done} done</span>
      </div>
      {slot.state === "cooling" ? (
        <div className="mt-1.5 flex items-center gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#4d6b3a] text-[13px] text-white" aria-hidden="true">&#10003;</span>
          <p className="min-w-0 text-[13px] leading-tight text-zinc-900">
            <b className="font-semibold">{slot.lastDone?.title ?? "Done"}</b>
            <span className="block font-mono text-[10.5px] font-bold text-[#4d6b3a]">New card tomorrow</span>
            <span className="block font-mono text-[10.5px] text-pm-grey-text">Next {word} card unlocks tomorrow</span>
          </p>
        </div>
      ) : slot.state === "exhausted" || !card ? (
        <p className="mt-1.5 text-[13px] text-zinc-500">You&apos;ve cleared every {word} card this round.</p>
      ) : (
        <>
          <p className="mt-1 text-[15px] font-semibold leading-tight text-zinc-900">{card.title}</p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-zinc-500">{card.desc}</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            {card.target > 1 ? (
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="h-[7px] w-[84px] shrink-0 overflow-hidden rounded-full bg-pm-grey-tint" aria-hidden="true">
                  <span className="block h-full rounded-full bg-pm-orange" style={{ width: `${Math.round((card.count / card.target) * 100)}%` }} />
                </span>
                <span className="font-mono text-[11px] font-bold text-zinc-900">{card.count}/{card.target} {card.unit}</span>
              </span>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={busy || skipsLeft <= 0}
              onClick={() => {
                if (window.confirm(`Skip "${card.title}"? You get no points for it.`)) onSkip();
              }}
              className={`min-h-11 shrink-0 whitespace-nowrap px-2 font-mono text-[11px] font-bold text-pm-grey-text disabled:opacity-40 ${FOCUS}`}
            >
              Skip &middot; {skipsLeft} left
            </button>
          </div>
        </>
      )}
    </li>
  );
}

/** One group: Challenges | Feed while the round runs, winner and next steps after. Calvin only. */
export function PhoneGroupScreen({ id }: { id: string }) {
  const access = useLeaderboardNudgeAccess();
  const { account } = useAuth();
  const [group, setGroup] = useState<GroupView | null>(null);
  const [feed, setFeed] = useState<GroupFeedPost[] | null>(null);
  const [tab, setTabState] = useState<Tab>("challenges");
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const [picking, setPicking] = useState(false);
  const [friends, setFriends] = useState<{ id: string; name: string; avatarUrl?: string }[]>([]);

  const load = useCallback(() => {
    getJson<GroupResponse>(`/api/groups/${id}`).then((j) => {
      if (j?.group) setGroup(j.group);
      else setMissing(true);
    });
  }, [id]);
  useEffect(() => {
    if (access) load();
  }, [access, load]);
  // The tab lives in the URL hash so a refresh or a shared link lands on the same half.
  useEffect(() => {
    const t = setTimeout(() => {
      if (window.location.hash === "#feed") setTabState("feed");
      else if (window.location.hash === "#chat") setTabState("chat");
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!access || tab !== "feed") return;
    getJson<GroupResponse>(`/api/groups/${id}?tab=feed`).then((j) => {
      if (j?.group) setFeed(j.group.feed ?? []);
    });
  }, [access, tab, id]);

  // The unread count on the Chat segment, refreshed while you are on another tab of a live group.
  useEffect(() => {
    if (!access || tab === "chat") return;
    let dead = false;
    const poll = () => {
      if (document.hidden) return;
      getJson<{ groups?: Record<string, number> }>("/api/groups/unread").then((j) => {
        if (!dead && j?.enabled) setChatUnread(j.groups?.[id] ?? 0);
      });
    };
    poll();
    const t = setInterval(poll, 15_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [access, tab, id]);

  /** Sits where the switch does on the page; above the screen once the switch is holding under the camera. */
  const switchAnchor = useRef<HTMLDivElement>(null);
  function setTab(t: Tab) {
    // Scrolled into one section, the next opens at its own start. Chat goes to its newest message itself.
    const scroller = switchAnchor.current?.closest<HTMLElement>(".pm-phone-content");
    if (scroller && switchAnchor.current) {
      const past = switchAnchor.current.getBoundingClientRect().top - scroller.getBoundingClientRect().top - parseFloat(getComputedStyle(scroller).paddingTop);
      if (past < 0) scroller.scrollTop += past;
    }
    setTabState(t);
    if (t === "chat") setChatUnread(0);
    window.history.replaceState(null, "", t === "challenges" ? window.location.pathname + window.location.search : `#${t}`);
  }
  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const r = await postJson(`/api/groups/${id}`, body);
    setBusy(false);
    if (!r.ok) setError(r.error ?? "That didn't work.");
    else load();
  }
  async function skip(tier: string) {
    setBusy(true);
    setError(null);
    const r = await postJson(`/api/groups/${id}/skip`, { tier });
    setBusy(false);
    if (!r.ok) setError(r.error ?? "That didn't work.");
    else load();
  }
  async function invite(friendId: string) {
    await act({ action: "invite", memberIds: [friendId] });
  }
  useEffect(() => {
    if (!access || !picking || friends.length) return;
    fetch("/api/friends/list")
      .then((r) => r.json())
      .then((j) => setFriends(j.friends ?? []))
      .catch(() => {});
  }, [access, picking, friends.length]);
  async function copy() {
    const link = `${window.location.origin}/m/groups/join/${group?.inviteCode}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this invite link", link);
    }
  }

  const back = (
    <Link href="/m/friends" aria-label="Back to Friends" className={BACK_CLASS}>
      <BackMark />
    </Link>
  );
  const top = (
    <div className="flex items-center gap-2 pb-2 pt-4">
      {back}
      <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold tracking-tight text-zinc-900">{group?.name ?? "Group"}</h1>
    </div>
  );

  if (!access) return <div className="px-4">{top}<p className="text-sm text-pm-grey-text">Groups aren&apos;t available yet.</p></div>;
  if (missing) return <div className="px-4">{top}<p className="text-sm text-pm-grey-text">We couldn&apos;t find that group.</p></div>;
  if (!group) return <div className="px-4" aria-busy="true">{top}<div className="skeleton h-40 w-full rounded-2xl" /></div>;
  if (group.state === "ended") {
    return <div className="px-4">{top}<p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500">This group has ended.</p></div>;
  }

  const youId = account?.id;
  const over = group.state === "over";
  const winner = group.members.find((m) => m.id === group.winnerId);
  const podium = group.members.slice(0, 3);
  const rest = group.members.slice(3);
  const mine = group.members.find((m) => m.id === youId);

  /* ---------------- Round over (Draft E) ---------------- */
  if (over) {
    return (
      <div className="min-h-dvh px-4 pb-10">
        <div className="flex items-center gap-2 pb-2 pt-4">
          {back}
          <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold tracking-tight text-zinc-900">{group.name}</h1>
          <span className="whitespace-nowrap rounded-full bg-pm-grey-tint px-[9px] py-1 font-mono text-[11px] font-bold text-pm-grey-text">Round {group.round} over</span>
          <GroupOptions groupId={group.id} groupName={group.name} isLeader={group.isLeader} nextLeaderName={group.nextLeaderName ?? null} />
        </div>

        <div className="relative mt-0.5 rounded-[20px] bg-pm-orange p-3.5 text-center text-[#F7F4EC]">
          <div className="text-[34px] leading-none" aria-hidden="true">&#127942;</div>
          {winner && (
            <div className="mt-1.5 flex justify-center">
              <BubbleLink who={winner} size={68} ring={{ color: "#F7F4EC", width: 4 }} />
            </div>
          )}
          <p className="font-display mt-1 text-[22px] font-extrabold tracking-tight">
            {winner ? (
              <>
                <PersonLink id={winner.id}>{first(winner.name)}</PersonLink> wins{winner.wins ? ` · ${ordinal(winner.wins)} win` : ""}
              </>
            ) : (
              "No winner this round"
            )}
          </p>
          <p className="mt-0.5 font-mono text-[10.5px] text-[#fbe6d6]">
            {winner ? `${winner.points} points` : "Nobody scored"}
            {group.stake.line ? ` · ${group.stake.line}` : ""}
          </p>
        </div>

        {podium.length > 0 && (
          <>
            <p className="mono-label mb-1.5 mt-3 text-pm-grey-text">Final top 3</p>
            <div className="flex gap-1.5">
              {podium.map((m, i) => {
                const me = m.id === youId;
                return (
                  <Link key={m.id} href={`/m/u/${m.id}`} className={`flex min-h-11 flex-1 flex-col items-center rounded-xl px-0.5 py-1.5 text-center font-mono text-[10px] font-semibold leading-snug ${FOCUS} ${me ? "bg-pm-charcoal text-[#cbc1b1]" : "bg-pm-grey-tint"}`}>
                    <Bubble who={m} size={34} you={me} />
                    <b className={`block text-[13px] ${me ? "text-[#ff9a62]" : "text-pm-charcoal"}`}>#{i + 1}</b>
                    {m.points} points
                    <span className="block max-w-full truncate">{me ? "You" : first(m.name)}</span>
                  </Link>
                );
              })}
            </div>
          </>
        )}
        <EveryoneElse people={rest} youId={youId} />

        {group.recap && (
          <div className="mt-2 rounded-2xl bg-pm-charcoal px-3 py-2.5 text-[#F7F4EC]">
            <p className="font-display text-sm font-bold">Round {group.round} recap</p>
            <ul className="mt-1 font-mono text-[10.5px] leading-[1.55] text-[#cbc1b1]">
              {group.recap.topSpots.length > 0 && <li><b className="text-[#F7F4EC]">Top spots:</b> {group.recap.topSpots.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && ", "}
                  <Link href={`/m/restaurant/${s.id}`} className={`rounded-sm hover:underline hover:underline-offset-[3px] ${FOCUS}`}>{s.name}</Link>
                </span>
              ))}</li>}
              {group.recap.mostChallenges && (
                <li><b className="text-[#F7F4EC]">Most challenges:</b> <PersonLink id={group.recap.mostChallenges.id}>{first(group.recap.mostChallenges.name)}</PersonLink>, {group.recap.mostChallenges.done} done</li>
              )}
              <li><b className="text-[#F7F4EC]">{group.recap.posts} posts</b> &middot; {group.recap.newToGroupSpots} new-to-the-group spots</li>
            </ul>
          </div>
        )}

        {group.isLeader && (
          <>
            <div className="mt-2.5 flex gap-2">
              <button type="button" disabled={busy} onClick={() => act({ action: "newRound" })} className={`min-h-[44px] flex-1 rounded-full bg-pm-orange text-[13px] font-bold text-[#F7F4EC] disabled:opacity-60 ${FOCUS}`}>
                Start new round
              </button>
              <button type="button" disabled={busy} onClick={() => { if (window.confirm("End this group for everyone?")) void act({ action: "end" }); }} className={`min-h-[44px] flex-1 rounded-full bg-pm-grey-tint text-[13px] font-bold text-pm-charcoal disabled:opacity-60 ${FOCUS}`}>
                End group
              </button>
            </div>
            <p className="mt-2 text-center font-mono text-[10.5px] text-pm-grey-text">Leader only (you)</p>
          </>
        )}
        {error && <p role="alert" className="mt-3 rounded-2xl bg-white px-4 py-3 text-sm text-zinc-700">{error}</p>}
      </div>
    );
  }

  /* ---------------- Lobby: made, not started ---------------- */
  if (group.state === "lobby") {
    const leaderName = group.members.find((m) => m.id === group.leaderId)?.name;
    const length = LENGTHS.find((l) => l.days === group.lengthDays)?.label ?? `${group.lengthDays} days`;
    return (
      <div className="min-h-dvh px-4 pb-10">
        <div className="flex items-center gap-2 pb-2 pt-4">
          {back}
          <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold tracking-tight text-zinc-900">{group.name}</h1>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-pm-grey-tint px-[9px] py-1 font-mono text-[11px] font-bold text-pm-grey-text">Not started</span>
          <GroupOptions groupId={group.id} groupName={group.name} isLeader={group.isLeader} nextLeaderName={group.nextLeaderName ?? null} />
        </div>
        <div className="mb-2">
          <GroupPeople joined={group.members} pending={group.isLeader ? group.pending : []} youId={youId} />
        </div>
        {group.stake.line && (
          <div className="mb-2 rounded-2xl bg-pm-charcoal px-3 py-2 text-[12.5px] font-semibold text-[#F7F4EC]">&#127869; {group.stake.line}</div>
        )}
        <p className="mb-2 font-mono text-[11px] text-pm-grey-text">Length: {length}</p>
        <div className="flex gap-2">
          {group.isLeader && (
            <button type="button" onClick={() => setPicking((v) => !v)} className={`min-h-11 flex-1 rounded-full bg-pm-charcoal text-[12px] font-bold text-[#F7F4EC] ${FOCUS}`}>
              Invite from app
            </button>
          )}
          <button type="button" onClick={copy} className={`min-h-11 flex-1 rounded-full bg-pm-grey-tint text-[12px] font-bold text-pm-charcoal ${FOCUS}`}>
            {copied ? "Copied" : "Copy invite link"}
          </button>
        </div>
        {picking && group.isLeader && (
          <ul className="mt-2 max-h-60 overflow-y-auto rounded-2xl bg-white p-2">
            {friends.length === 0 && <li className="py-2 text-sm text-zinc-500">Add friends first, or share the link.</li>}
            {friends.map((f) => {
              const joined = group.members.some((m) => m.id === f.id);
              const sent = group.pending.some((m) => m.id === f.id);
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    disabled={busy || joined || sent}
                    onClick={() => void invite(f.id)}
                    className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-1 text-left text-sm font-semibold text-zinc-900 disabled:opacity-60 ${FOCUS}`}
                  >
                    <Bubble who={f} size={28} />
                    <span className="flex-1">{f.name}</span>
                    <span className="font-mono text-[10.5px] font-normal text-pm-grey-text">{joined ? "In" : sent ? "Invited" : "Invite"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {group.isLeader ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act({ action: "start" })}
            className={`font-display mt-4 min-h-[50px] w-full rounded-full bg-pm-orange text-[17px] font-bold text-[#F7F4EC] shadow-[0_4px_0_#8f3f14] disabled:opacity-50 ${FOCUS}`}
          >
            Start challenge
          </button>
        ) : (
          <p className="mt-4 text-center text-sm text-pm-grey-text">Waiting for {leaderName ? <PersonLink id={group.leaderId}>{first(leaderName)}</PersonLink> : "the leader"} to start.</p>
        )}
        {error && <p role="alert" className="mt-3 rounded-2xl bg-white px-4 py-3 text-sm text-zinc-700">{error}</p>}
        <p className="mono-label mb-1.5 mt-5 text-pm-grey-text">Chat</p>
        <GroupChat groupId={id} groupName={group.name} youId={youId} />
      </div>
    );
  }

  /* ---------------- Live round (Draft A) ---------------- */
  const sections = [
    { value: "challenges" as const, label: "Challenges" },
    { value: "feed" as const, label: "Feed" },
    {
      value: "chat" as const,
      label: (
        <>
          Chat
          {chatUnread > 0 && tab !== "chat" && (
            <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-pm-orange px-1.5 py-[3px] text-[10px] font-bold leading-none text-[#F7F4EC]">
              {chatUnread > 99 ? "99+" : chatUnread}
              <span className="sr-only"> unread</span>
            </span>
          )}
        </>
      ),
    },
  ].map((o) => ({ ...o, id: `group-tab-${o.value}`, controls: "group-tabpanel" }));

  return (
    <div className="min-h-dvh px-4 pb-10">
      {/* Over the chat's fade, which reaches up past the switch, and over the composer so an open menu covers it. */}
      <div className="relative z-[31]">
      <div className="flex items-center gap-2 pb-2 pt-4">
        {back}
        <h1 className="font-display min-w-0 flex-1 truncate text-[22px] font-semibold tracking-tight text-zinc-900">{group.name}</h1>
        <span className="shrink-0 whitespace-nowrap rounded-full bg-pm-orange-tint px-[9px] py-1 font-mono text-[11px] font-bold text-pm-orange-text">
          {timeLeft(group.endsAt, group.now)}
        </span>
        <GroupOptions groupId={group.id} groupName={group.name} isLeader={group.isLeader} nextLeaderName={group.nextLeaderName ?? null} />
      </div>
      <div className="mb-2">
        <GroupPeople joined={group.members} pending={group.isLeader ? group.pending : []} youId={youId} />
      </div>
      {group.stake.line && (
        <div className="mb-2 rounded-2xl bg-pm-charcoal px-3 py-2 text-[12.5px] font-semibold text-[#F7F4EC]">&#127869; {group.stake.line}</div>
      )}

      </div>

      <div ref={switchAnchor} aria-hidden="true" />
      <div className="pm-group-switch pointer-events-none sticky z-20 mb-3 flex justify-center">
        {tab === "chat" && <div aria-hidden="true" className="pm-group-fade" />}
        <GlassSwitch label="Group sections" options={sections} active={tab} onChange={setTab} className="pointer-events-auto" />
      </div>

      <div role="tabpanel" id="group-tabpanel" aria-labelledby={`group-tab-${tab}`}>
        {tab === "chat" ? (
          <GroupChat groupId={id} groupName={group.name} youId={youId} />
        ) : tab === "challenges" ? (
          <>
            <Podium members={group.members} youId={youId} />
            <EveryoneElse people={rest} youId={youId} />

            {mine && (
              <>
                <p className="mono-label mb-1.5 mt-4 text-pm-grey-text">Your challenges</p>
                <ul>
                  {mine.slots.map((slot) => (
                    <SlotCard key={slot.tier} slot={slot} skipsLeft={mine.skipsLeft} busy={busy} onSkip={() => void skip(slot.tier)} />
                  ))}
                </ul>
              </>
            )}
            <p className="mt-2 px-1.5 text-center font-mono text-[10px] leading-snug text-pm-grey-text">
              Points come from your posts and challenges &mdash; likes don&apos;t count. Up to 3 scoring posts a day.
            </p>
            <button type="button" onClick={copy} className={`mt-4 min-h-11 w-full rounded-full bg-pm-grey-tint text-[13px] font-bold text-pm-charcoal ${FOCUS}`}>
              {copied ? "Copied" : "Copy invite link"}
            </button>
          </>
        ) : feed === null ? (
          <div className="skeleton h-40 w-full rounded-2xl" aria-busy="true" />
        ) : feed.length === 0 ? (
          <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500">No posts yet this round. Post a dish and it shows up here.</p>
        ) : (
          <ul>
            {feed.map((p) => (
              <FeedCard key={p.id} p={p} now={group.now} youId={youId} />
            ))}
          </ul>
        )}
      </div>
      {error && <p role="alert" className="mt-3 rounded-2xl bg-white px-4 py-3 text-sm text-zinc-700">{error}</p>}
    </div>
  );
}
