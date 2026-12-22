"use client";

import { BACK_CLASS, BackMark } from "@/components/BackMark";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth, useLeaderboardNudgeAccess } from "@/lib/auth";
import { DEFAULT_LENGTH_DAYS, LENGTHS, STAKES, type StakeKind, type ThemeId } from "@/lib/groupChallenges";
import { Bubble } from "./GroupBubbles";
import { GroupPeople } from "./GroupPeople";
import { postJson } from "./groupsClient";

type Friend = { id: string; name: string; avatarUrl?: string };

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const LBL = "mono-label mb-1.5 mt-4 block text-pm-grey-text";

function newCode() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join("") + Date.now().toString(36).slice(-4);
}

/** Create a group (Calvin only): name, invites, length, challenges, stakes, then Create group. */
export function PhoneGroupNew() {
  const access = useLeaderboardNudgeAccess();
  const { account } = useAuth();
  const router = useRouter();
  const [code] = useState(newCode);
  const [name, setName] = useState("");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [lengthDays, setLengthDays] = useState(DEFAULT_LENGTH_DAYS);
  // Theme picker is hidden for now; every new group is mixed.
  const theme: ThemeId = "mixed";
  const [stake, setStake] = useState<StakeKind>("loser_buys");
  const [stakeText, setStakeText] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!access) return;
    fetch("/api/friends/list")
      .then((r) => r.json())
      .then((j) => setFriends(j.friends ?? []))
      .catch(() => {});
  }, [access]);

  const pickedFriends = useMemo(() => friends.filter((f) => picked.includes(f.id)), [friends, picked]);

  if (!access) {
    return <p className="px-4 pt-6 text-sm text-pm-grey-text">Groups aren&apos;t available yet.</p>;
  }

  const link = () => `${window.location.origin}/m/groups/join/${code}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this invite link", link());
    }
  }
  async function create() {
    setBusy(true);
    setError(null);
    const res = await postJson("/api/groups", {
      name,
      memberIds: picked,
      lengthDays,
      theme,
      stakeKind: stake,
      stakeText,
      code,
    });
    if (res.ok && res.id) router.push(`/m/groups/${res.id}`);
    else {
      setError(res.error ?? "Couldn't create the group.");
      setBusy(false);
    }
  }

  const chip = (on: boolean) =>
    `min-h-11 rounded-full px-3 py-2 text-left font-mono text-[11px] ${on ? "bg-pm-orange text-white" : "bg-pm-grey-tint text-pm-grey-text"} ${FOCUS}`;

  return (
    <div className="min-h-dvh px-4 pb-64">
      <div className="flex items-center gap-2 pb-2 pt-4">
        <Link href="/m/friends" aria-label="Back to Friends" className={BACK_CLASS}>
      <BackMark />
    </Link>
        <h1 className="font-display text-[22px] font-semibold tracking-tight text-zinc-900">New group</h1>
      </div>

      <label htmlFor="g-name" className={LBL}>Group name</label>
      <input
        id="g-name"
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        placeholder="Taco Tuesday Crew"
        className={`font-display min-h-11 w-full rounded-2xl bg-white px-3 text-[17px] font-semibold text-zinc-900 ${FOCUS}`}
      />

      <span className={LBL}>Invite friends</span>
      <div className="rounded-2xl bg-white p-3">
        <GroupPeople
          joined={account ? [{ id: account.id, name: account.name, avatarUrl: account.avatarUrl }] : []}
          pending={pickedFriends}
          youId={account?.id}
        />
        {picked.length === 0 && <p className="mt-1 font-mono text-[10.5px] text-pm-grey-text">No one invited yet. Pick friends or share the link.</p>}
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => setPicking((v) => !v)} className={`min-h-11 flex-1 rounded-full bg-pm-charcoal text-[12px] font-bold text-[#F7F4EC] ${FOCUS}`}>
            Invite from app
          </button>
          <button type="button" onClick={copy} className={`min-h-11 flex-1 rounded-full bg-pm-grey-tint text-[12px] font-bold text-pm-charcoal ${FOCUS}`}>
            {copied ? "Copied" : "Copy invite link"}
          </button>
        </div>
        {picking && (
          <ul className="mt-2 max-h-60 overflow-y-auto">
            {friends.length === 0 && <li className="py-2 text-sm text-zinc-500">Add friends first, or share the link.</li>}
            {friends.map((f) => {
              const on = picked.includes(f.id);
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked((p) => (on ? p.filter((x) => x !== f.id) : [...p, f.id]))}
                    className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-1 text-left text-sm font-semibold text-zinc-900 ${FOCUS}`}
                  >
                    <Bubble who={f} size={28} />
                    <span className="flex-1">{f.name}</span>
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${on ? "bg-[#4d6b3a] text-white" : "bg-pm-grey-tint text-transparent"}`}>&#10003;</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <span className={LBL}>Length</span>
      <div className="flex gap-1.5" role="radiogroup" aria-label="Length">
        {LENGTHS.map((l) => (
          <button
            key={l.days}
            type="button"
            role="radio"
            aria-checked={lengthDays === l.days}
            onClick={() => setLengthDays(l.days)}
            className={`min-h-11 flex-1 rounded-full font-mono text-[11px] ${lengthDays === l.days ? "bg-pm-charcoal text-[#F7F4EC]" : "bg-pm-grey-tint text-pm-grey-text"} ${FOCUS}`}
          >
            {l.label}
          </button>
        ))}
      </div>

      <p className="mt-4 font-mono text-[10.5px] leading-snug text-pm-grey-text">
        Everyone gets an Easy, Medium and Hard challenge. Finish one and a new one unlocks tomorrow. 3 skips per round.
      </p>

      <span className={LBL}>Stakes</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Stakes">
        {STAKES.map((s) => (
          <button key={s.kind} type="button" role="radio" aria-checked={stake === s.kind} onClick={() => setStake(s.kind)} className={chip(stake === s.kind)}>
            {s.label}
          </button>
        ))}
      </div>
      {stake === "custom" && (
        <input
          value={stakeText}
          maxLength={120}
          onChange={(e) => setStakeText(e.target.value)}
          placeholder="Loser does the dishes"
          aria-label="Custom stakes"
          className={`mt-2 min-h-11 w-full rounded-2xl bg-white px-3 text-sm text-zinc-900 ${FOCUS}`}
        />
      )}

      {error && <p role="alert" className="mt-3 rounded-2xl bg-white px-4 py-3 text-sm text-zinc-700">{error}</p>}
      <p className="mt-3 text-center font-mono text-[10px] text-pm-grey-text">
        Points come from your posts and challenges. Likes don&apos;t count.
      </p>

      <div className="pm-glass pm-glass-thick fixed inset-x-3 bottom-[calc(var(--phone-nav-space,72px)+8px)] z-10 mx-auto max-w-[366px] rounded-[33px] p-2">
        {!name.trim() && (
          <p id="g-start-hint" className="mb-[7px] mt-0.5 text-center font-mono text-[11px] font-medium text-[#17140f]">Name your group to create it.</p>
        )}
        <button
          type="button"
          disabled={busy || !name.trim()}
          aria-describedby="g-start-hint"
          onClick={create}
          className={`font-display min-h-[50px] w-full rounded-full bg-pm-orange text-[17px] font-bold text-[#F7F4EC] disabled:opacity-50 ${FOCUS}`}
        >
          Create group
        </button>
      </div>
    </div>
  );
}
