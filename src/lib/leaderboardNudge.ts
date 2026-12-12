import { laDayKey } from "@/lib/weekWindow";

/**
 * What the Friends-tab bubble says, decided from the weekly friends standings
 * and a small memory kept in this browser. Pure: no React, no storage, no
 * clock of its own, so scripts/check-weekly-nudges.mjs can drive every case.
 *
 * Two kinds of bubble:
 *
 * - **Monday results** (`monday`): the first open of a new week shows last
 *   week's final result once. Always shows. It cannot be muted.
 * - **Daily** (`daily`): at most one a day, only when something moved since
 *   the previous open, in this priority order: you took #1; someone passed
 *   you; #1 changed hands between friends; you are within striking distance
 *   of #1; you are last with under a day left. Mutable.
 *
 * Copy speaks in Plate Points, never plates, and in rivalry: stinging, never
 * insulting. No friend count appears anywhere, only ranks and names.
 */

export type Person = { id: string; name: string; avatarUrl?: string; points: number };

export type Tone = "win" | "lose" | "neutral";

export type Nudge = {
  /** Stable per situation, so a dismissed bubble stays dismissed. */
  id: string;
  kind: "monday" | "daily";
  tone: Tone;
  /** The faces on the bubble, first is the subject. */
  faces: Person[];
  /** A crown over the first face: the viewer won. */
  crown: boolean;
  line1: string;
  /** `{cd}` marks where the live countdown to the weekly reset goes. */
  line2: string;
  /** The viewer's rank, for the chip. */
  rank: number;
};

export type Memory = {
  /** The week (its start, ISO) whose Monday results were last shown. */
  mondayFor?: string;
  /** The Los Angeles day a daily bubble was last shown. */
  dailyDay?: string;
  /** Daily bubbles are muted. Monday results never are. */
  muted?: boolean;
  /** Standings at the previous open, for "since you last looked". */
  snap?: { week: string; order: string[]; points: Record<string, number> };
};

export type Standings = {
  youId: string;
  /** The viewer and every friend, this week's points. */
  thisWeek: Person[];
  /** The same people, last week's final points. */
  lastWeek: Person[];
  /** Start of this week, ISO: the key that says which week a snapshot belongs to. */
  weekStart: string;
  /** The reset instant. */
  weekEnd: number;
  now: number;
};

