import { randomUUID } from "node:crypto";
import { sql } from "@/lib/sqlClient";
import { getBlockedEitherWayIds, REPORT_REASONS, type ReportReason } from "@/lib/db";
import {
  compute,
  groupRow,
  isJoined,
  type GroupRow,
} from "@/lib/groups";
import {
  MAX_CHAT_CHARS,
  MAX_SPOT_NOTE_CHARS,
  type ChatEvent,
  type ChatMessage,
  type ChatPerson,
  type ChatSummary,
} from "@/lib/groupChallenges";

/**
 * Group chat, server side. Server-only.
 *
 * Every function here assumes the caller has already passed `groupsUser()`
 * (the leaderboard-nudge gate) in its route, and each one checks membership
 * itself. Messages from anyone the viewer has blocked, in either direction,
 * are left out of every read. Game lines (challenge completions, round start
 * and end) are never stored: they are derived from the same scoring the
 * scoreboard uses, and from challenge_group_rounds.
 */

const PAGE = 100;
const iso = (v: Date | string) => new Date(v).toISOString();
const clean = (s: string) => s.replaceAll("\0", "").trim();

type MsgRow = {
  id: string;
  user_id: string;
  kind: string;
  body: string;
  created_at: Date | string;
  name: string;
  avatar_url: string | null;
  restaurant_id: string | null;
  rname: string | null;
  cuisine: string | null;
  neighborhood: string | null;
  lat: number | null;
  lng: number | null;
  photo: string | null;
  dish_id: string | null;
  dname: string | null;
};

/** The newest messages, oldest first, with who is in on each suggested spot. */
export async function chatMessages(groupId: string, viewerId: string): Promise<ChatMessage[] | null> {
  if (!(await isJoined(groupId, viewerId))) return null;
  const blocked = await getBlockedEitherWayIds(viewerId);
  const rows = (await sql`
    SELECT * FROM (
      SELECT msg.id, msg.user_id, msg.kind, msg.body, msg.created_at, u.name, u.avatar_url, msg.restaurant_id,
             r.name AS rname, r.cuisine, r.neighborhood, r.lat, r.lng, r.photo,
             msg.dish_id, d.name AS dname
      FROM challenge_group_messages msg
      JOIN users u ON u.id = msg.user_id
      LEFT JOIN restaurants r ON r.id = msg.restaurant_id
      LEFT JOIN dishes d ON d.id = msg.dish_id AND d.restaurant_id = msg.restaurant_id
      WHERE msg.group_id = ${groupId} AND msg.deleted_at IS NULL AND msg.user_id <> ALL(${blocked})
      ORDER BY msg.created_at DESC LIMIT ${PAGE}
    ) recent ORDER BY created_at ASC`) as MsgRow[];
  const spotIds = rows.filter((r) => r.kind === "spot").map((r) => r.id);
  const ins = new Map<string, ChatPerson[]>();
  if (spotIds.length) {
    const found = await sql`
      SELECT si.message_id, u.id, u.name, u.avatar_url
      FROM challenge_group_spot_ins si JOIN users u ON u.id = si.user_id
      WHERE si.message_id = ANY(${spotIds}) AND si.user_id <> ALL(${blocked})
      ORDER BY si.created_at ASC`;
    for (const f of found) {
      const list = ins.get(f.message_id as string) ?? [];
      list.push({ id: f.id as string, name: f.name as string, avatarUrl: (f.avatar_url as string | null) ?? undefined });
      ins.set(f.message_id as string, list);
    }
  }
  return rows.map((r) => {
    const base: ChatMessage = {
      id: r.id,
      kind: r.kind === "spot" ? "spot" : "text",
      userId: r.user_id,
      name: r.name,
      avatarUrl: r.avatar_url ?? undefined,
      body: r.body,
      createdAt: iso(r.created_at),
      mine: r.user_id === viewerId,
    };
    if (base.kind === "spot" && r.restaurant_id) {
      const who = ins.get(r.id) ?? [];
      base.spot = {
        restaurantId: r.restaurant_id,
        name: r.rname ?? "A spot",
        cuisine: r.cuisine,
        neighborhood: r.neighborhood,
        lat: r.lat,
        lng: r.lng,
        photoUrl: r.photo ?? undefined,
        dish: r.dish_id && r.dname ? { id: r.dish_id, name: r.dname } : undefined,
        ins: who,
        youIn: who.some((p) => p.id === viewerId),
      };
    }
    return base;
  });
}

