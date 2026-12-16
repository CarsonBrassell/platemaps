"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useAuth, useLeaderboardNudgeAccess } from "@/lib/auth";
import { avatarPalette, initials } from "@/lib/format";
import { fetchFriendsWeekly } from "@/lib/friendsWeekly";
import {
  decide,
  first,
  muteDaily,
  readMemory,
  scenarioNudge,
  writeMemory,
  type Nudge,
  type Person,
} from "@/lib/leaderboardNudge";
import {
  detectPasses,
  isUrgent,
  markSeen,
  pickUpdates,
  type GroupUpdate,
  type UpdatesResponse,
} from "@/lib/groupBubble";
import { formatCountdown, weekEnd } from "@/lib/weekWindow";
import "@/components/leaderboardBubble.css";

/**
 * The weekly-board speech bubble: a small charcoal bubble (orange for a win)
 * just above the bottom nav with its tail on the Friends tab's icon, a red
 * mark on that tab, one line of Fraunces, a mono line with a live countdown
 * to the weekly reset, a rank chip and a close button. On the web's wide
 * layout, where Friends is a header link, the bubble hangs below it instead.
 *
 * It never blocks. The layer is click-through; only the bubble itself takes a
 * tap, and there is no backdrop. Tapping it opens Friends; the × dismisses it;
 * a daily bubble also offers "Mute daily updates" (Monday results never do).
 *
 * What it says and when is lib/leaderboardNudge.ts. It is decided once per
 * page load from the friends' weekly standings against a snapshot in
 * localStorage, and only for the account on lib/forMeGate.ts'
 * leaderboard-nudge list. Anyone else renders nothing, and the weekly
 * endpoint is not even called for them.
 *
 * The same bubble also carries up to two Group Challenges updates per page
 * load (lib/groupBubble.ts, GET /api/groups/updates): an invite, a round that
 * started or ended, "<Name> passed you", "ends tomorrow", a challenge a
 * groupmate finished. Invites, results and starts come before the weekly-board
 * bubble, the rest after it; each shows once (a seen list in localStorage) and
 * the bubble shows one at a time. Names inside it are their own links.
 *
 * Development preview: `?lbBubble=monday-lost|monday-won|passed|took1|
 * friend1|close|last` forces a scenario from seeded people on any account.
 * The branch is behind `process.env.NODE_ENV !== "production"`, which the
 * production build replaces with a constant, so it is dead code there.
 */

const TAIL_FRACTION = 0.62;
const BUBBLE_MAX = 292;
const EDGE = 12;
const GAP = 14;

/** Where the Friends tab's icon is on screen right now, if a nav is showing one. */
function findFriendsIcon(): Element | null {
  const found = document.querySelectorAll('[data-nav-icon="friends"], [data-coach="friends"]');
  for (const el of found) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

type Placement = {
  left: number;
  width: number;
  tail: number;
  below: boolean;
  /** `bottom` when the bubble sits above the tab, `top` when it hangs under it. */
  edge: number;
  badge: { left: number; top: number } | null;
};

function Face({ person, you }: { person: Person; you: boolean }) {
  const cls = `lbb-face ${you ? "lbb-face-you" : ""}`;
  return person.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={person.avatarUrl} alt="" className={cls} />
  ) : (
    <span className={`${cls} ${avatarPalette(person.name).avatarBg}`}>{initials(person.name)}</span>
  );
}