/** First name, for copy. */
export function first(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/**
 * Rank order: most points first; ties put the viewer first (a tie never reads
 * as a loss), then by name so the order is stable between opens. The same
 * rule as the board (components/mobile/PhoneFriendsLeaderboard rankSeats).
 */
export function order(people: Person[], youId: string): Person[] {
  return [...people].sort(
    (a, b) =>
      b.points - a.points ||
      (a.id === youId ? -1 : b.id === youId ? 1 : a.name.localeCompare(b.name)),
  );
}

/** A day inside which the board counts as "about to close". */
const LAST_PLACE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** How near #1 counts as striking distance, in points. */
export const CLOSE_POINTS = 10;

const plural = (n: number) => `${n} ${n === 1 ? "point" : "points"}`;

function mondayResult(s: Standings): Nudge | null {
  const ranked = order(s.lastWeek, s.youId);
  const winner = ranked[0];
  const you = ranked.findIndex((p) => p.id === s.youId);
  if (!winner || you < 0 || winner.points <= 0) return null;
  const rank = you + 1;
  if (rank === 1) {
    return {
      id: `monday:${s.weekStart}`,
      kind: "monday",
      tone: "win",
      faces: [ranked[you]],
      crown: true,
      line1: "You won the week",
      line2: "Defend it · {cd} left",
      rank,
    };
  }
  return {
    id: `monday:${s.weekStart}`,
    kind: "monday",
    tone: "lose",
    faces: [winner],
    crown: false,
    line1: `${first(winner.name)} won the week`,
    line2: `You finished #${rank} · new week {cd} left`,
    rank,
  };
}

function dailyEvent(s: Standings, snap: NonNullable<Memory["snap"]>): Nudge | null {
  const now = order(s.thisWeek, s.youId);
  if (now.length < 2 || now.every((p) => p.points <= 0)) return null;
  const youIdx = now.findIndex((p) => p.id === s.youId);
  if (youIdx < 0) return null;
  const you = now[youIdx];
  const rank = youIdx + 1;
  const leader = now[0];

  const present = new Set(now.map((p) => p.id));
  const before = snap.order.filter((id) => present.has(id));
  const beforeYou = before.indexOf(s.youId);
  if (beforeYou < 0) return null;
  const changed =
    now.some((p) => (snap.points[p.id] ?? p.points) !== p.points) ||
    before.join() !== now.map((p) => p.id).filter((id) => before.includes(id)).join();
  if (!changed) return null;

  const byId = new Map(now.map((p) => [p.id, p]));
  const prevLeader = byId.get(before[0]);

  /* 1. You took #1. */
  if (rank === 1 && beforeYou !== 0 && prevLeader && prevLeader.id !== you.id && leader.points > 0) {
    return {
      id: `d:took1:${leader.id}:${prevLeader.id}`,
      kind: "daily",
      tone: "win",
      faces: [you],
      crown: true,
      line1: `You took #1 from ${first(prevLeader.name)}`,
      line2: "Defend it · {cd} left",
      rank,
    };
  }

  /* 2. Someone who was behind you is now strictly ahead. */
  const passers = now.filter((p) => {
    if (p.id === s.youId || p.points <= you.points) return false;
    const was = before.indexOf(p.id);
    return was > beforeYou;
  });
  if (passers.length > 0) {
    const passer = passers[0]; /* `now` is ranked, so this is the highest of them. */
    const toPass = passer.points - you.points + 1;
    return {
      id: `d:passed:${passer.id}`,
      kind: "daily",
      tone: "lose",
      faces: [passer],
      crown: false,
      line1: `${first(passer.name)} passed you`,
      line2: `You're #${rank} · ${plural(toPass)} to pass ${first(passer.name)}`,
      rank,
    };
  }

  /* 3. #1 changed hands between two friends. */
  if (prevLeader && leader.id !== prevLeader.id && leader.id !== s.youId && prevLeader.id !== s.youId) {
    return {
      id: `d:swap:${leader.id}:${prevLeader.id}`,
      kind: "daily",
      tone: "neutral",
      faces: [leader, prevLeader],
      crown: false,
      line1: `${first(leader.name)} took #1 from ${first(prevLeader.name)}`,
      line2: `You're #${rank} · {cd} left`,
      rank,
    };
  }

  /* 4. Within striking distance of #1. */
  const gap = leader.points - you.points;
  if (rank > 1 && gap > 0 && gap <= CLOSE_POINTS) {
    return {
      id: `d:close:${leader.id}`,
      kind: "daily",
      tone: "neutral",
      faces: [leader],
      crown: false,
      line1: `${plural(gap)} from #1`,
      line2: `${first(leader.name)} leads · {cd} left`,
      rank,
    };
  }

  /* 5. Last, with under a day to go. */
  const ahead = now[youIdx - 1];
  if (
    rank === now.length &&
    ahead &&
    ahead.points > you.points &&
    s.weekEnd - s.now < LAST_PLACE_WINDOW_MS
  ) {
    return {
      id: "d:last",
      kind: "daily",
      tone: "lose",
      faces: [ahead],
      crown: false,
      line1: "Last place at midnight",
      line2: `${first(ahead.name)} is ${plural(ahead.points - you.points)} ahead · {cd}`,
      rank,
    };
  }

  /* 6. Anything else that moved: whoever gained the most since the last open. */
  const gains = now
    .map((p) => ({ p, d: p.points - (snap.points[p.id] ?? p.points) }))
    .filter((g) => g.d > 0)
    .sort((a, b) => b.d - a.d || (a.p.id === s.youId ? -1 : b.p.id === s.youId ? 1 : 0));
  const top = gains[0];
  const subject = top?.p ?? leader;
  const isYou = subject.id === s.youId;
  const line1 = top
    ? `${isYou ? "You" : first(subject.name)} gained ${plural(top.d)}`
    : "The board changed";
  let line2: string;
  if (rank === 1) {
    const second = now[1];
    const lead = you.points - second.points;
    line2 = lead > 0 ? `You're #1 · ${plural(lead)} ahead of ${first(second.name)}` : `Tied with ${first(second.name)} for #1 · {cd} left`;
  } else {
    const ahead1 = now[youIdx - 1];
    line2 = `You're #${rank} · ${plural(ahead1.points - you.points + 1)} to pass ${first(ahead1.name)}`;
  }
  return {
    id: `d:moved:${subject.id}`,
    kind: "daily",
    tone: isYou ? "win" : "neutral",
    faces: [subject],
    crown: false,
    line1,
    line2,
    rank,
  };
}

/**
 * The bubble for this open, if any, and the memory to store after it. The
 * snapshot always advances so the next open compares against this one; the
 * Monday and daily marks advance only when their bubble is the one shown.
 */
export function decide(s: Standings, memory: Memory | null): { nudge: Nudge | null; memory: Memory } {
  const prev: Memory = memory ?? {};
  const today = laDayKey(new Date(s.now));
  const next: Memory = {
    ...prev,
    snap: {
      week: s.weekStart,
      order: order(s.thisWeek, s.youId).map((p) => p.id),
      points: Object.fromEntries(s.thisWeek.map((p) => [p.id, p.points])),
    },
  };

  /* No friends: nothing to say. `thisWeek` includes the viewer. */
  if (Math.max(s.thisWeek.length, s.lastWeek.length) < 2) return { nudge: null, memory: next };

  let nudge: Nudge | null = null;
  if (prev.mondayFor !== s.weekStart) {
    nudge = mondayResult(s);
    /* A week with no result to report is still "seen", or every open of an
       idle week would look again. */
    next.mondayFor = s.weekStart;
    if (nudge) next.dailyDay = today;
  }
  if (!nudge && !prev.muted && prev.snap?.week === s.weekStart) {
    if (prev.dailyDay === today) {
      /* Today's bubble was already shown: keep the baseline where it was, so a
         change made after it is still news at tomorrow's first open. */
      next.snap = prev.snap;
    } else {
      nudge = dailyEvent(s, prev.snap);
      if (nudge) next.dailyDay = today;
    }
  }
  return { nudge, memory: next };
}

const KEY = (userId: string) => `pm:lb-nudge:v1:${userId}`;

export function readMemory(userId: string): Memory | null {
  try {
    const raw = window.localStorage.getItem(KEY(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Memory) : null;
  } catch {
    return null;
  }
}

export function writeMemory(userId: string, memory: Memory) {
  try {
    window.localStorage.setItem(KEY(userId), JSON.stringify(memory));
  } catch {
    /* Blocked or full: the next open is simply a first open. */
  }
}

/** Mutes daily bubbles for good (until the key is cleared); Monday results ignore it. */
export function muteDaily(userId: string) {
  writeMemory(userId, { ...(readMemory(userId) ?? {}), muted: true });
}

/* ---------------------------------------------------------------------------
 * Development preview
 * ------------------------------------------------------------------------ */

export const DEV_SCENARIOS = [
  "monday-lost",
  "monday-won",
  "passed",
  "took1",
  "friend1",
  "close",
  "last",
] as const;
export type DevScenario = (typeof DEV_SCENARIOS)[number];

/**
 * A forced scenario for `?lbBubble=<name>` on localhost, with seeded people so
 * the bubble can be looked at without real data. `scenarioNudge` is only ever
 * called from behind `process.env.NODE_ENV !== "production"` in the component,
 * which the production build replaces with a constant, so none of this runs
 * (or ships reachable) in production.
 */
export function scenarioNudge(name: string): Nudge | null {
  const P = (id: string, n: string, points: number): Person => ({ id, name: n, points });
  const you = P("you", "Calvin Lensink", 0);
  const carson = P("carson", "Carson Brassell", 0);
  const maya = P("maya", "Maya Ortiz", 0);
  const jordan = P("jordan", "Jordan Pike", 0);
  const standings = (
    kind: "this" | "last",
    pts: Record<string, number>,
    snapOrder: string[],
    snapPts: Record<string, number>,
  ): { s: Standings; m: Memory } => {
    const people = [you, carson, maya, jordan].map((p) => ({ ...p, points: pts[p.id] ?? 0 }));
    const weekStart = "dev-week";
    const s: Standings = {
      youId: "you",
      thisWeek: kind === "this" ? people : [],
      lastWeek: kind === "last" ? people : [],
      weekStart,
      weekEnd: Date.now() + 6 * 86400000 + 23 * 3600000,
      now: Date.now(),
    };
    return { s, m: { mondayFor: "older", snap: { week: weekStart, order: snapOrder, points: snapPts } } };
  };
  const run = (x: { s: Standings; m: Memory }) => decide(x.s, x.m).nudge;

  switch (name) {
    case "monday-lost":
      return run(standings("last", { carson: 14, maya: 11, jordan: 9, you: 6 }, [], {}));
    case "monday-won":
      return run(standings("last", { you: 16, maya: 12, carson: 9, jordan: 3 }, [], {}));
    case "passed":
      return run(
        standings("this", { maya: 12, carson: 11, you: 8, jordan: 3 }, ["maya", "you", "carson", "jordan"], {
          maya: 12, you: 8, carson: 6, jordan: 3,
        }),
      );
    case "took1":
      return run(
        standings("this", { you: 13, carson: 11, maya: 9, jordan: 3 }, ["carson", "you", "maya", "jordan"], {
          carson: 11, you: 8, maya: 9, jordan: 3,
        }),
      );
    case "friend1":
      return run(
        standings("this", { maya: 14, jordan: 13, you: 5, carson: 4 }, ["jordan", "maya", "you", "carson"], {
          jordan: 12, maya: 10, you: 5, carson: 4,
        }),
      );
    case "close":
      return run(
        standings("this", { maya: 12, you: 6, carson: 4, jordan: 3 }, ["maya", "you", "carson", "jordan"], {
          maya: 9, you: 6, carson: 4, jordan: 3,
        }),
      );
    case "last":
      /* Last place only fires inside the final day, so the seeded week ends in 5h. */
      {
        const x = standings("this", { maya: 20, carson: 9, jordan: 6, you: 3 }, ["maya", "carson", "jordan", "you"], {
          maya: 18, carson: 9, jordan: 6, you: 3,
        });
        x.s.weekEnd = Date.now() + 5 * 3600000 + 12 * 60000;
        return run(x);
      }
    default:
      return null;
  }
}