/**
 * Game lines, worked out on read: each post that took a challenge over its
 * target (from the same per-post breakdown the Feed tab uses), and the start
 * and end of every round.
 */
export async function chatEvents(g: GroupRow, viewerId: string, since?: string): Promise<ChatEvent[]> {
  const blocked = new Set(await getBlockedEitherWayIds(viewerId));
  const { feed } = await compute(g, new Map());
  const out: ChatEvent[] = [];
  for (const p of feed) {
    if (blocked.has(p.userId)) continue;
    for (const b of p.bonuses) {
      out.push({
        id: `c:${p.id}:${b.key}`,
        at: p.createdAt,
        userId: p.userId,
        lead: `${p.userId === viewerId ? "You" : p.name.split(" ")[0]} finished`,
        em: `${b.label} · +${b.bonus}`,
      });
    }
  }
  const left = await sql`
    SELECT l.id, l.user_id, l.left_at, u.name FROM challenge_group_leaves l JOIN users u ON u.id = l.user_id
    WHERE l.group_id = ${g.id}`;
  for (const l of left) {
    if (blocked.has(l.user_id as string)) continue;
    out.push({ id: `lv:${l.id}`, at: iso(l.left_at as string), userId: l.user_id as string, lead: `${(l.name as string).split(" ")[0]} left the group`, em: "" });
  }
  const rounds = await sql`
    SELECT round_number, started_at, ends_at FROM challenge_group_rounds WHERE group_id = ${g.id}`;
  const seen = new Set<number>();
  for (const r of rounds) {
    const n = r.round_number as number;
    seen.add(n);
    out.push({ id: `rs:${n}`, at: iso(r.started_at as string), lead: `Round ${n} started`, em: "" });
    out.push({ id: `re:${n}`, at: iso(r.ends_at as string), lead: `Round ${n} ended`, em: "" });
  }
  if (!g.lobby && !seen.has(g.round_number)) {
    out.push({ id: `rs:${g.round_number}`, at: iso(g.round_started_at), lead: `Round ${g.round_number} started`, em: "" });
    if (new Date(g.round_ends_at).getTime() <= Date.now()) {
      out.push({ id: `re:${g.round_number}`, at: iso(g.round_ends_at), lead: `Round ${g.round_number} ended`, em: "" });
    }
  }
  return out.filter((e) => !since || e.at >= since).sort((a, b) => a.at.localeCompare(b.at));
}

/** Everything one chat poll returns. `events` only when asked for. */
export async function chatRead(
  groupId: string,
  viewerId: string,
  withEvents: boolean,
): Promise<{ messages: ChatMessage[]; events?: ChatEvent[]; unread: number } | null> {
  const messages = await chatMessages(groupId, viewerId);
  if (!messages) return null;
  const unread = (await unreadFor(viewerId, [groupId])).get(groupId)?.unread ?? 0;
  if (!withEvents) return { messages, unread };
  const g = await groupRow(groupId);
  if (!g) return null;
  // Only game lines from the span the loaded messages cover.
  const since = messages.length >= PAGE ? messages[0].createdAt : undefined;
  return { messages, events: await chatEvents(g, viewerId, since), unread };
}

export type SendInput = { body?: unknown; restaurantId?: unknown; dishId?: unknown; dishName?: unknown; note?: unknown };

