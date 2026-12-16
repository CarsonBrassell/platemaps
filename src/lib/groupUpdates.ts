import { sql } from "@/lib/sqlClient";
import { getBlockedEitherWayIds } from "@/lib/db";
import { compute, laDay, type GroupRow } from "@/lib/groups";
import type { GroupUpdate, Standing } from "@/lib/groupBubble";

/**
 * What the Friends-tab bubble may say about my groups. Server-only; reached
 * through GET /api/groups/updates behind the same gate as every group route.
 *
 * Everything is computed from existing rows and timestamps, nothing is stored
 * here: whether an update has already been shown is the browser's memory
 * (lib/groupBubble.ts). Recent-only windows keep an old event from surfacing.
 */

const DAY = 86_400_000;
/** How long after the fact a start or a result is still news. */
const NEWS_MS = 3 * DAY;
/** A challenge finish is news for a day. */
const FINISH_MS = DAY;
/** "Ends today/tomorrow" is only worth saying inside this window. */
const ENDS_WINDOW_MS = 36 * 3_600_000;

const ms = (v: Date | string) => new Date(v).getTime();

export async function groupUpdatesFor(userId: string): Promise<{ updates: GroupUpdate[]; standings: Standing[] }> {
  const blocked = new Set(await getBlockedEitherWayIds(userId));
  const now = new Date();
  const updates: GroupUpdate[] = [];
  const standings: Standing[] = [];

  const invites = await sql`
    SELECT g.id, g.name, m.created_at, u.id AS by_id, u.name AS by_name, u.avatar_url AS by_avatar
    FROM challenge_group_members m
    JOIN challenge_groups g ON g.id = m.group_id
    LEFT JOIN users u ON u.id = m.invited_by
    WHERE m.user_id = ${userId} AND m.status = 'invited' AND g.ended_at IS NULL
    ORDER BY m.created_at DESC`;
  for (const r of invites) {
    if (r.by_id && blocked.has(r.by_id as string)) continue;
    updates.push({
      id: `inv:${r.id}:${ms(r.created_at as string)}`,
      kind: "invite",
      groupId: r.id as string,
      groupName: r.name as string,
      person: r.by_id
        ? { id: r.by_id as string, name: r.by_name as string, avatarUrl: (r.by_avatar as string | null) ?? undefined }
        : undefined,
    });
  }

  const groups = (await sql`
    SELECT g.* FROM challenge_groups g JOIN challenge_group_members m ON m.group_id = g.id
    WHERE m.user_id = ${userId} AND m.status = 'joined' AND g.ended_at IS NULL AND g.lobby = false`) as GroupRow[];

  for (const g of groups) {
    const startMs = ms(g.round_started_at);
    const endMs = ms(g.round_ends_at);
    const over = now.getTime() >= endMs;
    const { members, feed } = await compute(g, new Map());
    const live = members.filter((m) => !blocked.has(m.id));
    const leader = members.find((m) => m.id === g.leader_id);
    const leaderPerson = leader ? { id: leader.id, name: leader.name, avatarUrl: leader.avatarUrl } : undefined;
    const base = { groupId: g.id, groupName: g.name, round: g.round_number };

    if (over) {
      if (now.getTime() - endMs <= NEWS_MS) {
        const frozen = await sql`
          SELECT winner_id FROM challenge_group_rounds WHERE group_id = ${g.id} AND round_number = ${g.round_number}`;
        const winnerId = frozen.length ? ((frozen[0].winner_id as string | null) ?? null) : members[0]?.points > 0 ? members[0].id : null;
        const winner = winnerId ? members.find((m) => m.id === winnerId) : undefined;
        updates.push({
          ...base,
          id: `over:${g.id}:${g.round_number}`,
          kind: "over",
          noWinner: !winner,
          you: winner?.id === userId,
          person: winner && !blocked.has(winner.id) ? { id: winner.id, name: winner.name, avatarUrl: winner.avatarUrl } : undefined,
        });
      }
      continue;
    }

    if (g.leader_id !== userId && now.getTime() - startMs <= NEWS_MS && startMs <= now.getTime()) {
      updates.push({ ...base, id: `start:${g.id}:${g.round_number}`, kind: "started", person: leaderPerson });
    }

    const left = endMs - now.getTime();
    if (left > 0 && left <= ENDS_WINDOW_MS) {
      const endDay = laDay(new Date(endMs));
      const endsDay = endDay === laDay(now) ? "today" : endDay === laDay(new Date(now.getTime() + DAY)) ? "tomorrow" : null;
      if (endsDay) updates.push({ ...base, id: `end:${g.id}:${g.round_number}`, kind: "ends", endsDay, person: leaderPerson });
    }

    const recent = feed
      .filter((p) => p.userId !== userId && !blocked.has(p.userId) && p.bonuses.length && now.getTime() - ms(p.createdAt) <= FINISH_MS)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (recent) {
      const b = recent.bonuses[0];
      updates.push({
        ...base,
        id: `fin:${recent.id}:${b.key}`,
        kind: "finished",
        person: { id: recent.userId, name: recent.name, avatarUrl: recent.avatarUrl },
        label: b.label,
        bonus: b.bonus,
      });
    }

    standings.push({
      groupId: g.id,
      groupName: g.name,
      round: g.round_number,
      order: live.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl, points: m.points })),
    });
  }
  return { updates, standings };
}