const CROWN = (
  <svg className="lbb-crown" viewBox="0 0 32 22" aria-hidden="true">
    <path d="M2 6.5 9 12 16 2l7 10 7-5.5L27.5 20h-23Z" fill="#c9591f" stroke="#232019" strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

/** Phone path for a group; the web has no groups pages, so the bubble there links into /m too. */
const groupHref = (id: string) => `/m/groups/${id}`;

type LinkFns = { person: () => React.ReactNode; group: () => React.ReactNode };

function groupCopy(u: GroupUpdate): { tone: "win" | "neutral"; crown: boolean; line1: (n: LinkFns) => React.ReactNode; line2: string } {
  switch (u.kind) {
    case "invite":
      return { tone: "neutral", crown: false, line1: (n) => <>{n.person()} invited you to {n.group()}</>, line2: "Join or decline on Friends" };
    case "over":
      if (u.you) return { tone: "win", crown: true, line1: (n) => <>You won {n.group()}</>, line2: "Round over · nice work" };
      if (u.noWinner) return { tone: "neutral", crown: false, line1: (n) => <>{n.group()} is over</>, line2: "Round over · see how it ended" };
      return { tone: "neutral", crown: false, line1: (n) => <>{n.person()} won {n.group()}</>, line2: "Round over · see the final points" };
    case "started":
      return { tone: "neutral", crown: false, line1: (n) => <>{n.group()} started</>, line2: "Post a dish to score points" };
    case "passed": {
      const k = u.ahead ?? 0;
      return {
        tone: "neutral",
        crown: false,
        line1: (n) => <>{n.person()} passed you in {n.group()}</>,
        line2: `${k} ${k === 1 ? "point" : "points"} ahead of you`,
      };
    }
    case "ends":
      return { tone: "neutral", crown: false, line1: (n) => <>{n.group()} ends {u.endsDay}</>, line2: "Last chance for points" };
    case "finished":
      return {
        tone: "neutral",
        crown: false,
        line1: (n) => <>{n.person()} finished {u.label} in {n.group()}</>,
        line2: `+${u.bonus ?? 0} points`,
      };
  }
}

export function LeaderboardBubble({ href }: { href: string }) {
  const access = useLeaderboardNudgeAccess();
  const { account } = useAuth();
  const pathname = usePathname();
  const [shown, setShown] = useState<{ nudge: Nudge; resetAt: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [place, setPlace] = useState<Placement | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const decided = useRef(false);
  const [groupQueue, setGroupQueue] = useState<GroupUpdate[]>([]);
  const groupDecided = useRef(false);

  const userId = account?.id ?? null;

  /* Decide once per page load. */
  useEffect(() => {
    if (decided.current) return;
    if (process.env.NODE_ENV !== "production") {
      const forced = new URLSearchParams(window.location.search).get("lbBubble");
      if (forced) {
        decided.current = true;
        const nudge = scenarioNudge(forced);
        /* Deferred a tick, like the real path's fetch, so state is not set inside the effect body. */
        if (nudge) queueMicrotask(() => setShown({ nudge, resetAt: weekEnd().getTime() }));
        return;
      }
    }
    if (!access || !userId) return;
    decided.current = true;
    let live = true;
    fetchFriendsWeekly().then((data) => {
      if (!live || !data) return;
      const { nudge, memory } = decide({ ...data, youId: data.youId, now: Date.now() }, readMemory(userId));
      writeMemory(userId, memory);
      if (nudge) setShown({ nudge, resetAt: data.weekEnd });
    });
    return () => {
      live = false;
    };
  }, [access, userId]);

  /* Group updates: fetched once per page load, then each one is marked seen as it appears. */
  useEffect(() => {
    if (groupDecided.current || !access || !userId) return;
    // No "live" cancel flag here: the once-per-load guard above means a StrictMode re-run never refetches,
    // so cancelling the first fetch would drop the updates for the whole page load.
    groupDecided.current = true;
    fetch("/api/groups/updates", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<UpdatesResponse>) : null))
      .then((j) => {
        if (!j?.enabled) return;
        const passes = detectPasses(userId, j.standings ?? []);
        setGroupQueue(pickUpdates(userId, [...(j.updates ?? []), ...passes]));
      })
      .catch(() => {});
  }, [access, userId]);

  /* On the Friends screen itself the bubble has nothing to point at. */
  const onFriends = /^\/(m\/)?friends(\/|$)/.test(pathname);
  if (onFriends && shown) setShown(null);
  if (onFriends && groupQueue.length) setGroupQueue([]);

  /* The group update on screen: urgent ones go before the weekly-board bubble, the rest after it. */
  const groupNow = groupQueue.length && (isUrgent(groupQueue[0]) || !shown) ? groupQueue[0] : null;
  const groupNowId = groupNow?.id ?? null;
  useEffect(() => {
    if (groupNowId && userId) markSeen(userId, groupNowId);
  }, [groupNowId, userId]);
  const dropGroup = () => setGroupQueue((q) => q.slice(1));

  /* The countdown: every 20s while days or hours remain, every second in the last hour. */
  const resetAt = shown?.resetAt ?? 0;
  useEffect(() => {
    if (!resetAt) return;
    const step = () => setNow(Date.now());
    step();
    const id = setInterval(step, resetAt - Date.now() < 3_600_000 ? 1000 : 20_000);
    return () => clearInterval(id);
  }, [resetAt]);

  /* Aim the tail at the Friends icon, and keep aiming through resizes. */
  const measure = useCallback(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const box = layer.getBoundingClientRect();
    const icon = findFriendsIcon();
    const width = Math.min(BUBBLE_MAX, box.width - EDGE * 2);
    if (!icon) {
      setPlace({ left: box.width - width - 16, width, tail: width * TAIL_FRACTION, below: false, edge: 78, badge: null });
      return;
    }
    const r = icon.getBoundingClientRect();
    const cx = r.left + r.width / 2 - box.left;
    const below = r.top - box.top < box.height / 2;
    const left = Math.min(Math.max(cx - width * TAIL_FRACTION, EDGE), box.width - width - EDGE);
    const tail = Math.min(Math.max(cx - left - 8, 22), width - 30);
    setPlace({
      left,
      width,
      tail,
      below,
      edge: below ? r.bottom - box.top + GAP : box.bottom - r.top + GAP,
      badge: { left: r.right - box.left - 6, top: r.top - box.top - 4 },
    });
  }, []);

  const hasBubble = Boolean(shown) || groupQueue.length > 0;
  useLayoutEffect(() => {
    if (!hasBubble) return;
    measure();
    window.addEventListener("resize", measure);
    const settle = window.setTimeout(measure, 400);
    return () => {
      window.removeEventListener("resize", measure);
      window.clearTimeout(settle);
    };
  }, [hasBubble, measure]);

  if ((!shown && !groupNow) || onFriends) return null;
  const youId = account?.id ?? "you";

  const style = place
    ? ({
        left: place.left,
        width: place.width,
        [place.below ? "top" : "bottom"]: place.edge,
        "--lbb-tail": `${place.tail}px`,
        visibility: "visible",
      } as CSSProperties)
    : ({ visibility: "hidden" } as CSSProperties);

  if (groupNow) {
    const phone = href.startsWith("/m");
    const profile = (id: string) => (phone ? `/m/u/${id}` : `/u/${id}`);
    const copy = groupCopy(groupNow);
    const p = groupNow.person;
    const target = groupNow.kind === "invite" ? href : groupHref(groupNow.groupId);
    const links: LinkFns = {
      person: () =>
        p ? (
          <Link href={profile(p.id)} className="lbb-name" onClick={dropGroup}>
            {first(p.name)}
          </Link>
        ) : (
          "A friend"
        ),
      group: () => (
        <Link href={groupHref(groupNow.groupId)} className="lbb-name" onClick={dropGroup}>
          {groupNow.groupName}
        </Link>
      ),
    };
    return (
      <div ref={layerRef} className="lbb-layer">
        {place?.badge && groupNow.kind === "invite" && (
          <span aria-hidden="true" className="lbb-badge" style={{ left: place.badge.left, top: place.badge.top }}>
            1
          </span>
        )}
        <div
          role="status"
          className={`lbb ${copy.tone === "win" ? "lbb-win" : ""} ${place?.below ? "lbb-below" : ""}`}
          style={style}
        >
          <div className="lbb-in">
            <Link href={target} className="lbb-main" aria-label={`Open ${groupNow.groupName}`} onClick={dropGroup} />
            {p && (
              <span className="lbb-faces">
                {copy.crown && CROWN}
                <Link href={profile(p.id)} className="lbb-name lbb-face-link" aria-label={p.name} onClick={dropGroup}>
                  <Face person={{ ...p, points: 0 }} you={p.id === youId} />
                </Link>
              </span>
            )}
            <div className="lbb-tx">
              <span className="lbb-t1">{copy.line1(links)}</span>
              <span className="lbb-t2">{copy.line2}</span>
            </div>
            <button type="button" className="lbb-x" aria-label="Dismiss" onClick={dropGroup}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { nudge } = shown!;
  const [pre, post] = nudge.line2.split("{cd}");
  const countdown = formatCountdown(shown!.resetAt - now);

  return (
    <div ref={layerRef} className="lbb-layer">
      {place?.badge && (
        <span aria-hidden="true" className="lbb-badge" style={{ left: place.badge.left, top: place.badge.top }}>
          1
        </span>
      )}
      <div
        role="status"
        className={`lbb ${nudge.tone === "win" ? "lbb-win" : ""} ${place?.below ? "lbb-below" : ""}`}
        style={style}
      >
        <div className="lbb-in">
          <span className="lbb-faces">
            {nudge.crown && CROWN}
            {nudge.faces.map((p) => (
              <Face key={p.id} person={p} you={p.id === youId || p.id === "you"} />
            ))}
          </span>
          <div className="lbb-tx">
            <Link href={href} className="lbb-main" onClick={() => setShown(null)}>
              <span className="lbb-t1">{nudge.line1}</span>
              <span className="lbb-t2">
                {pre}
                {post !== undefined && <b>{countdown}</b>}
                {post}
              </span>
            </Link>
            {nudge.kind === "daily" && (
              <button
                type="button"
                className="lbb-mute"
                onClick={() => {
                  if (userId) muteDaily(userId);
                  setShown(null);
                }}
              >
                Mute daily updates
              </button>
            )}
          </div>
          <span className={`lbb-chip ${nudge.tone === "lose" ? "lbb-chip-red" : ""}`}>
            <span className="sr-only">Your rank </span>#{nudge.rank}
          </span>
          <button type="button" className="lbb-x" aria-label="Dismiss" onClick={() => setShown(null)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
