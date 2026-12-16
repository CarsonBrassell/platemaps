import { randomUUID } from "node:crypto";
import { sql } from "@/lib/sqlClient";
import { isLeaderboardNudgeUser } from "@/lib/forMeGate";
import { getCurrentUser } from "@/lib/session";
import {
  DEFAULT_LENGTH_DAYS,
  INVITE_CODE_RE,
  isLengthDays,
  MAX_SCORING_POSTS_PER_DAY,
  POST_POINTS,
  stakeLine,
  type GroupInvite,
  type GroupListItem,
  type GroupFeedPost,
  type GroupMemberView,
  type GroupRecap,
  type GroupView,
  type StakeKind,
} from "@/lib/groupChallenges";
import {
  CARD_BY_ID,
  SKIPS_PER_ROUND,
  TIERS,
  TIER_POINTS,
  buildDeck,
  endOfLaDay,
  isTheme,
  isTier,
  laDay,
  laDow,
  laHour,
  runSlot,
  type DeckPost,
  type SlotView,
  type Suggestion,
  type ThemeId,
  type Tier,
} from "@/lib/challengeDeck";

export { endOfLaDay, laDay };

/**
 * Group Challenges, server side. Server-only (imports the database client).
 *
 * Gated like the weekly friends board: `groupsUser()` is the one door, and it
 * returns null for everyone but the leaderboard-nudge accounts, so a route that
 * starts with it does no database work for anyone else.
 *
 * **Scores are computed on read from the `posts` table**, never stored while a
 * round runs and never from likes, votes or Plate Points. A member's round
 * starts at the later of the round's start and the moment they joined, so
 * someone who joins mid-round starts at 0. Only a finished round is frozen
 * (challenge_group_rounds) so its winner and the win counts stay put.
 */

export async function groupsUser() {
  const user = await getCurrentUser();
  return user && isLeaderboardNudgeUser(user.id) ? user : null;
}

export type GroupRow = {
  id: string;
  name: string;
  leader_id: string;
  length_days: number;
  theme: string;
  stake_kind: string;
  stake_text: string | null;
  invite_code: string;
  round_number: number;
  round_started_at: Date | string;
  round_ends_at: Date | string;
  ended_at: Date | string | null;
  lobby: boolean;
};

const iso = (v: Date | string) => new Date(v).toISOString();

export async function groupRow(id: string): Promise<GroupRow | null> {
  const rows = await sql`SELECT * FROM challenge_groups WHERE id = ${id}`;
  return (rows[0] as GroupRow | undefined) ?? null;
}