export async function sendMessage(
  groupId: string,
  userId: string,
  input: SendInput,
): Promise<{ id: string } | { error: string; status: number }> {
  if (!(await isJoined(groupId, userId))) return { error: "Not found.", status: 404 };
  const g = await groupRow(groupId);
  if (!g || g.ended_at) return { error: "This group has ended.", status: 409 };
  const id = randomUUID();
  if (typeof input.restaurantId === "string" && input.restaurantId) {
    const rows = await sql`SELECT id FROM restaurants WHERE id = ${input.restaurantId} AND listed`;
    if (!rows.length) return { error: "We couldn't find that restaurant.", status: 404 };
    const note = typeof input.note === "string" ? clean(input.note).slice(0, MAX_SPOT_NOTE_CHARS) : "";
    // A dish rides along only if it is on this restaurant's menu: by id, or by name when the sender only has the name.
    let dishId: string | null = null;
    if (typeof input.dishId === "string" && input.dishId) {
      const d = await sql`SELECT id FROM dishes WHERE id = ${input.dishId} AND restaurant_id = ${input.restaurantId}`;
      if (!d.length) return { error: "That dish isn't on this menu.", status: 404 };
      dishId = d[0].id as string;
    } else if (typeof input.dishName === "string" && clean(input.dishName)) {
      const d = await sql`
        SELECT id FROM dishes WHERE restaurant_id = ${input.restaurantId} AND lower(name) = lower(${clean(input.dishName).slice(0, 200)})
        ORDER BY sort_order LIMIT 1`;
      dishId = d.length ? (d[0].id as string) : null;
    }
    await sql`
      INSERT INTO challenge_group_messages (id, group_id, user_id, kind, body, restaurant_id, dish_id)
      VALUES (${id}, ${groupId}, ${userId}, 'spot', ${note}, ${input.restaurantId}, ${dishId})`;
    return { id };
  }
  const body = typeof input.body === "string" ? clean(input.body) : "";
  if (!body) return { error: "Type a message first.", status: 400 };
  if (body.length > MAX_CHAT_CHARS) return { error: `Keep it under ${MAX_CHAT_CHARS} characters.`, status: 400 };
  await sql`
    INSERT INTO challenge_group_messages (id, group_id, user_id, kind, body)
    VALUES (${id}, ${groupId}, ${userId}, 'text', ${body})`;
  return { id };
}

async function liveMessage(groupId: string, messageId: string) {
  const rows = await sql`
    SELECT id, user_id, kind FROM challenge_group_messages
    WHERE id = ${messageId} AND group_id = ${groupId} AND deleted_at IS NULL`;
  return (rows[0] as { id: string; user_id: string; kind: string } | undefined) ?? null;
}

/** Soft delete; only the sender can. */
export async function deleteMessage(groupId: string, messageId: string, userId: string) {
  if (!(await isJoined(groupId, userId))) return { error: "Not found.", status: 404 } as const;
  const m = await liveMessage(groupId, messageId);
  if (!m) return { error: "Not found.", status: 404 } as const;
  if (m.user_id !== userId) return { error: "You can only delete your own messages.", status: 403 } as const;
  await sql`UPDATE challenge_group_messages SET deleted_at = now() WHERE id = ${messageId} AND user_id = ${userId}`;
  return { ok: true } as const;
}

/** I'm in on a suggested spot, on or off. */
export async function setIn(groupId: string, messageId: string, userId: string, on: boolean) {
  if (!(await isJoined(groupId, userId))) return { error: "Not found.", status: 404 } as const;
  const m = await liveMessage(groupId, messageId);
  if (!m || m.kind !== "spot") return { error: "Not found.", status: 404 } as const;
  if (on) {
    await sql`INSERT INTO challenge_group_spot_ins (message_id, user_id) VALUES (${messageId}, ${userId}) ON CONFLICT DO NOTHING`;
  } else {
    await sql`DELETE FROM challenge_group_spot_ins WHERE message_id = ${messageId} AND user_id = ${userId}`;
  }
  return { ok: true } as const;
}

