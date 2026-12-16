/**
 * Group Challenges updates for the Friends-tab bubble (components/
 * LeaderboardBubble.tsx). Client-safe: wire types, the merge/ordering rule and
 * the small localStorage memory that makes each update show once.
 *
 * The server (lib/groupUpdates.ts, GET /api/groups/updates) sends facts. The
 * one update it cannot know, "<Name> passed you", is worked out here from the
 * group standings against the order stored at the previous open.
 */

export type GroupUpdateKind = "invite" | "over" | "started" | "passed" | "ends" | "finished";

/** Lower is more important: invites > round over/winner > started > passed you > ends soon > challenge finished. */
export const KIND_PRIORITY: Record<GroupUpdateKind, number> = {
  invite: 0,
  over: 1,
  started: 2,
  passed: 3,
  ends: 4,
  finished: 5,
};

/** At most this many group updates are queued per page load. */
export const MAX_GROUP_UPDATES = 2;

export type UpdatePerson = { id: string; name: string; avatarUrl?: string };

export type GroupUpdate = {
  /** Stable per event, so a shown update never shows twice. */
  id: string;
  kind: GroupUpdateKind;
  groupId: string;
  groupName: string;
  /** The face and the tappable name: inviter, winner, leader, passer, finisher. */
  person?: UpdatePerson;
  /** over: the viewer won. */
  you?: boolean;
  /** over: nobody scored. */
  noWinner?: boolean;
  /** ends: which day the round closes. */
  endsDay?: "today" | "tomorrow";
  /** finished: the challenge and its bonus. */
  label?: string;
  bonus?: number;
  /** passed: how far ahead of you they are, in points. */
  ahead?: number;
  round?: number;
};

export type Standing = { groupId: string; groupName: string; round: number; order: (UpdatePerson & { points: number })[] };

export type UpdatesResponse = { enabled?: boolean; you?: string; updates?: GroupUpdate[]; standings?: Standing[] };

const SEEN_KEY = (userId: string) => `pm-group-bubble-seen:${userId}`;
const RANK_KEY = (userId: string) => `pm-group-bubble-ranks:${userId}`;
const SEEN_CAP = 300;

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Blocked or full: the update may show again, which is harmless. */
  }
}

export function readSeen(userId: string): Set<string> {
  const v = read<string[]>(SEEN_KEY(userId));
  return new Set(Array.isArray(v) ? v : []);
}

export function markSeen(userId: string, id: string) {
  const seen = readSeen(userId);
  seen.add(id);
  write(SEEN_KEY(userId), [...seen].slice(-SEEN_CAP));
}

/**
 * "<Name> passed you": someone who was below you at the last open and is above
 * you now, in a live group. One per group (the highest of them), and only on a
 * strict points lead so a tie never reads as a pass. Stores the new order.
 */
export function detectPasses(userId: string, standings: Standing[]): GroupUpdate[] {
  const prev = read<Record<string, string[]>>(RANK_KEY(userId)) ?? {};
  const next: Record<string, string[]> = {};
  const out: GroupUpdate[] = [];
  for (const s of standings) {
    const key = `${s.groupId}:${s.round}`;
    const ids = s.order.map((p) => p.id);
    next[key] = ids;
    const before = prev[key];
    const youNow = s.order.findIndex((p) => p.id === userId);
    if (!before || youNow < 0) continue;
    const youBefore = before.indexOf(userId);
    if (youBefore < 0) continue;
    const you = s.order[youNow];
    for (let i = 0; i < youNow; i++) {
      const p = s.order[i];
      const was = before.indexOf(p.id);
      if (was > youBefore && p.points > you.points) {
        out.push({
          id: `pass:${s.groupId}:${s.round}:${p.id}:${p.points}`,
          kind: "passed",
          groupId: s.groupId,
          groupName: s.groupName,
          person: { id: p.id, name: p.name, avatarUrl: p.avatarUrl },
          ahead: p.points - you.points,
          round: s.round,
        });
        break;
      }
    }
  }
  write(RANK_KEY(userId), next);
  return out;
}

/** Unseen updates, most important first, at most MAX_GROUP_UPDATES. */
export function pickUpdates(userId: string, all: GroupUpdate[]): GroupUpdate[] {
  const seen = readSeen(userId);
  return all
    .filter((u) => !seen.has(u.id))
    .sort((a, b) => KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind])
    .slice(0, MAX_GROUP_UPDATES);
}

/** Invites, round results and starts come before the weekly-board bubble; the rest come after it. */
export function isUrgent(u: GroupUpdate): boolean {
  return KIND_PRIORITY[u.kind] <= KIND_PRIORITY.started;
}