export async function isJoined(groupId: string, userId: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM challenge_group_members WHERE group_id = ${groupId} AND user_id = ${userId} AND status = 'joined'`;
  return rows.length > 0;
}

type PostRow = {
  id: string;
  user_id: string;
  created_at: Date | string;
  restaurant_id: string;
  dish_name: string | null;
  category: string | null;
  rname: string | null;
  cuisine: string | null;
  neighborhood: string | null;
  price_band: string | null;
  rating: number | string | null;
  photo: string | null;
  photos_public: boolean | null;
};

export type Computed = { members: GroupMemberView[]; recap: GroupRecap; feed: GroupFeedPost[] };

/**
 * Everything a round's scoreboard says, worked out from the posts of its members.
 *
 * Base points and the per-post feed come straight from posts. Challenge cards
 * are walked forward from the member's stored position (challenge_group_card_*)
 * by `runSlot`; whatever that finds new is written back, so the read is
 * idempotent and two readers at once reach the same rows.
 */
export async function compute(g: GroupRow, wins: Map<string, number>, viewerId?: string): Promise<Computed> {
  const people = await sql`
    SELECT u.id, u.name, u.avatar_url, m.joined_at
    FROM challenge_group_members m JOIN users u ON u.id = m.user_id
    WHERE m.group_id = ${g.id} AND m.status = 'joined'`;
  const ids = people.map((p) => p.id as string);
  const roundStart = new Date(g.round_started_at).getTime();
  const end = new Date(g.round_ends_at);
  const nowMs = Math.min(Date.now(), end.getTime());
  const posts = (ids.length
    ? await sql`
        SELECT p.id, p.user_id, p.created_at, p.restaurant_id, p.dish_name, p.category, p.rating,
               r.name AS rname, r.cuisine, r.neighborhood, r.price_band, p.photos_public,
               (SELECT m->>'url' FROM jsonb_array_elements(p.media) m
                 WHERE m->>'type' = 'image' AND m->>'url' IS NOT NULL LIMIT 1) AS photo
        FROM posts p LEFT JOIN restaurants r ON r.id = p.restaurant_id
        WHERE p.user_id = ANY(${ids}) AND p.meal_id IS NULL AND p.restaurant_id IS NOT NULL
          AND p.created_at < ${end.toISOString()}
        ORDER BY p.created_at ASC`
    : []) as PostRow[];

  const [stateRows, doneRows, skipRows, spotRows] = ids.length
    ? await Promise.all([
        sql`SELECT user_id, tier, position, active_since FROM challenge_group_card_state
            WHERE group_id = ${g.id} AND round_number = ${g.round_number}`,
        sql`SELECT user_id, tier, position, card_id, points, completed_at, post_id FROM challenge_group_card_done
            WHERE group_id = ${g.id} AND round_number = ${g.round_number}`,
        sql`SELECT user_id, count(*)::int AS n FROM challenge_group_card_skips
            WHERE group_id = ${g.id} AND round_number = ${g.round_number} GROUP BY user_id`,
        sql`SELECT restaurant_id, user_id, created_at FROM challenge_group_messages
            WHERE group_id = ${g.id} AND kind = 'spot' AND deleted_at IS NULL AND restaurant_id IS NOT NULL
              AND created_at >= ${new Date(roundStart).toISOString()}`,
      ])
    : [[], [], [], []];
  const states = new Map(stateRows.map((r) => [`${r.user_id}:${r.tier}`, { position: r.position as number, since: new Date(r.active_since as string).getTime() }]));
  type Done = { position: number; cardId: string; points: number; atMs: number; postId: string | null };
  const dones = new Map<string, Done[]>();
  for (const r of doneRows) {
    const k = `${r.user_id}:${r.tier}`;
    const list = dones.get(k) ?? [];
    list.push({ position: r.position as number, cardId: r.card_id as string, points: r.points as number, atMs: new Date(r.completed_at as string).getTime(), postId: (r.post_id as string | null) ?? null });
    dones.set(k, list);
  }
  const skipsUsed = new Map(skipRows.map((r) => [r.user_id as string, r.n as number]));
  const suggestions: (Suggestion)[] = spotRows.map((r) => ({ rid: r.restaurant_id as string, userId: r.user_id as string, t: new Date(r.created_at as string).getTime() }));

  // Same photo rule as the rest of the app: the author's own, a friend's, or one shared publicly.
  const friendIds = new Set<string>();
  if (viewerId) {
    const fr = await sql`
      SELECT CASE WHEN user_a = ${viewerId} THEN user_b ELSE user_a END AS id FROM friendships
      WHERE user_a = ${viewerId} OR user_b = ${viewerId}`;
    for (const f of fr) friendIds.add(f.id as string);
  }

  // Dish ids for the feed's dish links: posts only carry the dish's name, so match it to the menu.
  const dishIdByKey = new Map<string, string>();
  const rids = [...new Set(posts.map((x) => x.restaurant_id))];
  if (rids.length) {
    const menu = await sql`SELECT id, restaurant_id, name FROM dishes WHERE restaurant_id = ANY(${rids}) ORDER BY sort_order`;
    for (const d of menu) {
      const k = `${d.restaurant_id}\0${(d.name as string).trim().toLowerCase()}`;
      if (!dishIdByKey.has(k)) dishIdByKey.set(k, d.id as string);
    }
  }

  const deckPosts: DeckPost[] = posts.map((x) => {
    const d = new Date(x.created_at);
    return {
      id: x.id,
      userId: x.user_id,
      t: d.getTime(),
      rid: x.restaurant_id,
      cuisine: x.cuisine,
      hood: x.neighborhood,
      dish: x.dish_name ?? "",
      category: (x.category ?? "").toLowerCase(),
      band: x.price_band,
      rating: x.rating === null ? null : Number(x.rating),
      day: laDay(d),
      hour: laHour(d),
      dow: laDow(d),
    };
  });
  const rowOf = new Map(posts.map((x) => [x.id, x]));

  /* ---- Pass 1: base points and the feed ---- */
  const feed: GroupFeedPost[] = [];
  const feedById = new Map<string, GroupFeedPost>();
  const everyoneBefore = new Set<string>();
  const spotPosters = new Map<string, { id: string; name: string; people: Set<string> }>();
  const base = new Map<string, { start: number; postPoints: number; n: number }>();
  let windowPosts = 0;
  for (const p of people) {
    const id = p.id as string;
    const start = Math.max(roundStart, p.joined_at ? new Date(p.joined_at as string).getTime() : roundStart);
    const perDay = new Map<string, number>();
    let postPoints = 0;
    let n = 0;
    for (const x of deckPosts.filter((d) => d.userId === id)) {
      if (x.t < roundStart) everyoneBefore.add(x.rid);
      if (x.t < start) continue;
      n++;
      const used = perDay.get(x.day) ?? 0;
      let earned = 0;
      if (used < MAX_SCORING_POSTS_PER_DAY) {
        perDay.set(x.day, used + 1);
        earned = POST_POINTS;
        postPoints += POST_POINTS;
      }
      const row = rowOf.get(x.id)!;
      const sp = spotPosters.get(x.rid) ?? { id: x.rid, name: row.rname ?? "A spot", people: new Set<string>() };
      sp.people.add(id);
      spotPosters.set(x.rid, sp);
      const photoOk = !!row.photo && (row.photos_public || id === viewerId || friendIds.has(id));
      const item: GroupFeedPost = {
        id: x.id,
        userId: id,
        name: p.name as string,
        avatarUrl: (p.avatar_url as string | null) ?? undefined,
        createdAt: new Date(x.t).toISOString(),
        dish: row.dish_name,
        dishId: row.dish_name ? dishIdByKey.get(`${row.restaurant_id}\0${row.dish_name.trim().toLowerCase()}`) : undefined,
        restaurantId: row.restaurant_id,
        restaurant: row.rname ?? "A spot",
        neighborhood: row.neighborhood,
        cuisine: row.cuisine,
        photoUrl: photoOk ? (row.photo as string) : undefined,
        points: earned,
        bonuses: [],
      };
      feed.push(item);
      feedById.set(x.id, item);
    }
    windowPosts += n;
    base.set(id, { start, postPoints, n });
  }

  /* ---- Pass 2: the three slots of every member ---- */
  const deckFor = new Map<Tier, string[]>();
  for (const t of TIERS) deckFor.set(t, buildDeck(g.id, g.round_number, t, (isTheme(g.theme) ? g.theme : "mixed") as ThemeId));
  const writes: Promise<unknown>[] = [];
  const members: GroupMemberView[] = people.map((p) => {
    const id = p.id as string;
    const b = base.get(id)!;
    const mine = deckPosts.filter((d) => d.userId === id);
    const others = deckPosts.filter((d) => d.userId !== id);
    // The leader is whoever else is ahead on post points (join order breaks a tie).
    const leaderId = [...people]
      .filter((q) => q.id !== id)
      .sort((x, y) => base.get(y.id as string)!.postPoints - base.get(x.id as string)!.postPoints)[0]?.id as string | undefined;
    const leader = leaderId ? deckPosts.filter((d) => d.userId === leaderId && d.t >= roundStart) : [];
    const sugg = suggestions.filter((s) => s.userId !== id);
    let bonusPoints = 0;
    let done = 0;
    const slots: SlotView[] = TIERS.map((tier) => {
      const key = `${id}:${tier}`;
      const st = states.get(key);
      const stored = dones.get(key) ?? [];
      const res = runSlot({
        deck: deckFor.get(tier)!,
        position: st?.position ?? 0,
        activeSinceMs: st?.since ?? b.start,
        nowMs,
        roundStartMs: roundStart,
        mine,
        others,
        leader,
        suggestions: sugg,
      });
      const all: Done[] = [...stored];
      for (const c of res.completions) {
        const row = { position: c.position, cardId: c.cardId, points: TIER_POINTS[tier], atMs: c.atMs, postId: c.postId };
        all.push(row);
        writes.push(sql`
          INSERT INTO challenge_group_card_done (group_id, round_number, user_id, tier, position, card_id, points, completed_at, post_id)
          VALUES (${g.id}, ${g.round_number}, ${id}, ${tier}, ${row.position}, ${row.cardId}, ${row.points}, ${new Date(row.atMs).toISOString()}, ${row.postId})
          ON CONFLICT DO NOTHING`);
      }
      if (res.position !== (st?.position ?? 0)) {
        writes.push(sql`
          INSERT INTO challenge_group_card_state (group_id, round_number, user_id, tier, position, active_since)
          VALUES (${g.id}, ${g.round_number}, ${id}, ${tier}, ${res.position}, ${new Date(res.activeSinceMs).toISOString()})
          ON CONFLICT (group_id, round_number, user_id, tier) DO UPDATE
            SET position = EXCLUDED.position, active_since = EXCLUDED.active_since, updated_at = now()
            WHERE challenge_group_card_state.position < EXCLUDED.position`);
      }
      all.sort((x, y) => x.position - y.position);
      for (const d of all) {
        bonusPoints += d.points;
        done++;
        const card = CARD_BY_ID.get(d.cardId);
        const item = d.postId ? feedById.get(d.postId) : undefined;
        if (item && card) item.bonuses.push({ key: d.cardId, label: card.title, bonus: d.points });
      }
      const card = res.current ? CARD_BY_ID.get(res.current.id)! : null;
      const last = all.length ? CARD_BY_ID.get(all[all.length - 1].cardId) : undefined;
      return {
        tier,
        points: TIER_POINTS[tier],
        state: res.exhausted ? "exhausted" : res.cooling ? "cooling" : "active",
        position: res.position,
        card: card && res.current ? { id: card.id, title: card.title, desc: card.desc, count: res.current.count, target: card.target, unit: card.unit } : null,
        lastDone: res.cooling && last ? { title: last.title } : null,
        unlocksAt: res.cooling ? new Date(res.activeSinceMs).toISOString() : undefined,
        done: all.length,
      } satisfies SlotView;
    });
    return {
      id,
      name: p.name as string,
      avatarUrl: (p.avatar_url as string | null) ?? undefined,
      points: b.postPoints + bonusPoints,
      postPoints: b.postPoints,
      bonusPoints,
      done,
      slots,
      skipsLeft: Math.max(0, SKIPS_PER_ROUND - (skipsUsed.get(id) ?? 0)),
      posts: b.n,
      wins: wins.get(id) ?? 0,
    };
  });
  if (writes.length) await Promise.all(writes);

  members.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  const groupNew = [...spotPosters.keys()].filter((k) => !everyoneBefore.has(k));
  const topSpots = [...spotPosters.values()]
    .sort((a, b) => b.people.size - a.people.size)
    .slice(0, 2)
    .map((s) => ({ id: s.id, name: s.name }));
  const best = [...members].sort((a, b) => b.done - a.done)[0];
  return {
    members,
    feed: feed.sort((x, y) => y.createdAt.localeCompare(x.createdAt)),
    recap: {
      topSpots,
      mostChallenges: best && best.done > 0 ? { id: best.id, name: best.name, done: best.done } : null,
      posts: windowPosts,
      newToGroupSpots: groupNew.length,
    },
  };
}

async function winCounts(groupId: string): Promise<Map<string, number>> {
  const rows = await sql`
    SELECT winner_id, count(*)::int AS n FROM challenge_group_rounds
    WHERE group_id = ${groupId} AND winner_id IS NOT NULL GROUP BY winner_id`;
  return new Map(rows.map((r) => [r.winner_id as string, r.n as number]));
}

/** Freezes the round once its end has passed. Safe to call on every read. */
async function finalize(g: GroupRow): Promise<string | null> {
  const done = await sql`
    SELECT winner_id FROM challenge_group_rounds WHERE group_id = ${g.id} AND round_number = ${g.round_number}`;
  if (done.length) return (done[0].winner_id as string | null) ?? null;
  const { members } = await compute(g, new Map());
  const top = members[0];
  const winner = top && top.points > 0 ? top.id : null;
  await sql`
    INSERT INTO challenge_group_rounds (group_id, round_number, started_at, ends_at, winner_id, final)
    VALUES (${g.id}, ${g.round_number}, ${iso(g.round_started_at)}, ${iso(g.round_ends_at)}, ${winner},
            ${JSON.stringify(members.map((m) => ({ id: m.id, points: m.points })))}::jsonb)
    ON CONFLICT (group_id, round_number) DO NOTHING`;
  return winner;
}

/** A lobby has no round: members are just the people who joined, at 0, with no slots. */
async function lobbyMembers(g: GroupRow): Promise<Computed> {
  const people = await sql`
    SELECT u.id, u.name, u.avatar_url FROM challenge_group_members m JOIN users u ON u.id = m.user_id
    WHERE m.group_id = ${g.id} AND m.status = 'joined' ORDER BY m.joined_at ASC`;
  return {
    members: people.map((p) => ({
      id: p.id as string,
      name: p.name as string,
      avatarUrl: (p.avatar_url as string | null) ?? undefined,
      points: 0,
      postPoints: 0,
      bonusPoints: 0,
      done: 0,
      slots: [],
      skipsLeft: SKIPS_PER_ROUND,
      posts: 0,
      wins: 0,
    })),
    recap: { topSpots: [], mostChallenges: null, posts: 0, newToGroupSpots: 0 },
    feed: [],
  };
}

export async function getGroupView(id: string, viewerId: string, opts: { feed?: boolean } = {}): Promise<GroupView | null> {
  const g = await groupRow(id);
  if (!g || !(await isJoined(id, viewerId))) return null;
  const now = new Date();
  const lobby = g.lobby && g.ended_at === null;
  const over = !lobby && now.getTime() >= new Date(g.round_ends_at).getTime();
  const ended = g.ended_at !== null;
  const winnerId = over ? await finalize(g) : null;
  const wins = await winCounts(id);
  const { members, recap, feed } = lobby ? await lobbyMembers(g) : await compute(g, wins, opts.feed ? viewerId : undefined);
  const kind = g.stake_kind as StakeKind;
  const view: GroupView = {
    id: g.id,
    name: g.name,
    isLeader: g.leader_id === viewerId,
    leaderId: g.leader_id,
    round: g.round_number,
    startedAt: iso(g.round_started_at),
    endsAt: iso(g.round_ends_at),
    lengthDays: g.length_days,
    state: ended ? "ended" : lobby ? "lobby" : over ? "over" : "live",
    theme: (isTheme(g.theme) ? g.theme : "mixed") as ThemeId,
    stake: { kind, text: g.stake_text, line: stakeLine(kind, g.stake_text) },
    inviteCode: g.invite_code,
    members,
    pending: [],
    now: now.toISOString(),
  };
  if (over && !ended) {
    view.winnerId = winnerId ?? undefined;
    view.recap = recap;
  }
  if (opts.feed) view.feed = feed;
  if (g.leader_id === viewerId) {
    const inv = await sql`
      SELECT u.id, u.name, u.avatar_url FROM challenge_group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ${id} AND m.status = 'invited' ORDER BY m.created_at ASC`;
    const nx = await sql`
      SELECT u.name FROM challenge_group_members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ${id} AND m.status = 'joined' AND m.user_id <> ${viewerId}
      ORDER BY m.joined_at ASC NULLS LAST, m.created_at ASC, m.user_id ASC LIMIT 1`;
    view.nextLeaderName = nx.length ? (nx[0].name as string) : null;
    view.pending = inv.map((r) => ({ id: r.id as string, name: r.name as string, avatarUrl: (r.avatar_url as string | null) ?? undefined }));
  }
  return view;
}

export async function listGroups(userId: string): Promise<{ groups: GroupListItem[]; invites: GroupInvite[] }> {
  const rows = (await sql`
    SELECT g.* FROM challenge_groups g JOIN challenge_group_members m ON m.group_id = g.id
    WHERE m.user_id = ${userId} AND m.status = 'joined' AND g.ended_at IS NULL
    ORDER BY g.created_at DESC`) as GroupRow[];
  const groups: GroupListItem[] = [];
  for (const g of rows) {
    if (g.lobby) {
      const { members } = await lobbyMembers(g);
      groups.push({
        id: g.id,
        name: g.name,
        state: "lobby",
        endsAt: iso(g.round_ends_at),
        round: g.round_number,
        members: members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl })),
        stakeLine: stakeLine(g.stake_kind, g.stake_text),
        yourRank: null,
        yourPoints: 0,
        yourDone: 0,
      });
      continue;
    }
    const { members } = await compute(g, new Map());
    const rank = members.findIndex((m) => m.id === userId);
    groups.push({
      id: g.id,
      name: g.name,
      state: Date.now() >= new Date(g.round_ends_at).getTime() ? "over" : "live",
      endsAt: iso(g.round_ends_at),
      round: g.round_number,
      members: members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl })),
      stakeLine: stakeLine(g.stake_kind, g.stake_text),
      yourRank: rank >= 0 ? rank + 1 : null,
      yourPoints: rank >= 0 ? members[rank].points : 0,
      yourDone: rank >= 0 ? members[rank].done : 0,
    });
  }
  const inv = await sql`
    SELECT g.id, g.name, u.name AS by FROM challenge_group_members m
    JOIN challenge_groups g ON g.id = m.group_id
    LEFT JOIN users u ON u.id = m.invited_by
    WHERE m.user_id = ${userId} AND m.status = 'invited' AND g.ended_at IS NULL`;
  return {
    groups,
    invites: inv.map((r) => ({ id: r.id as string, name: r.name as string, invitedBy: (r.by as string | null) ?? "A friend" })),
  };
}

export type CreateInput = {
  name?: unknown;
  memberIds?: unknown;
  lengthDays?: unknown;
  theme?: unknown;
  stakeKind?: unknown;
  stakeText?: unknown;
  code?: unknown;
};

export async function createGroup(userId: string, input: CreateInput): Promise<{ id: string } | { error: string }> {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 60) : "";
  if (!name) return { error: "Give the group a name." };
  const lengthDays = input.lengthDays === undefined || input.lengthDays === null ? DEFAULT_LENGTH_DAYS : Number(input.lengthDays);
  if (!isLengthDays(lengthDays)) return { error: "Pick 1, 2, 3 or 4 weeks." };
  // Theme picker is hidden for now; every new group is mixed. isTheme stays for reading old rows.
  const theme: ThemeId = "mixed";
  const kinds = ["chip_in", "loser_buys", "winner_picks", "custom", "none"];
  const stakeKind = typeof input.stakeKind === "string" && kinds.includes(input.stakeKind) ? input.stakeKind : "loser_buys";
  const stakeText = stakeKind === "custom" && typeof input.stakeText === "string" ? input.stakeText.trim().slice(0, 120) || null : null;
  if (stakeKind === "custom" && !stakeText) return { error: "Type what's at stake, or pick another." };
  const code = typeof input.code === "string" && INVITE_CODE_RE.test(input.code) ? input.code : randomUUID().replace(/-/g, "").slice(0, 12);
  const wanted = Array.isArray(input.memberIds) ? input.memberIds.filter((x): x is string => typeof x === "string").slice(0, 30) : [];
  const friends = wanted.length
    ? await sql`
        SELECT CASE WHEN user_a = ${userId} THEN user_b ELSE user_a END AS id FROM friendships
        WHERE (user_a = ${userId} AND user_b = ANY(${wanted})) OR (user_b = ${userId} AND user_a = ANY(${wanted}))`
    : [];
  const id = randomUUID();
  const now = new Date();
  // Placeholder dates: the real round window is set when the leader starts the challenge.
  const ends = endOfLaDay(new Date(now.getTime() + (lengthDays - 1) * 86_400_000));
  try {
    await sql`
      INSERT INTO challenge_groups (id, name, leader_id, length_days, theme, stake_kind, stake_text, invite_code, round_started_at, round_ends_at, lobby)
      VALUES (${id}, ${name}, ${userId}, ${lengthDays}, ${theme}, ${stakeKind}, ${stakeText}, ${code}, ${now.toISOString()}, ${ends.toISOString()}, true)`;
  } catch {
    return { error: "That invite link is taken. Try again." };
  }
  await sql`
    INSERT INTO challenge_group_members (group_id, user_id, status, joined_at, invited_by)
    VALUES (${id}, ${userId}, 'joined', ${now.toISOString()}, ${userId})`;
  for (const f of friends) {
    await sql`
      INSERT INTO challenge_group_members (group_id, user_id, status, invited_by)
      VALUES (${id}, ${f.id as string}, 'invited', ${userId}) ON CONFLICT DO NOTHING`;
  }
  return { id };
}

export async function joinByCode(userId: string, code: string): Promise<{ id: string } | { error: string }> {
  if (!INVITE_CODE_RE.test(code)) return { error: "That invite link doesn't work." };
  const rows = await sql`SELECT id, ended_at FROM challenge_groups WHERE invite_code = ${code}`;
  if (!rows.length || rows[0].ended_at) return { error: "That group has ended or doesn't exist." };
  const id = rows[0].id as string;
  await sql`
    INSERT INTO challenge_group_members (group_id, user_id, status, joined_at)
    VALUES (${id}, ${userId}, 'joined', now())
    ON CONFLICT (group_id, user_id) DO UPDATE
      SET status = 'joined', joined_at = COALESCE(challenge_group_members.joined_at, now())`;
  return { id };
}

/**
 * Leaves a group: the caller's member row is deleted (so they vanish from the
 * scoreboard, podium, cluster and Friends list), along with their card
 * progress, skips and "I'm in" taps in this group. Their posts and chat
 * messages stay theirs. They can rejoin by invite link and start from 0.
 *
 * Leader handoff: the longest-standing other joined member (earliest
 * joined_at, then created_at, then id) becomes leader. If nobody else is
 * joined, the group is deleted; its pending invites, chat, rounds and
 * progress go with it through the ON DELETE CASCADE keys.
 */
async function leaveGroup(g: GroupRow, userId: string): Promise<{ ok: true }> {
  const id = g.id;
  await sql`DELETE FROM challenge_group_members WHERE group_id = ${id} AND user_id = ${userId}`;
  await sql`DELETE FROM challenge_group_card_state WHERE group_id = ${id} AND user_id = ${userId}`;
  await sql`DELETE FROM challenge_group_card_done WHERE group_id = ${id} AND user_id = ${userId}`;
  await sql`DELETE FROM challenge_group_card_skips WHERE group_id = ${id} AND user_id = ${userId}`;
  await sql`
    DELETE FROM challenge_group_spot_ins
    WHERE user_id = ${userId} AND message_id IN (SELECT id FROM challenge_group_messages WHERE group_id = ${id})`;
  const next = await sql`
    SELECT user_id FROM challenge_group_members WHERE group_id = ${id} AND status = 'joined'
    ORDER BY joined_at ASC NULLS LAST, created_at ASC, user_id ASC LIMIT 1`;
  if (g.leader_id === userId) {
    if (next.length) {
      await sql`UPDATE challenge_groups SET leader_id = ${next[0].user_id as string} WHERE id = ${id} AND leader_id = ${userId}`;
    } else {
      await sql`DELETE FROM challenge_groups WHERE id = ${id} AND leader_id = ${userId}`;
      return { ok: true };
    }
  } else if (!next.length) {
    // Defensive: a group with no joined member and a leader who is not in it is dead weight.
    await sql`DELETE FROM challenge_groups WHERE id = ${id}`;
    return { ok: true };
  }
  await sql`INSERT INTO challenge_group_leaves (id, group_id, user_id) VALUES (${randomUUID()}, ${id}, ${userId})`;
  return { ok: true };
}

export async function groupAction(
  userId: string,
  id: string,
  body: { action?: unknown; memberIds?: unknown },
): Promise<{ ok: true } | { error: string; status: number }> {
  const g = await groupRow(id);
  if (!g) return { error: "Not found.", status: 404 };
  const action = body.action;
  if (action === "accept" || action === "decline") {
    const mine = await sql`SELECT status FROM challenge_group_members WHERE group_id = ${id} AND user_id = ${userId}`;
    if (!mine.length) return { error: "Not found.", status: 404 };
    if (action === "accept") {
      await sql`UPDATE challenge_group_members SET status = 'joined', joined_at = COALESCE(joined_at, now())
                WHERE group_id = ${id} AND user_id = ${userId}`;
    } else if (mine[0].status === "invited") {
      await sql`DELETE FROM challenge_group_members WHERE group_id = ${id} AND user_id = ${userId} AND status = 'invited'`;
    }
    return { ok: true };
  }
  if (!(await isJoined(id, userId))) return { error: "Not found.", status: 404 };
  const leader = g.leader_id === userId;
  if (action === "leave") return leaveGroup(g, userId);
  if (action === "invite") {
    if (!leader) return { error: "Only the leader can do that.", status: 403 };
    if (g.ended_at) return { error: "This group has ended.", status: 409 };
    const wanted = Array.isArray(body.memberIds) ? body.memberIds.filter((x): x is string => typeof x === "string").slice(0, 30) : [];
    const friends = wanted.length
      ? await sql`
          SELECT CASE WHEN user_a = ${userId} THEN user_b ELSE user_a END AS id FROM friendships
          WHERE (user_a = ${userId} AND user_b = ANY(${wanted})) OR (user_b = ${userId} AND user_a = ANY(${wanted}))`
      : [];
    for (const f of friends) {
      await sql`
        INSERT INTO challenge_group_members (group_id, user_id, status, invited_by)
        VALUES (${id}, ${f.id as string}, 'invited', ${userId}) ON CONFLICT DO NOTHING`;
    }
    return { ok: true };
  }
  if (action === "start") {
    if (!leader) return { error: "Only the leader can do that.", status: 403 };
    if (g.ended_at) return { error: "This group has ended.", status: 409 };
    if (!g.lobby) return { ok: true };
    const now = new Date();
    const ends = endOfLaDay(new Date(now.getTime() + (g.length_days - 1) * 86_400_000));
    await sql`
      UPDATE challenge_groups SET lobby = false, round_started_at = ${now.toISOString()}, round_ends_at = ${ends.toISOString()}
      WHERE id = ${id} AND lobby = true AND ended_at IS NULL`;
    return { ok: true };
  }
  if (g.lobby && !g.ended_at && action === "newRound") return { error: "The challenge hasn't started.", status: 409 };
  const over = !g.lobby && Date.now() >= new Date(g.round_ends_at).getTime();
  if (action === "newRound" || action === "end") {
    if (!leader) return { error: "Only the leader can do that.", status: 403 };
    if (action === "newRound") {
      if (!over || g.ended_at) return { error: "The round isn't over yet.", status: 409 };
      await finalize(g);
      const now = new Date();
      const ends = endOfLaDay(new Date(now.getTime() + (g.length_days - 1) * 86_400_000));
      await sql`
        UPDATE challenge_groups SET round_number = round_number + 1, round_started_at = ${now.toISOString()},
          round_ends_at = ${ends.toISOString()} WHERE id = ${id} AND round_number = ${g.round_number}`;
    } else {
      if (over) await finalize(g);
      await sql`UPDATE challenge_groups SET ended_at = now() WHERE id = ${id} AND ended_at IS NULL`;
    }
    return { ok: true };
  }
  return { error: "Unknown action.", status: 400 };
}

/**
 * Skips the card in one slot: the slot moves to the next card in its deck now,
 * with no points, and the new card counts only posts made from this moment.
 * Three a member a round. The skip row's primary key (slot + position) makes a
 * double tap a no-op.
 */
export async function skipCard(userId: string, id: string, tier: unknown): Promise<{ ok: true } | { error: string; status: number }> {
  const g = await groupRow(id);
  if (!g || !(await isJoined(id, userId))) return { error: "Not found.", status: 404 };
  if (g.lobby && !g.ended_at) return { error: "The challenge hasn't started.", status: 409 };
  if (g.ended_at || Date.now() >= new Date(g.round_ends_at).getTime()) return { error: "This round is over.", status: 409 };
  if (!isTier(tier)) return { error: "Pick a slot.", status: 400 };
  const { members } = await compute(g, new Map());
  const me = members.find((m) => m.id === userId);
  const slot = me?.slots.find((x) => x.tier === tier);
  if (!me || !slot) return { error: "Not found.", status: 404 };
  if (!slot.card) return { error: "There's no card to skip right now.", status: 409 };
  if (me.skipsLeft <= 0) return { error: "No skips left this round.", status: 409 };
  const inserted = await sql`
    INSERT INTO challenge_group_card_skips (group_id, round_number, user_id, tier, position, card_id)
    VALUES (${id}, ${g.round_number}, ${userId}, ${tier}, ${slot.position}, ${slot.card.id})
    ON CONFLICT DO NOTHING RETURNING position`;
  if (!inserted.length) return { ok: true };
  const used = await sql`
    SELECT count(*)::int AS n FROM challenge_group_card_skips
    WHERE group_id = ${id} AND round_number = ${g.round_number} AND user_id = ${userId}`;
  if ((used[0].n as number) > SKIPS_PER_ROUND) {
    await sql`DELETE FROM challenge_group_card_skips
              WHERE group_id = ${id} AND round_number = ${g.round_number} AND user_id = ${userId} AND tier = ${tier} AND position = ${slot.position}`;
    return { error: "No skips left this round.", status: 409 };
  }
  await sql`
    INSERT INTO challenge_group_card_state (group_id, round_number, user_id, tier, position, active_since)
    VALUES (${id}, ${g.round_number}, ${userId}, ${tier}, ${slot.position + 1}, ${new Date().toISOString()})
    ON CONFLICT (group_id, round_number, user_id, tier) DO UPDATE
      SET position = EXCLUDED.position, active_since = EXCLUDED.active_since, updated_at = now()
      WHERE challenge_group_card_state.position = ${slot.position}`;
  return { ok: true };
}