export async function reportMessage(groupId: string, messageId: string, userId: string, reason: unknown, note: unknown) {
  if (typeof reason !== "string" || !REPORT_REASONS.includes(reason as ReportReason)) {
    return { error: "Pick a reason.", status: 400 } as const;
  }
  if (!(await isJoined(groupId, userId))) return { error: "Not found.", status: 404 } as const;
  const m = await liveMessage(groupId, messageId);
  if (!m) return { error: "That message is no longer here.", status: 404 } as const;
  if (m.user_id === userId) return { error: "You can't report your own message.", status: 400 } as const;
  const text = typeof note === "string" && clean(note) ? clean(note).slice(0, 500) : null;
  // A second report from the same person is answered the same as the first.
  await sql`
    INSERT INTO challenge_group_message_reports (id, message_id, reporter_id, reason, note)
    VALUES (${randomUUID()}, ${messageId}, ${userId}, ${reason}, ${text})
    ON CONFLICT (message_id, reporter_id) DO NOTHING`;
  return { ok: true } as const;
}

export async function markRead(groupId: string, userId: string) {
  await sql`
    UPDATE challenge_group_members SET last_read_at = now()
    WHERE group_id = ${groupId} AND user_id = ${userId} AND status = 'joined'`;
}

/** Unread count and the latest line for each of these groups, from this viewer's side. */
export async function unreadFor(viewerId: string, groupIds: string[]): Promise<Map<string, ChatSummary>> {
  const out = new Map<string, ChatSummary>();
  if (!groupIds.length) return out;
  const blocked = await getBlockedEitherWayIds(viewerId);
  const counts = await sql`
    SELECT m.group_id, count(msg.id)::int AS n
    FROM challenge_group_members m
    LEFT JOIN challenge_group_messages msg
      ON msg.group_id = m.group_id AND msg.deleted_at IS NULL AND msg.user_id <> m.user_id
         AND msg.user_id <> ALL(${blocked})
         AND msg.created_at > COALESCE(m.last_read_at, m.joined_at, m.created_at)
    WHERE m.user_id = ${viewerId} AND m.status = 'joined' AND m.group_id = ANY(${groupIds})
    GROUP BY m.group_id`;
  for (const c of counts) out.set(c.group_id as string, { unread: c.n as number, latest: null });
  const latest = await sql`
    SELECT DISTINCT ON (msg.group_id) msg.group_id, msg.kind, msg.body, msg.user_id, u.name, r.name AS rname, d.name AS dname
    FROM challenge_group_messages msg
    JOIN users u ON u.id = msg.user_id
    LEFT JOIN restaurants r ON r.id = msg.restaurant_id
    LEFT JOIN dishes d ON d.id = msg.dish_id AND d.restaurant_id = msg.restaurant_id
    WHERE msg.group_id = ANY(${groupIds}) AND msg.deleted_at IS NULL AND msg.user_id <> ALL(${blocked})
    ORDER BY msg.group_id, msg.created_at DESC`;
  for (const l of latest) {
    const cur = out.get(l.group_id as string) ?? { unread: 0, latest: null };
    const spot = l.kind === "spot";
    cur.latest = {
      name: l.user_id === viewerId ? "You" : (l.name as string).split(" ")[0],
      text: spot
        ? l.dname
          ? `${l.dname as string} at ${(l.rname as string | null) ?? "a spot"}`
          : ((l.rname as string | null) ?? "a spot")
        : (l.body as string),
      spot,
    };
    out.set(l.group_id as string, cur);
  }
  return out;
}

/** Every joined, un-ended group of this viewer, for the unread totals. */
export async function myGroupIds(userId: string): Promise<string[]> {
  const rows = await sql`
    SELECT g.id FROM challenge_groups g JOIN challenge_group_members m ON m.group_id = g.id
    WHERE m.user_id = ${userId} AND m.status = 'joined' AND g.ended_at IS NULL`;
  return rows.map((r) => r.id as string);
}
