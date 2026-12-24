import { del } from "@vercel/blob";
import { guessPlateCategory } from "@/lib/plateLabels";
import { createHash, randomUUID } from "node:crypto";
import type { MatchedDish, Restaurant, RestaurantView } from "@/data/restaurantTypes";
import type { Dish } from "@/data/dishes";
import type { PriceBand } from "@/data/priceBands";
import { localDay, type Hours } from "@/lib/openState";
import { plateScore, type PlateScore, type RatedDish } from "@/lib/plateScore";
import type { RatedPlate } from "@/lib/ratedPlates";
import { uniqueViolationConstraint } from "@/lib/uniqueViolation";
import {
  FEED_SORT_DEFAULT,
  TRENDING_COMMENT_WEIGHT,
  TRENDING_EDGE,
  TRENDING_GRAVITY,
  TRENDING_WINDOW_HOURS,
  type FeedSort,
} from "@/lib/feedSort";
import { FEED_WINDOW_DAYS } from "@/lib/feedWindow";
import { buildSearchTerms, FUZZY_MIN_SIMILARITY, wholeWordSqlPattern } from "@/lib/searchAliases";
import { RANKS, rankByKey } from "@/lib/ranks";
import { dishRatingKey } from "@/lib/dishRatingKey";
import {
  computeTasteMatch,
  tasteInputFor,
  type CuisineCountRow,
  type TasteMatch,
} from "@/lib/tasteMatch";
import {
  computePersonality,
  dishKey,
  dishNameKey,
  foldText,
  personalityStats,
  BASELINE,
  type CorpusBaselines,
  type PersonalityPost,
  type PersonalityProfile,
} from "@/lib/personality";
import { isStoredPhotoUrl, storedPhotoOwner, storedPhotoSqlPattern } from "@/lib/photos";
import { brandKey, foldAccents, nameKey } from "@/lib/brandName";
import { hashToken, SESSION_TTL_SECONDS } from "@/lib/tokens";
// From lib/geo.ts for the same reason discoverFilters.ts takes it from there:
// lib/nearby.ts is a React hook and this module is server-only.
import { milesBetween, NEARBY_RADIUS_MI, type Coords } from "@/lib/geo";
import { HAVASU_POST_SQL } from "@/lib/havasu";

/* Which driver this is depends on DATABASE_URL — see lib/sqlClient. */
import type { DishRow, ProfileRow, ViewerPost } from "@/lib/dishTaste";
import { sql } from "@/lib/sqlClient";
import { buildLiveWheel, MIN_PLATES, UNLOCK_POSTS, type WheelPlate } from "@/lib/flavorWheelLive";
import { FLAVOR_WHEELS, type FlavorWheel } from "@/lib/flavorWheelSnapshots";
import { isForMeUser } from "@/lib/forMeGate";
import { AX as TN_AX, LABEL as TN_LABEL, norm as tnNorm, kindSql, prepTryNext, rankTryNext, shownScores, ZCAP, TRY_NEXT_VERSION, wheelOf, type PoolRow, type TryNextFeedback, type TryNextPlate } from "@/lib/tryNext";
import { TRY_NEXT_DATA, WHEEL_CONSTS } from "@/lib/tryNextData";
import { foldDishName as tnFoldName } from "@/lib/dishNameMatch";
import { readDishName } from "@/lib/dishWords";
import { eaterTypeOf, type EaterRow, type EaterType } from "@/lib/eaterType";
import {
  applyOpToPrefs,
  EMPTY_PREFS,
  type FriendVisit,
  type FullTastePrefs,
  type TasteOp,
} from "@/lib/taste";
import type { FeedCursor } from "@/lib/feedCursor";
import type { FeedPlace } from "@/lib/feedFilters";
import { DEFAULT_MARKET, type Market } from "@/lib/market";
import { formatTimeRange, laToday } from "@/lib/shootSlots";

/**
 * Whether restaurant covers from other sites are shown at all.
 *
 * Off for App Store review: Apple asks for documentary proof of rights to
 * third-party content, and there is none for the Yelp CDN photos (Yelp's free
 * API tier, which they came through, has ended) or for photos lifted from
 * restaurants' own websites. With this off, only covers we host ourselves
 * (Vercel Blob, or files under public/) render; every other restaurant gets
 * the warm "no photo yet" tone block, the same as the 12,000 that never had
 * one. The rows keep their URLs, so turning this back on is a one-line change.
 * Filtered here, at the two row projections, so no surface can render one.
 */
const SHOW_THIRD_PARTY_PHOTOS = false;

function displayablePhoto(photo: string | null | undefined): string | undefined {
  if (!photo) return undefined;
  if (SHOW_THIRD_PARTY_PHOTOS || photo.startsWith("/") || isStoredPhotoUrl(photo)) return photo;
  return undefined;
}

export type User = {
  id: string;
  /** The unique @username. Not the display Name — see `displayName`. */
  name: string;
  /**
   * The free-form Name shown on profile headers (Instagram's model). Undefined
   * for accounts made before the column; readers fall back to `name`.
   */
  displayName?: string;
  email: string;
  /**
   * Null for an account made with Apple or Google that never set a password.
   * Null is not "any password works" — every reader has to treat it as "no
   * password can ever match", which the type now makes each of them spell out.
   */
  passwordHash: string | null;
  points: number;
  monthlyPoints: number;
  monthlyPointsMonth: string;
  avatarUrl?: string;
  /** Off by default — posting a photo is friends-only until this is flipped on. */
  sharePhotosPublicly: boolean;
  favoriteCuisine?: string;
  favoriteRestaurantId?: string;
  /** When they checked the Terms/Privacy box at signup — server-stamped, see createUser. */
  agreedToTermsAt?: string;
  /**
   * The four privacy switches. Each is enforced in the query that would
   * otherwise expose the account — never in a component, and never by asking
   * the caller to remember: `getLeaderboard`/`getUserRank` for the first,
   * `searchUsers` for the second, `sendFriendRequest` for the third,
   * `matchContacts` for the fourth.
   */
  hideFromLeaderboard: boolean;
  discoverableByUsername: boolean;
  friendRequestsOpen: boolean;
  /**
   * "Find me from contacts". Off for every account until its owner turns it
   * on, and only ever written by that explicit choice — see
   * `updatePrivacySettings`. Unlike the two above it defaults to false:
   * nobody agreed to be looked up by their email address by signing up.
   */
  discoverableByContacts: boolean;
  /**
   * When the "be found from contacts" question was first answered, either
   * way. Undefined means never asked, which is what shows the one-time
   * question; it is kept on the account so a "no" follows it across devices.
   */
  contactsChoiceAnsweredAt?: string;
  /**
   * When the account was made. Undefined for accounts older than the column
   * that also predate the Terms checkbox, and read as "old" — it only ever
   * narrows what a NEW account may do (the starter allowance on contact
   * matching), so unknown must not be treated as new.
   */
  createdAt?: string;
  /** Last four digits of the verified phone, so its owner can tell which it is. */
  phoneLast4?: string;
  /**
   * When the phone was last confirmed by a texted code. It stops counting for
   * matching 12 months later (`phoneIsCurrent`), because carriers reassign
   * numbers. The number itself is never stored — only a keyed hash, which
   * deliberately never leaves `db.ts` on this object.
   */
  phoneVerifiedAt?: string;
  /**
   * When this address was proved reachable, or undefined if it never was.
   *
   * Undefined for every account made before verification existed, and that is
   * not a gap to be tidied away: nobody clicked anything, so nobody proved
   * anything. Anything that would let an address stand in for identity — a
   * password reset, mainly — has to read this and not `email`.
   */
  emailVerifiedAt?: string;
  /** An address asked for but not yet proved. Display only, never an identity. */
  pendingEmail?: string;
  /**
   * Whether the first-post photo notice has been shown — see its migration.
   * One-way: it is set when the notice is answered and never cleared, so
   * nobody is told the same thing twice.
   */
  photoNoticeSeen: boolean;
  /** Whether the first-run coach tour has run. One-way, like the flag above. */
  tourSeen: boolean;
};

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function effectiveMonthlyPoints(user: User): number {
  return user.monthlyPointsMonth === currentMonthKey() ? user.monthlyPoints : 0;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToUser(row: any): User {
  return {
    id: row.id,
    name: row.name,
    displayName: row.display_name ?? undefined,
    email: row.email,
    passwordHash: row.password_hash ?? null,
    points: row.points,
    monthlyPoints: row.monthly_points,
    monthlyPointsMonth: row.monthly_points_month,
    avatarUrl: row.avatar_url ?? undefined,
    sharePhotosPublicly: row.share_photos_publicly ?? false,
    favoriteCuisine: row.favorite_cuisine ?? undefined,
    favoriteRestaurantId: row.favorite_restaurant_id ?? undefined,
    agreedToTermsAt: row.agreed_to_terms_at ?? undefined,
    // Defaults repeated here rather than trusted from the column, so a row read
    // before the migration lands behaves like the app did before it existed.
    hideFromLeaderboard: row.hide_from_leaderboard ?? false,
    discoverableByUsername: row.discoverable_by_username ?? true,
    friendRequestsOpen: row.friend_requests_open ?? true,
    emailVerifiedAt: row.email_verified_at ?? undefined,
    pendingEmail: row.pending_email ?? undefined,
    photoNoticeSeen: row.photo_notice_seen ?? false,
    tourSeen: row.tour_seen ?? false,
    discoverableByContacts: row.discoverable_by_contacts ?? false,
    contactsChoiceAnsweredAt: isoOrUndefined(row.contacts_choice_answered_at),
    createdAt: isoOrUndefined(row.created_at),
    phoneLast4: row.phone_last4 ?? undefined,
    phoneVerifiedAt: isoOrUndefined(row.phone_verified_at),
  };
}

/** A timestamp column as an ISO string, whichever of Date or text the driver gave. */
function isoOrUndefined(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

/** How long a texted code keeps a phone number good for matching. */
export const PHONE_VERIFICATION_MONTHS = 12;

/**
 * Whether the account's phone was confirmed recently enough to count. The
 * JavaScript twin of `phone_verified_at > now() - interval '12 months'` in
 * `matchContacts`; both read PHONE_VERIFICATION_MONTHS so they cannot drift.
 */
export function phoneIsCurrent(user: User): boolean {
  if (!user.phoneVerifiedAt) return false;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - PHONE_VERIFICATION_MONTHS);
  return Date.parse(user.phoneVerifiedAt) > cutoff.getTime();
}

export async function getUserByEmail(email: string): Promise<User | null> {
  const rows = await sql`SELECT * FROM users WHERE lower(email) = lower(${email})`;
  return rows[0] ? rowToUser(rows[0]) : null;
}

/** Case-insensitive, matching `idx_users_name_unique` — see its migration comment. */
export async function getUserByName(name: string): Promise<User | null> {
  const rows = await sql`SELECT * FROM users WHERE lower(name) = lower(${name})`;
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function getUserById(id: string): Promise<User | null> {
  const rows = await sql`SELECT * FROM users WHERE id = ${id}`;
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function createUser(data: {
  id: string;
  name: string;
  displayName?: string;
  email: string;
  passwordHash: string;
}): Promise<User> {
  // agreed_to_terms_at is stamped here with the database's own clock, not a
  // value passed in from the request — the caller (the signup route) already
  // rejected the request if the checkbox wasn't checked, so reaching this
  // insert means consent happened right now, not whenever a client claims.
  const rows = await sql`
    INSERT INTO users (id, name, display_name, email, password_hash, agreed_to_terms_at)
    VALUES (${data.id}, ${data.name}, ${data.displayName ?? null}, ${data.email}, ${data.passwordHash}, NOW())
    RETURNING *
  `;
  return rowToUser(rows[0]);
}

export async function updateUserAvatar(id: string, avatarUrl: string): Promise<User | null> {
  const rows = await sql`
    UPDATE users SET avatar_url = ${avatarUrl} WHERE id = ${id} RETURNING *
  `;
  return rows[0] ? rowToUser(rows[0]) : null;
}

/**
 * Writes one row to the point ledger and folds the same amount into the
 * cached totals on `users`. Every award in the app goes through here so the
 * windowed leaderboards stay consistent with users.points.
 *
 * `reason` is free-form except for the pay-once awards, where the string is
 * the idempotency key and a partial unique index on its prefix is what makes
 * it one:
 *
 * - "milestone:<postId>:<upvotes>" — a bonus fires at most once per post.
 * - "upvote:<postId>:<voterId>" and "comment-upvote:<commentId>:<voterId>" —
 *   one voter pays one author once per item. Without this, taking an upvote
 *   back and pressing it again paid out every single time, which turned the
 *   arrow into a coin press.
 * - "referral:<inviteeId>" — an invite pays its inviter at most once.
 *
 * Each `ON CONFLICT` below names its index by repeating that index's own
 * predicate; the wording has to match the CREATE UNIQUE INDEX in
 * scripts/migrate.mjs or Postgres can't infer which index is meant.
 *
 * `awarded` is false when a pay-once reason had already been paid. Callers
 * that report earnings back to the client must read it rather than assume the
 * award happened — otherwise the UI floats "+1 point" for a payout that the
 * database declined.
 */
export async function awardPoints(
  userId: string,
  amount: number,
  reason: string
): Promise<{ user: User | null; awarded: boolean }> {
  if (amount === 0) return { user: await getUserById(userId), awarded: false };

  /** Null for a free-form reason, which always writes. */
  let inserted: { id: string }[] | null = null;

  if (reason.startsWith("milestone:")) {
    inserted = (await sql`
      INSERT INTO point_events (id, user_id, amount, reason)
      VALUES (${randomUUID()}, ${userId}, ${amount}, ${reason})
      ON CONFLICT (reason) WHERE reason LIKE 'milestone:%' DO NOTHING
      RETURNING id
    `) as { id: string }[];
  } else if (reason.startsWith("upvote:") || reason.startsWith("comment-upvote:")) {
    inserted = (await sql`
      INSERT INTO point_events (id, user_id, amount, reason)
      VALUES (${randomUUID()}, ${userId}, ${amount}, ${reason})
      ON CONFLICT (reason)
        WHERE reason LIKE 'upvote:%' OR reason LIKE 'comment-upvote:%'
        DO NOTHING
      RETURNING id
    `) as { id: string }[];
  } else if (reason.startsWith("referral:")) {
    inserted = (await sql`
      INSERT INTO point_events (id, user_id, amount, reason)
      VALUES (${randomUUID()}, ${userId}, ${amount}, ${reason})
      ON CONFLICT (reason) WHERE reason LIKE 'referral:%' DO NOTHING
      RETURNING id
    `) as { id: string }[];
  } else {
    await sql`
      INSERT INTO point_events (id, user_id, amount, reason)
      VALUES (${randomUUID()}, ${userId}, ${amount}, ${reason})
    `;
  }

  // Already paid out — leave the ledger and the totals exactly as they are.
  if (inserted && inserted.length === 0) {
    return { user: await getUserById(userId), awarded: false };
  }

  const monthKey = currentMonthKey();
  const rows = await sql`
    UPDATE users
    SET
      points = points + ${amount},
      monthly_points = CASE WHEN monthly_points_month = ${monthKey}
        THEN monthly_points + ${amount} ELSE ${amount} END,
      monthly_points_month = ${monthKey}
    WHERE id = ${userId}
    RETURNING *
  `;
  return { user: rows[0] ? rowToUser(rows[0]) : null, awarded: true };
}

export type LeaderboardWindow = "today" | "week" | "month" | "all";

export type LeaderboardEntry = {
  id: string;
  name: string;
  avatarUrl?: string;
  points: number;
  rank: number;
  postCount: number;
  /** Places gained (+) or lost (-) vs the preceding window; null for all-time. */
  rankChange: number | null;
};

/**
 * Start of the requested window, and of the equal-length window before it —
 * the second is what makes rank movement computable. All-time has neither.
 */
function windowBounds(w: LeaderboardWindow): { start: Date; prevStart: Date } | null {
  if (w === "all") return null;
  const start = new Date();
  if (w === "today") {
    start.setUTCHours(0, 0, 0, 0);
  } else {
    start.setUTCDate(start.getUTCDate() - (w === "week" ? 7 : 30));
  }
  const spanMs = Date.now() - start.getTime();
  return { start, prevStart: new Date(start.getTime() - spanMs) };
}

export async function getLeaderboard(
  window: LeaderboardWindow = "week",
  limit = 10
): Promise<LeaderboardEntry[]> {
  const bounds = windowBounds(window);

  if (!bounds) {
    const rows = await sql`
      SELECT u.id, u.name, u.avatar_url, u.points AS pts,
             RANK() OVER (ORDER BY u.points DESC)::int AS rnk,
             (SELECT count(*) FROM posts po WHERE po.user_id = u.id AND po.meal_id IS NULL)::int AS post_count
      FROM users u
      WHERE u.points > 0
        AND NOT u.hide_from_leaderboard
      ORDER BY u.points DESC
      LIMIT ${limit}
    `;
    return rows.map((r) => ({
      id: r.id as string,
      name: r.name as string,
      avatarUrl: (r.avatar_url as string | null) ?? undefined,
      points: r.pts as number,
      rank: r.rnk as number,
      postCount: r.post_count as number,
      rankChange: null,
    }));
  }

  // Hidden users are excluded *before* RANK() runs, in both windows. Filtering
  // them out after ranking would leave holes in the numbering — a visible 1, 3,
  // 4 that tells everyone exactly how many people are hiding and roughly where
  // they sit, which is the thing the switch is for.
  const rows = await sql`
    WITH ranked_users AS (
      SELECT id FROM users WHERE NOT hide_from_leaderboard
    ),
    cur AS (
      SELECT user_id, SUM(amount)::int AS pts
      FROM point_events WHERE created_at >= ${bounds.start.toISOString()}
        AND user_id IN (SELECT id FROM ranked_users)
      GROUP BY user_id
    ),
    prev AS (
      SELECT user_id, SUM(amount)::int AS pts
      FROM point_events
      WHERE created_at >= ${bounds.prevStart.toISOString()}
        AND created_at < ${bounds.start.toISOString()}
        AND user_id IN (SELECT id FROM ranked_users)
      GROUP BY user_id
    ),
    cur_ranked AS (
      SELECT user_id, pts, RANK() OVER (ORDER BY pts DESC)::int AS rnk FROM cur
    ),
    prev_ranked AS (
      SELECT user_id, RANK() OVER (ORDER BY pts DESC)::int AS rnk FROM prev
    )
    SELECT u.id, u.name, u.avatar_url, c.pts, c.rnk, p.rnk AS prev_rnk,
           (SELECT count(*) FROM posts po
             WHERE po.user_id = u.id
               AND po.meal_id IS NULL
               AND po.created_at >= ${bounds.start.toISOString()})::int AS post_count
    FROM cur_ranked c
    JOIN users u ON u.id = c.user_id
    LEFT JOIN prev_ranked p ON p.user_id = c.user_id
    WHERE c.pts > 0
    ORDER BY c.rnk ASC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    avatarUrl: (r.avatar_url as string | null) ?? undefined,
    points: r.pts as number,
    rank: r.rnk as number,
    postCount: r.post_count as number,
    // Unranked last window means "new to the board", not a fall.
    rankChange: r.prev_rnk === null ? null : (r.prev_rnk as number) - (r.rnk as number),
  }));
}

export type UserRank = {
  rank: number | null;
  points: number;
  /** Points needed to catch the person one place above; null when already #1. */
  pointsToNext: number | null;
};

export async function getUserRank(
  userId: string,
  window: LeaderboardWindow = "week"
): Promise<UserRank> {
  const bounds = windowBounds(window);

  const rows = bounds
    ? await sql`
        WITH cur AS (
          SELECT user_id, SUM(amount)::int AS pts
          FROM point_events WHERE created_at >= ${bounds.start.toISOString()}
            AND user_id IN (SELECT id FROM users WHERE NOT hide_from_leaderboard)
          GROUP BY user_id HAVING SUM(amount) > 0
        )
        SELECT pts, rnk, (
          SELECT MIN(c2.pts) FROM cur c2 WHERE c2.pts > r.pts
        ) AS next_pts
        FROM (SELECT user_id, pts, RANK() OVER (ORDER BY pts DESC)::int AS rnk FROM cur) r
        WHERE r.user_id = ${userId}
      `
    : await sql`
        SELECT pts, rnk, (
          SELECT MIN(u2.points) FROM users u2
          WHERE u2.points > r.pts AND NOT u2.hide_from_leaderboard
        ) AS next_pts
        FROM (
          SELECT id, points AS pts, RANK() OVER (ORDER BY points DESC)::int AS rnk
          FROM users WHERE points > 0 AND NOT hide_from_leaderboard
        ) r
        WHERE r.id = ${userId}
      `;

  const row = rows[0];
  if (!row) return { rank: null, points: 0, pointsToNext: null };

  const points = row.pts as number;
  const nextPts = row.next_pts as number | null;
  return {
    rank: row.rnk as number,
    points,
    pointsToNext: nextPts === null ? null : nextPts - points,
  };
}

// One-directional follows (followUser/unfollowUser/getFollowingIds) are
// retired — the spec is explicit that one-directional follows aren't
// supported. Mutual friend requests (below) replace them. The `follows`
// table itself is left in place, same as post_likes/post_votes, rather than
// dropped.

/**
 * Every session row stores `hashToken(token)`. The upgrade path for raw-token
 * rows from before the hashing migration is gone: production held none by
 * 2026-11-06, and it was the one lookup that skipped `expires_at`.
 */
export async function getSessionUserId(token: string): Promise<string | null> {
  const hash = hashToken(token);
  const rows = await sql`
    SELECT user_id FROM sessions WHERE token = ${hash} AND expires_at > now()
  `;
  return rows[0] ? (rows[0].user_id as string) : null;
}

/**
 * The session's user in one round trip.
 *
 * `getCurrentUser` used to be `getSessionUserId` and then `getUserById`: two
 * HTTP calls to Neon, in series, before any authenticated route did its own
 * work. Every API route pays this on every request, so it was the floor under
 * the whole app's latency (probe/PERF-PLAN.md #4). Same rows, one join.
 */
export async function getSessionUser(token: string): Promise<User | null> {
  const hash = hashToken(token);
  const rows = await sql`
    SELECT u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ${hash} AND s.expires_at > now()
  `;
  return rows[0] ? rowToUser(rows[0]) : null;
}

/**
 * Stores the hash, never the raw token (finding #8) — a DB dump hands over
 * nothing usable. `expires_at` gives the row its own clock alongside the
 * cookie's; `SESSION_TTL_SECONDS` (`lib/tokens.ts`) is the one constant both
 * read, so they can't drift apart.
 *
 * Also opportunistically prunes expired rows, the same pattern
 * `loginThrottle.ts` uses for `login_attempts`. Fire-and-forget: a prune
 * failure must never block sign-in.
 */
export async function createSession(token: string, userId: string): Promise<void> {
  await sql`
    INSERT INTO sessions (token, user_id, expires_at)
    VALUES (${hashToken(token)}, ${userId}, now() + make_interval(secs => ${SESSION_TTL_SECONDS}))
  `;
  sql`DELETE FROM sessions WHERE expires_at < now()`.catch(() => {});
}

/**
 * Slides `expires_at` forward on cookie renewal (`/api/auth/me`) so the
 * server-side clock tracks the cookie clock instead of counting down from
 * sign-in.
 */
export async function touchSession(token: string): Promise<void> {
  await sql`
    UPDATE sessions
    SET expires_at = now() + make_interval(secs => ${SESSION_TTL_SECONDS})
    WHERE token = ${hashToken(token)}
  `;
}

/**
 * Visit log: marks that this user opened the signed-in app today (Pacific
 * day). One row per user per day; later opens the same day only bump `opens`
 * and `last_at`. Called from the `/api/auth/me` heartbeat. Never throws: a
 * failed write here must not sign anyone out or slow the app open.
 */
export async function recordVisit(userId: string): Promise<void> {
  try {
    await sql`
      INSERT INTO user_visits (user_id, day)
      VALUES (${userId}, (now() AT TIME ZONE 'America/Los_Angeles')::date)
      ON CONFLICT (user_id, day)
      DO UPDATE SET last_at = now(), opens = user_visits.opens + 1
    `;
  } catch {
    /* analytics only */
  }
}

/**
 * Deletes the session for this raw token, hashing it the same way
 * `getSessionUser` does before matching. Never matches the raw value: it comes
 * straight off the request's cookie, so a raw match would turn a leaked stored
 * hash into a working logout of someone else.
 */
export async function deleteSession(token: string): Promise<void> {
  await sql`DELETE FROM sessions WHERE token = ${hashToken(token)}`;
}

/**
 * End every session this account has, including the caller's.
 *
 * The counterpart to `deleteOtherSessions`, and the difference is the whole
 * reason both exist. Changing a password from inside the account keeps the
 * device you did it on. A password **reset** cannot: the reason someone is
 * resetting is usually that they lost control of the account, so the one
 * session that must not survive is whoever is already signed in on it.
 */
export async function deleteAllSessions(userId: string): Promise<void> {
  await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
}

/**
 * Erase an account and everything it produced. Irreversible — there is no soft
 * delete, no tombstone row and no recovery window, because App Store guideline
 * 5.1.1(v) asks for deletion rather than deactivation and this app has no email
 * channel to run a "we're deleting you in 30 days" window through.
 *
 * **One statement is the whole implementation, and that is on purpose.** Every
 * foreign key pointing at `users` in scripts/migrate.mjs is
 * `ON DELETE CASCADE` — sessions, posts, comments, the six vote tables, saves,
 * point_events, friend_requests, friendships, blocked_users — so the row going
 * away takes the graph with it, in one transaction, with no ordering to get
 * wrong. The single exception is `menu_lookups.requested_by`, which is
 * `ON DELETE SET NULL`: a menu lookup is money already spent and its result is
 * cached for everyone, so the cache survives and only the name of who asked is
 * forgotten. That is the correct outcome, not an oversight.
 *
 * **If you add a table that references `users`, it must cascade**, or the day
 * someone deletes their account this throws a foreign-key violation instead.
 * That is the one way this function can rot, and nothing here can catch it —
 * the constraint lives in the database, not in this file.
 *
 * Comments other people wrote on the deleted user's posts go too, since they
 * cascade from `posts`. Points other people earned by upvoting those posts are
 * kept: `point_events` rows belong to the earner, and only reference the post
 * through an unconstrained `reason` string.
 *
 * The route calling this has already re-verified the password before reaching
 * here — this function trusts that it has.
 */
export async function deleteUser(userId: string): Promise<void> {
  // Collect the user's stored photos (post media incl. meal courses, plus the
  // avatar) BEFORE the delete: the cascade removes the rows that name them, and
  // dropping the rows alone would strand the files in Blob for good. Read back
  // from the DB, never trusted from the caller.
  let urls: string[] = [];
  try {
    const [mediaRows, avatarRows] = await Promise.all([
      sql`SELECT jsonb_array_elements(media)->>'url' AS url
            FROM posts WHERE user_id = ${userId} AND jsonb_array_length(media) > 0`,
      sql`SELECT avatar_url AS url FROM users WHERE id = ${userId}`,
    ]);
    // Only our own blob host, and only paths this user owns — the same
    // ownership check deletePost applies.
    urls = [...mediaRows, ...avatarRows]
      .map((r) => r.url as string | null)
      .filter((u): u is string => typeof u === "string" && storedPhotoOwner(u) === userId);
  } catch (err) {
    console.error(`[deleteUser] ${userId}: could not list photos to delete`, err);
  }

  // Restaurants whose cover may have been this user's photo; refreshed (and
  // the route already invalidates every page they posted on) once the cascade has run.
  let restaurantIds: string[] = [];
  try {
    const rs = (await sql`SELECT DISTINCT restaurant_id FROM posts
      WHERE user_id = ${userId} AND restaurant_id IS NOT NULL`) as { restaurant_id: string }[];
    restaurantIds = rs.map((r) => r.restaurant_id);
  } catch {
    /* A cover refresh is never worth blocking account deletion. */
  }

  // rate_limit_hits has no foreign key to users, so the cascade below does not
  // reach it. These rows say only "this account did X at this time", but they
  // are still about the person, so they go with the account. Keys are either
  // the id itself or the id followed by ':' (the per-number phone counter).
  // Best effort: a failed tidy-up must not stop someone deleting their account,
  // and whatever is left is swept within 30 days (pruneOccasionally in
  // lib/rateLimit.ts deletes every row older than that, whatever its scope).
  //
  // The per-number phone counter is keyed by the keyed hash of the number
  // alone, with no user id in it, so it is matched by the hash on file. Read
  // on its own and allowed to fail: before the phone columns are migrated in
  // there is no such column, and no such rows either.
  let phoneHash: string | null = null;
  try {
    const rows = await sql`SELECT phone_hmac FROM users WHERE id = ${userId}`;
    phoneHash = (rows[0]?.phone_hmac as string | null | undefined) ?? null;
  } catch {
    /* see above */
  }
  try {
    await sql`
      DELETE FROM rate_limit_hits
      WHERE key = ${userId} OR key LIKE ${escapeLike(userId) + ":%"}
        OR (${phoneHash}::text IS NOT NULL AND scope = 'phone-send:number' AND key = ${phoneHash}::text)
    `;
  } catch {
    /* see above */
  }

  await sql`DELETE FROM users WHERE id = ${userId}`;

  for (const rid of restaurantIds) {
    try {
      await refreshRestaurantCover(rid, urls);
    } catch {
      /* see above */
    }
  }

  if (urls.length === 0) return;
  try {
    await del(urls);
  } catch (err) {
    console.error(
      `[deleteUser] ${userId}: account deleted, ${urls.length} photo(s) left behind`,
      err,
    );
  }
}

export type Comment = {
  id: string;
  /** Null on a top-level comment; otherwise the comment this one replies to. */
  parentId: string | null;
  userId: string;
  authorName: string;
  authorAvatarUrl?: string;
  text: string;
  createdAt: string;
  /**
   * Public, exactly like a post's. Rendered as the net score between the
   * arrows, never as two numbers — and the voters themselves are never named,
   * the same rule the post upvote list follows.
   */
  upvoteCount: number;
  downvoteCount: number;
  /**
   * This viewer's own vote, or null. A single field rather than the two
   * booleans on Post: the three states are mutually exclusive, and a thread
   * renders hundreds of these, so the shape that can't express an impossible
   * state is the one worth having here.
   */
  myVote: VoteDirection | null;
};

export type PostMedia = {
  url: string;
  type: "image" | "video";
  alt?: string;
};

export type Post = {
  id: string;
  userId: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorPoints: number;
  text: string;
  restaurant?: string;
  restaurantId?: string;
  restaurantLat?: number;
  restaurantLng?: number;
  dishName?: string;
  /** What kind of plate it is (lib/plateLabels.ts), or absent when unlabeled. */
  category?: string;
  /** Traits of the plate (healthy, spicy ...), or absent when unlabeled. */
  traits?: string[];
  price?: string;
  /**
   * A restaurant review's star count (1-5) or a dish review's percent
   * (0-100) — which one `ratingKind` says. Undefined `ratingKind` on a row
   * that still has a `rating` means the row predates this split: it's a
   * flattened 0-10 number from the old single-scale scheme, kept rendering
   * that way rather than reinterpreted.
   */
  rating?: number;
  ratingKind?: "restaurant" | "dish";
  locationLabel?: string;
  vibe?: string;
  media: PostMedia[];
  /**
   * Snapshot of the author's share-photos toggle at the moment this post was
   * created — not a live read of users.share_photos_publicly. That's what
   * keeps flipping the toggle on non-retroactive: this stays whatever it was
   * born as regardless of later account changes.
   */
  photosPublic: boolean;
  createdAt: string;
  /**
   * Public, ranks Discover. The full upvoter list has no privacy reason to
   * exist — anyone can already see the count — so this is just a total.
   */
  upvoteCount: number;
  /**
   * Public too, and the other half of the pair Discover ranks on. Shown to
   * readers only as the net score (upvotes minus downvotes) — the card never
   * prints "12 people disliked this" next to someone's dinner.
   */
  downvoteCount: number;
  /** Whether the requesting viewer has upvoted this post. False with no viewer. */
  upvotedByMe: boolean;
  /** Whether the requesting viewer has downvoted it. Never true alongside upvotedByMe. */
  downvotedByMe: boolean;
  /**
   * Whether the requesting viewer has hearted this post. Deliberately NOT a
   * full heartedBy list — the author-only "who hearted this" view is a
   * separate, access-checked function (getHeartsForAuthor), never folded into
   * the shape every viewer of a post receives.
   */
  heartedByMe: boolean;
  /**
   * How many people hearted this post — **only ever populated for the post's
   * own author**, and null or absent for everybody else.
   *
   * A count is a weaker disclosure than the list `getHeartsForAuthor` guards,
   * but it is the same disclosure in kind: hearts are private in this app, so
   * "nine people hearted your plate" is the author's number and nobody else's.
   * The rule is therefore enforced the same way — inside the query, by a CASE
   * on `p.user_id`, so a row the requester did not write cannot carry a count
   * even in memory. It is deliberately NOT filtered out in JS afterwards,
   * where a later refactor of the mapping could quietly restore the leak.
   *
   * Only `getProfilePosts` selects it, because only the author's own profile
   * has a use for it; every other query leaves it undefined. Absent means "not
   * yours to see", never "zero" — a plate with no hearts reports 0.
   */
  heartCount?: number | null;
  /**
   * Whether the requesting viewer has saved this post. Deliberately NOT the
   * full list of savers — that list is a behavioral profile (which plates a
   * given user has bookmarked) and is never assembled for a caller other
   * than the saver themselves (see getProfilePosts' own id-from-session
   * rule). Scoped to viewerId the same way upvotedByMe/heartedByMe are.
   */
  savedByMe: boolean;
  comments: Comment[];
  /**
   * The other plates of a meal, when this post is the hero row of one. Each
   * course is its own `posts` row (meal_id = this id) so it counts wherever a
   * plate counts; here it is carried as the little that the collage draws —
   * name, price, percent, one photo. Absent on a plain single-plate post.
   * Entry order (`course_index`); the hero's own plate is not repeated here.
   */
  courses?: PostCourse[];
  /** Set on a course row: the hero post this plate belongs to. */
  mealId?: string;
};

export type PostCourse = {
  id: string;
  dishName?: string;
  /** Set by `resolvePostRefs` when the name matches a line on the menu. */
  dishId?: string;
  price?: string;
  rating?: number;
  media: PostMedia[];
};

/**
 * `includeHearts` defaults true for getPosts/getPostById/getFriendsFeed,
 * where heartedByMe is legitimate per-viewer state. getDiscoverFeed passes
 * false: Discover's PostActions has no heart control at all (its
 * PostActionsProps variant doesn't even have a `hearted` field), so there is
 * no use for the value there — and this is what makes "getDiscoverFeed never
 * touches post_hearts" a literal, mechanical fact about this function's own
 * call graph, not just a true-in-practice observation about an unused field.
 */
async function hydratePosts(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  postRows: any[],
  viewerId: string | null = null,
  includeHearts = true,
): Promise<Post[]> {
  if (postRows.length === 0) return [];
  const ids = postRows.map((r) => r.id as string);

  // The photo privacy gate, in the one place every post passes through
  // (probe/SECURITY-FINDINGS.md #1, #3). A plate whose author has not opted
  // into public photos shows its media to three viewers only: the author, a
  // mutual friend, and nobody else. Discover already strips this in SQL and
  // the friends feed only selects friends' posts, so for those callers this
  // is a no-op; it exists for getPostById, getProfilePosts (saved posts you
  // may no longer be friends with) and getPosts, which used to hand the raw
  // column to anyone holding a post id. Deciding here rather than in each
  // SELECT means a future caller cannot forget it.
  const gatedAuthorIds = Array.from(
    new Set(
      postRows
        .filter(
          (r) =>
            !r.photos_public &&
            r.user_id !== viewerId &&
            Array.isArray(r.media) &&
            r.media.length > 0,
        )
        .map((r) => r.user_id as string),
    ),
  );

  // Seven round trips, not eleven (probe/PERF-PLAN.md #5): the up and down
  // directions of each vote read are one UNION ALL query each, tagged by
  // direction, instead of two queries that differ only in table name. Every
  // one is an HTTP call to Neon, and they multiply by concurrent readers.
  const [
    mySaveRows,
    commentRows,
    commentVoteRows,
    myCommentVoteRows,
    postVoteRows,
    myPostVoteRows,
    myHeartRows,
    friendRows,
    courseRows,
    blockedIds,
  ] = await Promise.all([
    // Scoped to the viewer's own row only — like myHeartRows below, never the
    // full list of who saved a post (probe/CLAUDE-SECURITY... F34: that list
    // is a private, reconstructable saved-post profile per user).
    viewerId
      ? sql`SELECT post_id FROM post_saves WHERE post_id = ANY(${ids}) AND user_id = ${viewerId}`
      : Promise.resolve([]),
    // Flat, in the order they were written. The reply tree is assembled from
    // parent_id by whoever renders it — a recursive CTE would order the rows
    // for one presentation (depth-first, oldest-first) and the thread offers
    // two sorts, so the shape stays flat and the client decides.
    sql`
      SELECT c.id, c.post_id, c.parent_id, c.user_id, c.text, c.created_at,
             u.name AS author_name, u.avatar_url AS author_avatar_url
      FROM comments c
      JOIN users u ON u.id = c.user_id
      WHERE c.post_id = ANY(${ids})
      ORDER BY c.created_at ASC
    `,
    sql`
      SELECT comment_id, sum(up)::int AS up, sum(down)::int AS down
      FROM (
        SELECT cv.comment_id, 1 AS up, 0 AS down
        FROM comment_upvotes cv JOIN comments c ON c.id = cv.comment_id
        WHERE c.post_id = ANY(${ids})
        UNION ALL
        SELECT cv.comment_id, 0, 1
        FROM comment_downvotes cv JOIN comments c ON c.id = cv.comment_id
        WHERE c.post_id = ANY(${ids})
      ) v
      GROUP BY comment_id
    `,
    // Scoped to this viewer's own rows, like the post-vote reads below — the
    // full list of who voted on a comment is never assembled anywhere.
    viewerId
      ? sql`
          SELECT cv.comment_id, 'up' AS dir
          FROM comment_upvotes cv JOIN comments c ON c.id = cv.comment_id
          WHERE c.post_id = ANY(${ids}) AND cv.user_id = ${viewerId}
          UNION ALL
          SELECT cv.comment_id, 'down' AS dir
          FROM comment_downvotes cv JOIN comments c ON c.id = cv.comment_id
          WHERE c.post_id = ANY(${ids}) AND cv.user_id = ${viewerId}
        `
      : Promise.resolve([]),
    sql`
      SELECT post_id, sum(up)::int AS up, sum(down)::int AS down
      FROM (
        SELECT post_id, 1 AS up, 0 AS down FROM post_upvotes WHERE post_id = ANY(${ids})
        UNION ALL
        SELECT id, upvote_boost, 0 FROM posts WHERE id = ANY(${ids}) AND upvote_boost > 0
        UNION ALL
        SELECT post_id, 0, 1 FROM post_downvotes WHERE post_id = ANY(${ids})
      ) v
      GROUP BY post_id
    `,
    // Scoped to the viewer's own row only — never the full upvoter list's
    // counterpart for hearts, and upvotes are public anyway so this is just
    // a convenience, not a privacy boundary.
    viewerId
      ? sql`
          SELECT post_id, 'up' AS dir FROM post_upvotes
          WHERE post_id = ANY(${ids}) AND user_id = ${viewerId}
          UNION ALL
          SELECT post_id, 'down' AS dir FROM post_downvotes
          WHERE post_id = ANY(${ids}) AND user_id = ${viewerId}
        `
      : Promise.resolve([]),
    // The privacy boundary: this is the ONLY heart data hydratePosts ever
    // reads, and it is scoped to "did this one viewer heart it" — never the
    // full list of who did. getHeartsForAuthor is the only place that list
    // exists, and it is access-checked there. Skipped entirely when the
    // caller is Discover — see includeHearts above.
    viewerId && includeHearts
      ? sql`SELECT post_id FROM post_hearts WHERE post_id = ANY(${ids}) AND user_id = ${viewerId}`
      : Promise.resolve([]),
    // Which of the gated authors above are the viewer's mutual friends. Only
    // asked when there is something to gate, so most feed pages skip it.
    viewerId && gatedAuthorIds.length > 0
      ? sql`
          SELECT user_a, user_b FROM friendships
          WHERE (user_a = ${viewerId} AND user_b = ANY(${gatedAuthorIds}))
             OR (user_b = ${viewerId} AND user_a = ANY(${gatedAuthorIds}))
        `
      : Promise.resolve([]),
    // The other courses of any meal in this page. Course rows never reach a
    // feed on their own (every feed reader filters `meal_id IS NULL`), so this
    // is the one read that fetches them, and it fetches only what the
    // collage draws. Their media goes through the same gate as the hero's
    // below — same author, same photos_public snapshot, written together.
    sql`
      SELECT id, meal_id, dish_name, price, rating, media
      FROM posts
      WHERE meal_id = ANY(${ids})
      ORDER BY course_index ASC
    `,
    // A block hides people's comments as well as their posts: a blocked pair
    // meeting under a third person's plate is still contact.
    viewerId ? getBlockedEitherWayIds(viewerId) : Promise.resolve([] as string[]),
  ]);

  const blockedCommenters = new Set(blockedIds);

  const coursesByMeal = new Map<string, typeof courseRows>();
  for (const c of courseRows) {
    const list = coursesByMeal.get(c.meal_id as string) ?? [];
    list.push(c);
    coursesByMeal.set(c.meal_id as string, list);
  }

  const friendIds = new Set(
    friendRows.map((r) => (r.user_a === viewerId ? r.user_b : r.user_a) as string),
  );
  const maySeeMedia = (row: { photos_public?: boolean; user_id: string }) =>
    Boolean(row.photos_public) || row.user_id === viewerId || friendIds.has(row.user_id);

  const upvoteCounts = new Map(postVoteRows.map((r) => [r.post_id as string, r.up as number]));
  const downvoteCounts = new Map(postVoteRows.map((r) => [r.post_id as string, r.down as number]));
  const myUpvotes = new Set(
    myPostVoteRows.filter((r) => r.dir === "up").map((r) => r.post_id as string),
  );
  const myDownvotes = new Set(
    myPostVoteRows.filter((r) => r.dir === "down").map((r) => r.post_id as string),
  );
  const myHearts = new Set(myHeartRows.map((r) => r.post_id as string));
  const mySaves = new Set(mySaveRows.map((r) => r.post_id as string));

  const commentUpvotes = new Map(
    commentVoteRows.map((r) => [r.comment_id as string, r.up as number]),
  );
  const commentDownvotes = new Map(
    commentVoteRows.map((r) => [r.comment_id as string, r.down as number]),
  );
  const myCommentVotes = new Map<string, "up" | "down">(
    myCommentVoteRows.map((r) => [r.comment_id as string, r.dir as "up" | "down"]),
  );

  return postRows.map((row) => {
    const postId = row.id as string;
    const courses = coursesByMeal.get(postId);
    return {
      id: postId,
      mealId: row.meal_id ?? undefined,
      courses: courses
        ? courses.map((c) => ({
            id: c.id as string,
            dishName: (c.dish_name as string | null) ?? undefined,
            price: (c.price as string | null) ?? undefined,
            rating: c.rating === null || c.rating === undefined ? undefined : Number(c.rating),
            media: maySeeMedia(row) ? ((c.media as PostMedia[] | null) ?? []) : [],
          }))
        : undefined,
      userId: row.user_id,
      authorName: row.author_name,
      authorAvatarUrl: row.author_avatar_url ?? undefined,
      authorPoints: row.author_points ?? 0,
      text: row.text,
      restaurant: row.restaurant ?? undefined,
      restaurantId: row.restaurant_id ?? undefined,
      restaurantLat: row.restaurant_lat === null ? undefined : Number(row.restaurant_lat),
      restaurantLng: row.restaurant_lng === null ? undefined : Number(row.restaurant_lng),
      dishName: row.dish_name ?? undefined,
      category: row.category ?? undefined,
      traits: row.traits ?? undefined,
      price: row.price ?? undefined,
      // NUMERIC comes back as a string over the HTTP driver.
      rating: row.rating === null || row.rating === undefined ? undefined : Number(row.rating),
      ratingKind: row.rating_kind ?? undefined,
      locationLabel: row.location_label ?? undefined,
      vibe: row.vibe ?? undefined,
      // Stripped, not filtered client-side: a URL that leaves the server is
      // public forever, because the blob store itself has no access check.
      media: maySeeMedia(row) ? ((row.media as PostMedia[] | null) ?? []) : [],
      photosPublic: row.photos_public ?? false,
      createdAt: new Date(row.created_at).toISOString(),
      upvoteCount: upvoteCounts.get(postId) ?? 0,
      downvoteCount: downvoteCounts.get(postId) ?? 0,
      upvotedByMe: myUpvotes.has(postId),
      downvotedByMe: myDownvotes.has(postId),
      heartedByMe: myHearts.has(postId),
      // Carried straight through from whatever the SELECT decided, never
      // computed here: hydratePosts serves every viewer of every post, so it
      // is the last place that should be deciding who may know a heart count.
      // Only getProfilePosts asks for the column, and its CASE has already
      // nulled it for anything the requester did not write.
      heartCount: row.heart_count ?? null,
      savedByMe: mySaves.has(postId),
      comments: commentRows
        .filter((c) => c.post_id === postId && !blockedCommenters.has(c.user_id as string))
        .map((c) => ({
          id: c.id as string,
          parentId: (c.parent_id as string | null) ?? null,
          userId: c.user_id as string,
          authorName: c.author_name as string,
          authorAvatarUrl: (c.author_avatar_url as string | null) ?? undefined,
          text: c.text as string,
          createdAt: new Date(c.created_at as string).toISOString(),
          upvoteCount: commentUpvotes.get(c.id as string) ?? 0,
          downvoteCount: commentDownvotes.get(c.id as string) ?? 0,
          myVote: myCommentVotes.get(c.id as string) ?? null,
        })),
    };
  });
}

const POST_SELECT = `
  SELECT p.id, p.user_id, p.text, p.restaurant, p.created_at,
         p.restaurant_id, p.restaurant_lat, p.restaurant_lng,
         p.dish_name, p.category, p.traits, p.price, p.rating, p.rating_kind, p.location_label, p.media,
         p.vibe, p.photos_public, p.meal_id,
         u.name AS author_name, u.avatar_url AS author_avatar_url,
         u.points AS author_points
  FROM posts p
  JOIN users u ON u.id = p.user_id
`;

/** The labeled restaurants among `ids`: id -> occasions (unlabeled ones are left out). */
export async function getRestaurantOccasions(ids: readonly string[]): Promise<Record<string, string[]>> {
  if (ids.length === 0) return {};
  const rows = await sql`
    SELECT id, occasions FROM restaurants WHERE id = ANY(${[...ids]}) AND occasions IS NOT NULL
  `;
  return Object.fromEntries(rows.map((r) => [String(r.id), r.occasions as string[]]));
}

/**
 * The restaurants behind `ids`, in either city and listed or not, as the fields
 * a feed post needs. For `resolvePostRefs`, whose corpus holds only San Diego's
 * listed rows: a post's own id is where it was eaten, whatever that corpus has.
 */
export async function getPlacesByIds(ids: readonly string[]): Promise<FeedPlace[]> {
  if (ids.length === 0) return [];
  const rows = await sql`
    SELECT id, name, cuisine, cuisine_tags, cuisine_secondary, neighborhood
    FROM restaurants WHERE id = ANY(${[...ids]})
  `;
  return rows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    cuisine: (row.cuisine as string | null) ?? null,
    cuisineTags: (row.cuisine_tags as string | null) ?? "",
    ...((row.cuisine_secondary as string[] | null)?.length
      ? { cuisineSecondary: row.cuisine_secondary as string[] }
      : {}),
    neighborhood: row.neighborhood as string,
  }));
}

/**
 * This restaurant plus every other branch of it that has a post, in any city.
 *
 * A restaurant page's reviews are the whole chain's (Calvin, Dec 23, 2026),
 * while the map and the feed keep each post at the branch it was eaten at. The
 * scores stay per branch too. Branches are matched by `brandKey`, the rule the
 * "Other locations" strip uses. Starting from the posted restaurants keeps the
 * candidates to a few hundred rows rather than the whole table.
 */
async function getReviewedBranchIds(restaurantId: string): Promise<string[]> {
  const rows = await sql`
    SELECT id, name, neighborhood, city FROM restaurants
    WHERE id = ${restaurantId}
       OR id IN (SELECT restaurant_id FROM posts WHERE restaurant_id IS NOT NULL)
  `;
  const keyOf = (row: (typeof rows)[number]) =>
    brandKey(row.name as string, [row.neighborhood as string | null, row.city as string | null]);
  const self = rows.find((row) => row.id === restaurantId);
  const key = self ? keyOf(self) : "";
  // A name with no Latin letters folds to nothing, and nothing matches nothing.
  if (!key) return [restaurantId];
  return rows.filter((row) => keyOf(row) === key).map((row) => row.id as string);
}

/** Most plates one restaurant thread will carry, newest kept. */
const RESTAURANT_THREAD_LIMIT = 200;

/**
 * The plates at one restaurant and its other branches, oldest first, for its
 * comment thread. Replaced `getPosts`, which handed every post in the table to
 * any signed-out caller and left the page to filter them. Matches the ids or
 * the name, because older rows carry only the free-text name.
 */
export async function getRestaurantPosts(
  restaurantId: string,
  restaurantName: string,
  viewerId: string | null = null,
): Promise<Post[]> {
  const [blockedIds, branchIds] = await Promise.all([
    viewerId ? getBlockedEitherWayIds(viewerId) : [],
    getReviewedBranchIds(restaurantId),
  ]);
  const rows = await sql.query(
    `SELECT * FROM (
       ${POST_SELECT}
       WHERE p.user_id != ALL($1) AND p.meal_id IS NULL
         AND (p.restaurant_id = ANY($2) OR p.restaurant = $3)
       ORDER BY p.created_at DESC
       LIMIT ${RESTAURANT_THREAD_LIMIT}
     ) recent ORDER BY created_at ASC`,
    [blockedIds, branchIds, restaurantName],
  );
  return hydratePosts(rows, viewerId);
}

/**
 * Everything one profile screen needs: the posts you wrote, plus the posts
 * you saved, in one round trip.
 *
 * **This exists because the profile was downloading the entire corpus to
 * render six plates.** It called `getPosts()` — every row in the table — and
 * filtered client-side for `userId === account.id`, which meant 531 posts and
 * 328KB over the wire so that 1.1% of it could be shown, and `hydratePosts`
 * running its vote/comment/save fan-out across all 531 on every profile view.
 * That cost does not stay still either: it grows with the size of the app,
 * on a screen whose content does not.
 *
 * The `OR` is what keeps it one query rather than two: the saved grid and the
 * plate shelves are both on this screen, and fetching them separately would
 * trade one oversized request for two round trips plus a second hydration.
 * Both sets pass through the same `savedByMe`/`userId` fields the callers
 * already filter on, so the client code splitting them apart is unchanged —
 * `savedByMe` reads correctly here because this is always called with
 * `viewerId === userId` (the caller's own profile), never a third party's.
 *
 * Takes the id from the session at the call site, never from a query
 * parameter — a caller-supplied id here would hand anyone another person's
 * saved-post list, which is not public.
 *
 * **It is also the only query that selects a heart count, and the reason it
 * can is the CASE below.** The profile's plate badge counts every reaction a
 * plate has drawn — upvotes, comments and hearts together — which means the
 * author's own screen needs the third number the rest of the app is forbidden
 * to know. But this result set is mixed: the `OR` deliberately returns other
 * people's posts (the ones you saved), and a heart count on one of those would
 * be a straight leak of somebody else's private number. So the count is
 * decided by the same row that decides whether you may have it, in SQL, and
 * `heart_count` comes back NULL for every saved post. Doing it in JS after the
 * fact would put one refactor between here and the leak; doing it here means
 * the leak would have to be written on purpose.
 */
export async function getProfilePosts(
  userId: string,
  viewerId: string | null = null
): Promise<Post[]> {
  const rows = await sql.query(
    `SELECT p.*,
            CASE WHEN p.user_id = $1
                 THEN (SELECT count(*)::int FROM post_hearts h WHERE h.post_id = p.id)
                 ELSE NULL
            END AS heart_count
       FROM (${POST_SELECT}
             WHERE p.meal_id IS NULL
               AND (p.user_id = $1
                OR p.id IN (SELECT post_id FROM post_saves WHERE user_id = $1))) p
      ORDER BY p.created_at ASC`,
    [userId]
  );
  return hydratePosts(rows, viewerId);
}

/**
 * One post by id, as the viewer is allowed to see it. Media is gated by
 * hydratePosts; a post whose author has blocked the viewer, or whom the viewer
 * has blocked, reads as not found rather than as forbidden, so the id itself
 * confirms nothing. Callers that pass no viewer (vote, save, heart, report,
 * delete) get the row for ownership and existence checks only and never send
 * it to a client.
 */
export async function getPostById(id: string, viewerId: string | null = null): Promise<Post | null> {
  const rows = await sql.query(`${POST_SELECT} WHERE p.id = $1`, [id]);
  const row = rows[0];
  if (!row) return null;
  if (viewerId && row.user_id !== viewerId) {
    const block = await getBlockStatus(viewerId, row.user_id as string);
    if (block !== "none") return null;
  }
  const hydrated = await hydratePosts(rows, viewerId);
  return hydrated[0] ?? null;
}

/**
 * The plates a public profile (`/u/[id]`, `/m/u/[id]`) is allowed to show for
 * someone who isn't you: what they posted, newest first, and nothing else.
 *
 * Deliberately not `getProfilePosts` — that function also returns the
 * subject's *saved* posts and its own doc comment says exactly why a
 * caller-supplied id must never reach it: "a caller-supplied id here would
 * hand anyone another person's saved-post list, which is not public." This
 * query only ever runs `WHERE p.user_id = $1`, no `OR post_saves`.
 *
 * Media is gated the same way `getDiscoverFeed` gates it — stripped in SQL
 * when `photos_public` is false, not filtered after the fact — because unlike
 * `getProfilePosts` (account-owner only) or `getPostById` (single post, own
 * access-control at the call site), this is the one query built to answer a
 * stranger's request for another person's whole history, so the private-photo
 * invariant has to hold here even if every other call site got it right.
 *
 * `includeHearts` is false: a heart count is author-only (see
 * `getProfilePosts`), and the viewer here is never guaranteed to be the
 * author.
 */
export async function getUserPublicPosts(
  userId: string,
  viewerId: string | null = null
): Promise<Post[]> {
  const rows = await sql`
    SELECT p.id, p.user_id, p.text, p.restaurant, p.created_at,
           p.restaurant_id, p.restaurant_lat, p.restaurant_lng,
           p.dish_name, p.price, p.rating, p.rating_kind, p.location_label,
           CASE WHEN p.photos_public THEN p.media ELSE '[]'::jsonb END AS media,
           p.vibe, p.photos_public,
           u.name AS author_name, u.avatar_url AS author_avatar_url,
           u.points AS author_points
    FROM posts p
    JOIN users u ON u.id = p.user_id
    WHERE p.user_id = ${userId} AND p.meal_id IS NULL
    ORDER BY p.created_at DESC
  `;
  return hydratePosts(rows, viewerId, /* includeHearts */ false);
}

/** What the flavor wheel needs from a post; `Post` satisfies it. */
export type WheelSource = {
  id?: string | null;
  restaurant?: string | null;
  restaurantId?: string | null;
  dishName?: string | null;
  text?: string | null;
  rating?: number | null;
  ratingKind?: string | null;
};

const foldDishName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * A person's flavor wheel, built from the posts the caller hands in.
 *
 * **The caller chooses the posts, and that is the privacy rule.** The owner's
 * route passes the owner's own posts; the public profile passes what
 * `getUserPublicPosts` already returned for that viewer. This function never
 * looks up anybody's posts itself, so it cannot show a visitor a plate the
 * profile page would not.
 *
 * The scored wheel (scoredWheelFor) comes first, for everyone. Failing that, a
 * hand-built snapshot (lib/flavorWheelSnapshots.ts) where one exists;
 * everyone else gets the live calculation (lib/flavorWheelLive.ts), which
 * returns null until there are a few plates to read. The one query here is
 * for menu descriptions of the restaurants involved, which are public data.
 * Any failure is "no wheel", never an error on the page.
 */
export async function getFlavorWheelFor(
  userId: string,
  posts: readonly WheelSource[],
  opts: { withNext?: boolean } = {},
): Promise<FlavorWheel | null> {
  /* Computed Try next (getTryNextFor): the owner's own view only, and only for the gated accounts. Any
     failure or an empty answer keeps what was shown before. */
  const auto = async () =>
    opts.withNext && (TRY_NEXT_AUTO_EVERYONE || isForMeUser(userId)) ? ((await getTryNextFor(userId, posts)) ?? []) : [];
  const snapshot = FLAVOR_WHEELS[userId];
  /* The scored wheel first: the same plates and the same maths as the hand-built ones, for everyone,
     redone on every post. The snapshot, then the word-list wheel, are what is left when it cannot be built. */
  if (snapshot || posts.filter((p) => p.dishName?.trim() && p.restaurant?.trim()).length >= UNLOCK_POSTS) {
    const scored = await scoredWheelFor(userId, posts, snapshot).catch(() => null);
    if (scored) return { ...scored, next: await auto() };
  }
  if (snapshot) {
    const next = await auto();
    return next.length > 0 ? { ...snapshot, next } : snapshot;
  }
  try {
    const named = posts.filter((p) => p.dishName?.trim() && p.restaurant?.trim());
    if (named.length < UNLOCK_POSTS) return null;
    const ids = Array.from(new Set(named.map((p) => p.restaurantId).filter((x): x is string => !!x)));
    const menu = new Map<string, string>();
    if (ids.length > 0) {
      const rows = await sql`
        SELECT restaurant_id, name, description FROM dishes
        WHERE restaurant_id = ANY(${ids}) AND description IS NOT NULL AND description <> ''
      `;
      for (const r of rows) menu.set(`${r.restaurant_id}|${foldDishName(r.name as string)}`, r.description as string);
    }
    const plates: WheelPlate[] = named.map((p) => ({
      restaurant: p.restaurant!.trim(),
      dish: p.dishName!.trim(),
      text: p.text ?? null,
      menu: p.restaurantId ? (menu.get(`${p.restaurantId}|${foldDishName(p.dishName!)}`) ?? null) : null,
      /* A pre-2026 restaurant review carries 1-5 stars; the wheel reads 0-100. */
      rating: typeof p.rating === "number" ? (p.ratingKind === "restaurant" ? p.rating * 20 : p.rating) : null,
    }));
    const live = buildLiveWheel(plates);
    if (!live) return live;
    const next = await auto();
    return next.length > 0 ? { ...live, next } : live;
  } catch {
    return null;
  }
}

/**
 * A person's flavor personality (lib/eaterType.ts: "The Challenger" and the
 * like), read off their flavor wheel.
 *
 * The same read `/api/account/flavor-wheel` makes for the caller, for the
 * public profile on the phone, which names the type under the person's card.
 * It builds the wheel from all of their posts, the way that route does, and
 * hands back the type's key and name and nothing it was computed from: the
 * reading (which names the flavors they lean toward), `because` and `streak`
 * are blanked here, because those are the owner's to see. Null when the wheel
 * cannot support a type yet, and null rather than a throw if the read fails:
 * the profile draws without it.
 */
export async function getEaterTypeFor(userId: string): Promise<EaterType | null> {
  try {
    const rows = (await sql`
      SELECT p.dish_name, p.rating, p.rating_kind, p.text, p.restaurant, p.restaurant_id, r.cuisine
      FROM posts p
      LEFT JOIN restaurants r ON r.id = p.restaurant_id
      WHERE p.user_id = ${userId}
      ORDER BY p.created_at
    `) as (EaterRow & { rating: number | string | null; rating_kind: string | null; text: string | null; restaurant: string | null })[];
    const wheel = await getFlavorWheelFor(
      userId,
      rows.map((r) => ({
        restaurant: r.restaurant,
        restaurantId: r.restaurant_id,
        dishName: r.dish_name,
        text: r.text,
        rating: r.rating == null ? null : Number(r.rating),
        ratingKind: r.rating_kind,
      })),
    );
    const type = eaterTypeOf(wheel?.wheel, rows);
    return type && { ...type, read: "", because: [], streak: null };
  } catch {
    return null;
  }
}

/**
 * Each user's posts, grouped by cuisine and restaurant — the one query
 * behind the profile's Taste match (see lib/tasteMatch.ts).
 *
 * One grouped read for any number of users, not a fetch of whole posts: the
 * match needs counts, and a per-restaurant grain is the finest it asks for (the
 * friend's most-posted place in a cuisine). `meal_id IS NULL` is the same
 * convention as `getUserPublicPosts` — a meal's plates are not separate
 * posts. A post with no `restaurant_id`, or at a restaurant with no `cuisine`,
 * says nothing about taste and drops out of the join. `restaurant_id` is a soft
 * reference, so a deleted restaurant drops out the same way.
 *
 * `listed` rides along so the "try their pick" link is never an unlisted
 * restaurant (whose page 404s); unlisted posts still count toward the mix.
 */
export async function getCuisineCounts(userIds: string[]): Promise<CuisineCountRow[]> {
  if (userIds.length === 0) return [];
  /* Secondaries split the post (probe/retag-scope.md §4): a place with none
     gives its main 1.0; otherwise main 0.7 and the secondaries share 0.3. Each
     post still sums to 1, so totals and MIN_POSTS stay exact. */
  const rows = await sql`
    WITH pr AS (
      SELECT p.user_id, r.id, r.name, r.listed, r.cuisine,
             coalesce(r.cuisine_secondary, '{}') AS sec
      FROM posts p
      JOIN restaurants r ON r.id = p.restaurant_id
      WHERE p.user_id = ANY(${userIds}) AND p.meal_id IS NULL AND r.cuisine IS NOT NULL
    ), w AS (
      SELECT user_id, id, name, listed, cuisine,
             CASE WHEN cardinality(sec) = 0 THEN 1.0 ELSE 0.7 END AS w
      FROM pr
      UNION ALL
      SELECT user_id, id, name, listed, s, 0.3 / cardinality(sec)
      FROM pr, unnest(sec) AS s
    )
    SELECT user_id, cuisine, id AS restaurant_id, name AS restaurant_name, listed,
           round(SUM(w), 4)::float8 AS n
    FROM w
    GROUP BY user_id, cuisine, id, name, listed
  `;
  return rows.map((r) => ({
    userId: r.user_id as string,
    cuisine: r.cuisine as string,
    restaurantId: r.restaurant_id as string,
    restaurantName: r.restaurant_name as string,
    listed: r.listed as boolean,
    count: r.n as number,
  }));
}

/**
 * What the Taste match card needs on `otherId`'s profile, from `viewerId`'s side.
 *
 * Returns `null` when the card must not render at all — viewing yourself, or
 * anyone who isn't a friend — and `{ match: null }` when it renders its empty
 * state (too few cuisine-tagged plates on either side). The two are different
 * answers: no card versus "post a few more plates".
 *
 * The caller has already refused a blocked pair (both profile pages 404 on
 * `getBlockStatus` first), so blocks never reach this function.
 */
export async function getTasteMatchForProfile(
  viewerId: string,
  otherId: string
): Promise<{ match: TasteMatch | null } | null> {
  if (viewerId === otherId) return null;
  if ((await getFriendStatus(viewerId, otherId)) !== "friends") return null;
  const rows = await getCuisineCounts([viewerId, otherId]);
  return { match: computeTasteMatch(tasteInputFor(rows, viewerId), tasteInputFor(rows, otherId)) };
}

/**
 * Your food personality wheel (lib/personality.ts has the math and the
 * reasoning); `flavor` is null for the empty state. Every post, joined to its
 * menu dish's description so the exact dish key can be built, and to
 * `restaurant_kind` for Quick Bite and Foodie. A second round trip looks up the
 * dish tags; a dish missing its exact key falls back to the name-only key.
 *
 * Callers pass the session user's own id, or go through
 * `getPersonalityMatchForProfile`, which adds a friend's only after the same
 * friends-only gate as the cuisine Taste match. Never call it for anyone else.
 */
const CORPUS_TTL_MS = 60 * 60 * 1000;
let corpusCache: { at: number; value: Promise<CorpusBaselines> } | null = null;

/**
 * The food personality's measured baselines (lib/personality.ts
 * `CorpusBaselines`): each cuisine's share of all posts, and the share of all
 * users' visits (distinct user + place + day) that were foodie or upscale,
 * floored at the share of places on best-of lists. Aggregates only; cached an
 * hour since one new post barely moves either.
 */
function getCorpusBaselines(): Promise<CorpusBaselines> {
  if (corpusCache && Date.now() - corpusCache.at < CORPUS_TTL_MS) return corpusCache.value;
  const value = (async () => {
    const [cuisines, foodie] = (await Promise.all([
      sql`
        SELECT count(*)::int AS n FROM posts p JOIN restaurants r ON r.id = p.restaurant_id
        WHERE r.cuisine IS NOT NULL AND r.cuisine <> '' GROUP BY r.cuisine
      `,
      sql`
        SELECT count(*)::int AS visits,
               count(*) FILTER (WHERE v.foodie)::int AS foodie
        FROM (
          SELECT DISTINCT p.user_id, p.restaurant_id,
                 to_char(p.created_at AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD') AS day,
                 coalesce(rk.foodie, false) OR rk.kind = 'u' AS foodie
          FROM posts p
          LEFT JOIN restaurant_kind rk ON rk.restaurant_id = p.restaurant_id::text
          WHERE p.restaurant_id IS NOT NULL
        ) v
      `,
    ])) as [{ n: number }[], { visits: number; foodie: number }[]];
    const total = cuisines.reduce((sum, c) => sum + c.n, 0);
    const { visits, foodie: hits } = foodie[0] ?? { visits: 0, foodie: 0 };
    return {
      cuisineShares: total ? cuisines.map((c) => c.n / total) : undefined,
      foodieBase: visits ? Math.max(BASELINE.Foodie, hits / visits) : undefined,
    };
  })();
  value.catch(() => {
    corpusCache = null;
  });
  corpusCache = { at: Date.now(), value };
  return value;
}

export async function getFlavorProfile(userId: string): Promise<{ flavor: PersonalityProfile | null }> {
  const rows = (await sql`
    SELECT p.dish_name, p.restaurant_id, coalesce(r.name, p.restaurant) AS place,
           r.cuisine, d.description, rk.kind, coalesce(rk.foodie, false) AS foodie,
           to_char(p.created_at AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD') AS day
    FROM posts p
    LEFT JOIN restaurants r ON r.id = p.restaurant_id
    LEFT JOIN restaurant_kind rk ON rk.restaurant_id = p.restaurant_id::text
    LEFT JOIN LATERAL (
      SELECT description FROM dishes d
      WHERE d.restaurant_id = p.restaurant_id AND lower(trim(d.name)) = lower(trim(p.dish_name))
      LIMIT 1
    ) d ON true
    WHERE p.user_id = ${userId}
  `) as {
    dish_name: string | null;
    restaurant_id: string | null;
    place: string | null;
    cuisine: string | null;
    description: string | null;
    kind: string | null;
    foodie: boolean;
    day: string;
  }[];
  const keys = new Set<string>();
  for (const r of rows) {
    if (!r.dish_name?.trim()) continue;
    keys.add(dishKey(r.dish_name, r.description));
    keys.add(dishNameKey(r.dish_name));
  }
  const tags = new Map<string, string>();
  if (keys.size) {
    const found = (await sql`SELECT key, tag FROM dish_flavor WHERE key = ANY(${[...keys]}::text[])`) as {
      key: string;
      tag: string;
    }[];
    for (const f of found) tags.set(f.key, f.tag);
  }
  const posts: PersonalityPost[] = rows.map((r) => {
    const name = r.dish_name?.trim() ? r.dish_name : null;
    return {
      tag: name ? (tags.get(dishKey(name, r.description)) ?? tags.get(dishNameKey(name)) ?? null) : null,
      hasDish: !!name,
      placeKey: r.restaurant_id ? String(r.restaurant_id) : foldText(r.place ?? ""),
      day: r.day,
      cuisine: r.cuisine,
      kind: r.kind === "q" || r.kind === "t" || r.kind === "u" ? r.kind : null,
      foodie: r.foodie,
    };
  });
  return { flavor: computePersonality(personalityStats(posts), await getCorpusBaselines()) };
}

/**
 * Both wheels for the Taste match card on a friend's profile: yours and
 * theirs, laid over each other (lib/personality.ts `comparePersonality`).
 * Same gate as `getTasteMatchForProfile`: `null` for yourself or anyone who
 * isn't a friend; a side is null when that person has too few posts.
 */
export async function getPersonalityMatchForProfile(
  viewerId: string,
  otherId: string
): Promise<{ you: PersonalityProfile | null; them: PersonalityProfile | null } | null> {
  if (viewerId === otherId) return null;
  if ((await getFriendStatus(viewerId, otherId)) !== "friends") return null;
  const [you, them] = await Promise.all([getFlavorProfile(viewerId), getFlavorProfile(otherId)]);
  return { you: you.flavor, them: them.flavor };
}

/**
 * The Trending score as a SQL expression over the feed query's aliases:
 * `v(net) * fresh(age)`, which is `trendingScore` in lib/feedSort.ts line for
 * line — the reasoning for every number lives there, and `npm run feed:check`
 * asserts the JS side. Change the two together.
 *
 * `$1` is the clock the scroll is ranked against (lib/feedCursor.ts) — a fixed
 * timestamp rather than now(), so a row scores the same on every page of one
 * scroll and a cursor of (score, id) names an exact position. Age is floored at
 * zero (`GREATEST`) so a row stamped a hair after `$1` scores exactly as brand
 * new rather than a hair below it. The floor is also what keeps the base of the
 * fractional power at 1 or more if `TRENDING_EDGE` is ever retuned to an odd
 * number, where a negative age would otherwise put a negative base under it.
 *
 * Net is `upvotes - downvotes`, cast to float8 so `POWER` and the reciprocal
 * stay in floating point instead of drifting into `numeric`.
 * `TRENDING_COMMENT_WEIGHT` is 0 today, and the ternary omits the term rather
 * than writing `0 * cm.count`, so the ranking is the expression it looks like
 * rather than one with a dead multiply in it. **The `cm` join in the query
 * itself stays either way**, and it is free while the weight is 0: checked on
 * 2026-08-24, `EXPLAIN` drops the `cm` node from the plan entirely when nothing
 * references it (`uv` and `dv` both survive as Hash Left Joins, `cm` does not
 * appear). Keeping it in the text means turning the knob back on is a one-line
 * change in `feedSort` and nothing here.
 *
 * The vote term is `net + 1` at zero or above and `1 / (1 - net)^2` below it.
 * It is positive for every net, which is what lets a multiplicative decay sit
 * on top of it: a downvoted plate sinks below a brand-new zero-vote one, and
 * ageing only shrinks it further, never promotes it. That sink is also the
 * whole of what happens to a downvoted plate — there is **no Yik Yak-style `-5`
 * removal** here, and there should not be (see the note in `lib/feedSort`).
 *
 * The four constants are module constants, interpolated as numbers, never
 * values off a request — the same reason `NEARBY_RADIUS_MI` and
 * `FEED_WINDOW_DAYS` are spliced into the text below instead of bound.
 *
 * **The decay exponent is divided in JavaScript, not in the SQL.** The
 * interpolated text is the single number `-GRAVITY / EDGE` (-0.375 today).
 * Writing it as `-${GRAVITY} / ${EDGE}` would be integer division in Postgres
 * whenever both constants are integers: `-3 / 6` is 0, `POWER(x, 0)` is 1, and
 * the freshness decay switches off in SQL while the JS twin still decays — with
 * `feed:check` (JS only) still printing "feed order ok". `feed:check` now
 * asserts the exponent that lands in this text, and
 * `probe/trending-2026-10-27/verify-impl.mjs` runs the real text against the
 * database; rerun both after retuning a constant.
 */
const TRENDING_NET = `(COALESCE(uv.count, 0) + p.upvote_boost - COALESCE(dv.count, 0)${
  TRENDING_COMMENT_WEIGHT > 0 ? ` + ${TRENDING_COMMENT_WEIGHT} * COALESCE(cm.count, 0)` : ""
})::float8`;
const TRENDING_SCORE = `((CASE WHEN ${TRENDING_NET} >= 0
         THEN ${TRENDING_NET} + 1
         ELSE 1.0 / POWER(1 - ${TRENDING_NET}, 2) END)
    * POWER(1 + POWER((GREATEST(EXTRACT(EPOCH FROM ($1::timestamptz - p.created_at)), 0) / 3600.0)::float8 / ${TRENDING_WINDOW_HOURS}, ${TRENDING_EDGE}), ${-TRENDING_GRAVITY / TRENDING_EDGE}))::float8`;

/**
 * True for a post `p` about a restaurant in the city bound at `$idx`. A post
 * whose restaurant no longer resolves counts as San Diego, where every post
 * from before the second city was made, so none of them drops out of every feed.
 */
const inMarketSql = (idx: number) =>
  `COALESCE((SELECT mr.market FROM restaurants mr WHERE mr.id = p.restaurant_id), '${DEFAULT_MARKET}') = $${idx}`;

export const FEED_PAGE_SIZE = 30;

/** One page of a feed and where the next one starts (null: this was the last). */
export type FeedPage = { posts: Post[]; nextCursor: FeedCursor | null };

type FeedRow = Record<string, unknown> & {
  id: string;
  created_at_text: string;
  rank_score?: number | string | null;
};

/*
 * Feeds page by keyset, not OFFSET (probe/PERF-PLAN.md S5). Each query asks
 * for one row more than the page so it knows whether there is a next page
 * without a count, and the cursor it hands back is the last row it showed.
 * `created_at` travels as text: a JS Date keeps milliseconds, Postgres keeps
 * microseconds, and a cursor rounded to the millisecond would skip or repeat
 * posts written in the same millisecond.
 */
async function feedPage(
  rows: FeedRow[],
  limit: number,
  at: string,
  trending: boolean,
  viewerId: string | null,
  includeHearts: boolean,
): Promise<FeedPage> {
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const posts = await hydratePosts(page, viewerId, includeHearts);
  const last = more ? page[page.length - 1] : null;
  const nextCursor: FeedCursor | null = last
    ? {
        at,
        createdAt: last.created_at_text,
        id: last.id,
        score: trending ? Number(last.rank_score) : null,
        hav: last.is_hav === true,
      }
    : null;
  return { posts, nextCursor };
}

/**
 * Discover feed: one page of posts in the order `sort` names — "trending" (the
 * default) or "new" — optionally narrowed to the viewer's Nearby radius. It is
 * server-side because Trending has to join the vote tables.
 *
 * **Trending** orders by `TRENDING_SCORE` (above): net votes inside a soft
 * 24-hour window, newest first on ties, falling away polynomially after it so
 * the feed never empties at this app's volume while only a genuinely popular
 * plate survives past a day or two. **New** is `created_at DESC, id DESC` and
 * ignores votes. Both break ties on `id DESC`.
 *
 * Paging is keyset, not OFFSET. Each query asks for `limit + 1` rows so it knows
 * whether another page exists, and the cursor it returns is (score, id) for
 * Trending or (created_at, id) for New, plus `at` — the clock fixed on the first
 * page. `at` is what Trending is scored against and what the feed window is
 * measured from, so a post ageing past either edge between two pages of one
 * scroll does not shift everything below it up a slot. The page size is
 * `FEED_PAGE_SIZE` (30).
 *
 * Nearby is a filter, not a sort: when `here` is given, the 5 mile haversine
 * condition narrows whichever ordering was chosen and changes nothing about it.
 *
 * This function — and only this function — is allowed to touch post_upvotes
 * and post_downvotes for ranking/counting purposes. It must never
 * be extended to join post_hearts; that is the one invariant this whole
 * feature exists to hold. If you're adding a signal to this query, it does
 * not belong here unless it is public.
 *
 * Photo privacy is enforced here, not trusted to the client: a post whose
 * photos_public is false has its media stripped from the payload entirely
 * (in the SQL itself), so a private photo's URL never reaches a Discover
 * response in the first place.
 *
 * Only the last `FEED_WINDOW_DAYS` of posts are eligible — see lib/feedWindow.
 * The cutoff is a filter on this read, never a delete: the post stays in the
 * table and keeps counting toward the restaurant's rating forever.
 */
export async function getDiscoverFeed(
  viewerId: string | null,
  limit = FEED_PAGE_SIZE,
  sort: FeedSort = FEED_SORT_DEFAULT,
  cursor: FeedCursor | null = null,
  /**
   * The viewer's position, for the Nearby *filter* — never read to pick an
   * ordering, only to narrow whichever one `sort` already named. Null (a GET,
   * or a POST before `useNearby` has resolved a fix) means no radius applies
   * and this runs the ordinary unfiltered query for that sort — unlike the
   * old Nearby sort, there is no "nothing to show yet" page to return here,
   * because New and Trending both have a real answer with no `here` at all.
   */
  here: Coords | null = null,
  /** The one city whose posts are read (lib/market.ts). */
  market: Market = DEFAULT_MARKET,
): Promise<FeedPage> {
  const blockedIds = viewerId ? await getBlockedEitherWayIds(viewerId) : [];
  const at = cursor?.at ?? new Date().toISOString();
  const trending = sort === "trending";
  const params: unknown[] = [at, blockedIds, limit + 1];
  let after = "";
  if (cursor) {
    params.push(trending ? (cursor.score ?? 0) : cursor.createdAt, cursor.id, cursor.hav === true);
    // Havasu posts are ordered after every other post, so the keyset key is
    // (is_hav, score|created_at, id): false rows come first, and a cursor
    // inside the non-Havasu run must still be allowed to move into the
    // Havasu run.
    after = trending
      ? "WHERE (s.is_hav::int > $6::boolean::int) OR (s.is_hav = $6::boolean AND (s.rank_score, s.id) < ($4::float8, $5))"
      : "WHERE (s.is_hav::int > $6::boolean::int) OR (s.is_hav = $6::boolean AND (s.created_at, s.id) < ($4::timestamptz, $5))";
  }
  // Bound after the cursor params rather than at a fixed slot, so the
  // placeholder number is right whether or not a cursor pushed $4/$5 first —
  // this filter exists only when `here` does, and by then `params` already
  // holds everything ahead of it.
  let nearbyFilter = "";
  if (here) {
    const latIdx = params.length + 1;
    const lngIdx = params.length + 2;
    params.push(here.lat, here.lng);
    // Same haversine `milesBetween` computes in lib/geo.ts, inlined as SQL so
    // the filter runs in the database rather than pulling every post's
    // restaurant coordinates out to score in JS. LEAST(1, ...) guards ASIN
    // the same way `Math.min(1, Math.sqrt(h))` does there — floating-point
    // rounding can push the value fractionally over 1 for two points that are
    // (nearly) antipodal, and ASIN of anything past 1 is NaN.
    nearbyFilter = `
         AND p.restaurant_lat IS NOT NULL AND p.restaurant_lng IS NOT NULL
         AND (2 * 3958.8 * ASIN(LEAST(1, SQRT(
               POWER(SIN(RADIANS(p.restaurant_lat - $${latIdx}::float8) / 2), 2)
               + COS(RADIANS($${latIdx}::float8)) * COS(RADIANS(p.restaurant_lat))
                 * POWER(SIN(RADIANS(p.restaurant_lng - $${lngIdx}::float8) / 2), 2)
             )))) <= ${NEARBY_RADIUS_MI}`;
  }
  params.push(market);
  const marketFilter = `AND ${inMarketSql(params.length)}`;
  // The window is measured from `at` too, so a post ageing out of it between
  // two pages of one scroll does not shift everything below it up a slot.
  const rows = await sql.query(
    `SELECT * FROM (
       SELECT p.id, p.user_id, p.text, p.restaurant, p.created_at,
              p.created_at::text AS created_at_text,
              p.restaurant_id, p.restaurant_lat, p.restaurant_lng,
              p.dish_name, p.price, p.rating, p.rating_kind, p.location_label,
              CASE WHEN p.photos_public THEN p.media ELSE '[]'::jsonb END AS media,
              p.vibe, p.photos_public,
              u.name AS author_name, u.avatar_url AS author_avatar_url,
              u.points AS author_points,
              ${TRENDING_SCORE} AS rank_score,
              ${HAVASU_POST_SQL} AS is_hav
       FROM posts p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN (
         SELECT post_id, count(*) AS count FROM post_upvotes GROUP BY post_id
       ) uv ON uv.post_id = p.id
       LEFT JOIN (
         SELECT post_id, count(*) AS count FROM post_downvotes GROUP BY post_id
       ) dv ON dv.post_id = p.id
       LEFT JOIN (
         SELECT post_id, count(*) AS count FROM comments GROUP BY post_id
       ) cm ON cm.post_id = p.id
       WHERE p.user_id != ALL($2)
         AND p.meal_id IS NULL
         AND p.created_at > $1::timestamptz - make_interval(days => ${FEED_WINDOW_DAYS})
         ${marketFilter}
         ${nearbyFilter}
     ) s
     ${after}
     ORDER BY s.is_hav ASC, ${trending ? "s.rank_score DESC, s.id DESC" : "s.created_at DESC, s.id DESC"}
     LIMIT $3`,
    params,
  );
  /* No heart join: the media CASE above already empties the media of any post
     whose photos are private, so there is nothing left to strip. */
  return feedPage(rows as FeedRow[], limit, at, trending, viewerId, /* includeHearts */ false);
}

export async function getFriendsFeed(
  viewerId: string,
  limit = FEED_PAGE_SIZE,
  cursor: FeedCursor | null = null,
  /** The one city whose posts are read (lib/market.ts). */
  market: Market = DEFAULT_MARKET,
): Promise<FeedPage> {
  const blockedIds = await getBlockedEitherWayIds(viewerId);
  const at = cursor?.at ?? new Date().toISOString();
  const params: unknown[] = [viewerId, blockedIds, limit + 1, at];
  let after = "";
  if (cursor) {
    params.push(cursor.createdAt, cursor.id, cursor.hav === true);
    // Havasu posts last (lib/havasu.ts): keyset on (is_hav, created_at, id).
    after = `AND ((${HAVASU_POST_SQL})::int > $7::boolean::int
      OR ((${HAVASU_POST_SQL}) = $7::boolean AND (p.created_at, p.id) < ($5::timestamptz, $6)))`;
  }
  params.push(market);
  const marketFilter = `AND ${inMarketSql(params.length)}`;
  const rows = await sql.query(
    `SELECT s.*, s.created_at::text AS created_at_text FROM (
       ${POST_SELECT.replace("u.points AS author_points", `u.points AS author_points, ${HAVASU_POST_SQL} AS is_hav`)}
       WHERE p.user_id IN (
         SELECT CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
         FROM friendships f
         WHERE f.user_a = $1 OR f.user_b = $1
       )
       AND p.user_id != ALL($2)
       AND p.meal_id IS NULL
       AND p.created_at > $4::timestamptz - make_interval(days => ${FEED_WINDOW_DAYS})
       ${marketFilter}
       ${after}
     ) s
     ORDER BY s.is_hav ASC, s.created_at DESC, s.id DESC
     LIMIT $3`,
    params,
  );
  return feedPage(rows as FeedRow[], limit, at, false, viewerId, true);
}

/** Longest search a person can run, and the most words of it that count. */
export const FEED_SEARCH_MAX_CHARS = 100;
const FEED_SEARCH_MAX_WORDS = 6;
/** Candidates the database hands back for ranking — newest first, so a hit cap
    drops the oldest weak matches rather than a random slice. */
const FEED_SEARCH_CANDIDATES = 200;

export type FeedSearchScope = "discover" | "friends" | "saved";

/**
 * Search over the WHOLE feed, not the 60-day window `getDiscoverFeed` and
 * `getFriendsFeed` read — posts never expire, and search is the one place an
 * old post should still be reachable. Returns candidates (newest first, capped
 * at FEED_SEARCH_CANDIDATES) that every word of `q` matches somewhere; the
 * caller ranks them (lib/feedSearchRank.ts).
 *
 * Audience and privacy rules are copied from the feed each scope stands for:
 * - discover: getDiscoverFeed's — everyone, minus blocked-either-way authors,
 *   `meal_id IS NULL`, media stripped in SQL when `photos_public` is false,
 *   and NEVER post_hearts (includeHearts false).
 * - friends: getFriendsFeed's — mutual friends only, minus blocked authors.
 * - saved: the viewer's own post_saves (getSavedFor's read), minus blocked
 *   authors. Photo gating for authors who are no longer friends is
 *   hydratePosts's, the same as every other caller of POST_SELECT.
 *
 * Every word is bound as a parameter, with `\`, `%` and `_` escaped so the
 * person's text is always a literal substring. A comment by a blocked user
 * does not make a post match.
 */
export async function searchFeedPosts(
  viewerId: string | null,
  q: string,
  scope: FeedSearchScope,
  limit = FEED_SEARCH_CANDIDATES,
  /**
   * The viewer's position, for the Nearby filter - same meaning and same
   * radius predicate as `getDiscoverFeed`'s `here`. Discover scope only (the
   * plain feed offers Nearby nowhere else); ignored for friends and saved.
   */
  here: Coords | null = null,
  /** The city the two feed scopes read. Saved is the viewer's own list and spans every city. */
  market: Market = DEFAULT_MARKET,
): Promise<Post[]> {
  const words = q
    .slice(0, FEED_SEARCH_MAX_CHARS)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, FEED_SEARCH_MAX_WORDS);
  if (words.length === 0) return [];
  if (scope !== "discover" && !viewerId) return [];

  const blockedIds = viewerId ? await getBlockedEitherWayIds(viewerId) : [];
  const params: unknown[] = [blockedIds, Math.min(limit, FEED_SEARCH_CANDIDATES)];
  let audience = "";
  if (scope !== "discover") {
    params.push(viewerId);
    audience =
      scope === "friends"
        ? `AND p.user_id IN (
             SELECT CASE WHEN f.user_a = $3 THEN f.user_b ELSE f.user_a END
             FROM friendships f WHERE f.user_a = $3 OR f.user_b = $3)`
        : `AND p.id IN (SELECT post_id FROM post_saves WHERE user_id = $3)`;
  }
  /* Per term (a word, or a nickname / food phrase like "north park" or "fried
     chicken"): an OR of
     - substrings of the literal words (word, singular/plural, food synonyms) on
       the SHORT fields: dish, restaurant names, author, label, cuisine
       (primary, tags, secondary), neighborhood;
     - the same words as WHOLE words on the LONG text (caption, comments), so
       "deli" is not "delicious"; a synonym marked "=" is a whole word on the
       short fields too;
     - cuisine-only synonyms on the cuisine fields;
     - the nickname's neighborhoods;
     - a trigram typo match (strict_word_similarity) on the short name fields.
     lib/searchAliases.ts builds the terms; feedSearchRank.ts scores the same
     matches the same way. */
  const likeAny = (list: string[]) => {
    params.push(list.map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    return `ANY($${params.length}::text[])`;
  };
  const wordAny = (list: string[]) => {
    params.push(list.map(wholeWordSqlPattern));
    return `ANY($${params.length}::text[])`;
  };
  const SECONDARY = "array_to_string(r.cuisine_secondary, ' ')";
  const wordTests = buildSearchTerms(words).map((t) => {
    const parts: string[] = [];
    const literal = [...t.exact, ...t.stems, ...t.synonyms];
    if (literal.length > 0) {
      const n = likeAny(literal);
      const w = wordAny(literal);
      parts.push(`p.dish_name ILIKE ${n} OR p.restaurant ILIKE ${n}
         OR u.name ILIKE ${n} OR p.location_label ILIKE ${n}
         OR r.name ILIKE ${n} OR r.cuisine ILIKE ${n}
         OR r.cuisine_tags ILIKE ${n} OR ${SECONDARY} ILIKE ${n}
         OR r.neighborhood ILIKE ${n}
         OR p.text ~* ${w}
         OR EXISTS (SELECT 1 FROM comments c
                    WHERE c.post_id = p.id AND c.user_id != ALL($1) AND c.text ~* ${w})`);
    }
    if (t.wholeSynonyms.length > 0) {
      const w = wordAny(t.wholeSynonyms);
      parts.push(`p.dish_name ~* ${w} OR p.restaurant ~* ${w} OR u.name ~* ${w}
         OR p.location_label ~* ${w} OR r.name ~* ${w} OR r.cuisine ~* ${w}
         OR r.cuisine_tags ~* ${w} OR ${SECONDARY} ~* ${w} OR r.neighborhood ~* ${w}
         OR p.text ~* ${w}
         OR EXISTS (SELECT 1 FROM comments c
                    WHERE c.post_id = p.id AND c.user_id != ALL($1) AND c.text ~* ${w})`);
    }
    if (t.cuisineSynonyms.length > 0) {
      const n = likeAny(t.cuisineSynonyms);
      parts.push(`r.cuisine ILIKE ${n} OR r.cuisine_tags ILIKE ${n} OR ${SECONDARY} ILIKE ${n}`);
    }
    if (t.aliases.length > 0) {
      const n = likeAny(t.aliases);
      parts.push(`r.neighborhood ILIKE ${n} OR p.location_label ILIKE ${n}`);
    }
    if (t.fuzzy) {
      params.push(t.fuzzy);
      const w = `$${params.length}::text`;
      parts.push(
        ["p.dish_name", "p.restaurant", "r.name", "r.neighborhood", "r.cuisine", "r.cuisine_tags", SECONDARY]
          .map((col) => `strict_word_similarity(${w}, ${col}) >= ${FUZZY_MIN_SIMILARITY}`)
          .join(" OR "),
      );
    }
    const wordTest = `(${parts.join(" OR ")})`;
    if (!t.labels) return wordTest;
    /* A label term: a labeled hit matches outright; a row labeled for that
       kind without a hit never matches on words (so "drinks" cannot return a
       sandwich from "... Coffee"); an unlabeled row still word-matches. */
    const { categories, traits, occasions } = t.labels;
    const hits: string[] = [];
    if (categories.length > 0) {
      params.push(categories);
      hits.push(`p.category = ANY($${params.length}::text[])`);
    }
    if (traits.length > 0) {
      params.push(traits);
      hits.push(`p.traits && $${params.length}::text[]`);
    }
    if (occasions.length > 0) {
      params.push(occasions);
      hits.push(`r.occasions && $${params.length}::text[]`);
    }
    /* A label hit or a word hit. The ranker (feedSearchRank.ts) sorts them into
       its three pools: the plate is the thing, the caption says the word, or
       anything looser. */
    return `(${hits.join(" OR ")} OR ${wordTest})`;
  });
  let nearbyFilter = "";
  if (here && scope === "discover") {
    params.push(here.lat, here.lng);
    const latIdx = params.length - 1;
    const lngIdx = params.length;
    // Verbatim getDiscoverFeed's predicate: no coordinates, no match.
    nearbyFilter = `
       AND p.restaurant_lat IS NOT NULL AND p.restaurant_lng IS NOT NULL
       AND (2 * 3958.8 * ASIN(LEAST(1, SQRT(
             POWER(SIN(RADIANS(p.restaurant_lat - $${latIdx}::float8) / 2), 2)
             + COS(RADIANS($${latIdx}::float8)) * COS(RADIANS(p.restaurant_lat))
               * POWER(SIN(RADIANS(p.restaurant_lng - $${lngIdx}::float8) / 2), 2)
           )))) <= ${NEARBY_RADIUS_MI}`;
  }
  let marketFilter = "";
  if (scope !== "saved") {
    params.push(market);
    marketFilter = `
       AND ${inMarketSql(params.length)}`;
  }
  const media =
    scope === "discover" ? "CASE WHEN p.photos_public THEN p.media ELSE '[]'::jsonb END" : "p.media";
  const rows = await sql.query(
    `SELECT p.id, p.user_id, p.text, p.restaurant, p.created_at,
            p.restaurant_id, p.restaurant_lat, p.restaurant_lng,
            p.dish_name, p.category, p.traits, p.price, p.rating, p.rating_kind, p.location_label,
            ${media} AS media,
            p.vibe, p.photos_public, p.meal_id,
            u.name AS author_name, u.avatar_url AS author_avatar_url,
            u.points AS author_points
     FROM posts p
     JOIN users u ON u.id = p.user_id
     LEFT JOIN restaurants r ON r.id = p.restaurant_id
     WHERE p.user_id != ALL($1)
       AND p.meal_id IS NULL
       ${audience}${nearbyFilter}${marketFilter}
       AND ${wordTests.join("\n       AND ")}
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $2`,
    params,
  );
  /* Discover never reads hearts — see getDiscoverFeed; the other two scopes are
     the viewer's own audiences, where heartedByMe is legitimate state. */
  return hydratePosts(rows, viewerId, scope !== "discover");
}

/**
 * Recomputes a restaurant's main photo: the public post photo with the most
 * upvotes there, ties going to the earlier post (then the earlier photo in
 * it), so the first poster keeps the cover until someone beats them. This is
 * what the restaurant page's "most-upvoted photo becomes the main photo" note
 * promises, and it wins even over a seeded photo.
 *
 * Eligibility is what createPost always used: `photos_public` (the author's
 * share-photos setting frozen on the post) and an image in our own blob store
 * (`storedPhotoSqlPattern`, the SQL twin of `isStoredPhotoUrl` - media is
 * client-supplied and a cover is the field you would point at someone else's
 * server). With no eligible photo the existing `photo` is left alone, so
 * seeded covers survive. One statement, so concurrent callers cannot
 * interleave a read and a write; it only writes when the winner differs from
 * the current photo, so photo_w/h are not reset needlessly.
 *
 * Call after anything that can change the answer: a post created, a vote cast
 * or taken back, a post deleted, an account deleted. Returns true when the
 * photo changed, so the caller knows to `invalidateRestaurantPage`. Pass
 * `droppedUrls` (photos just deleted from the blob store) and a cover still
 * pointing at one with no replacement is cleared rather than left dangling.
 */
export async function refreshRestaurantCover(
  restaurantId: string,
  droppedUrls: string[] = [],
): Promise<boolean> {
  const pattern = storedPhotoSqlPattern();
  let changed = false;
  if (pattern) {
    const rows = await sql`
      UPDATE restaurants r
         SET photo = c.url, photo_alt = c.alt, photo_w = NULL, photo_h = NULL
        FROM (
          SELECT m.elem->>'url' AS url, m.elem->>'alt' AS alt
            FROM posts p
           CROSS JOIN LATERAL jsonb_array_elements(p.media) WITH ORDINALITY AS m(elem, ord)
           WHERE p.restaurant_id = ${restaurantId}
             AND p.photos_public
             AND m.elem->>'type' = 'image'
             AND m.elem->>'url' ~ ${pattern}
           ORDER BY ((SELECT count(*) FROM post_upvotes u WHERE u.post_id = p.id) + p.upvote_boost) DESC,
                    p.created_at ASC, p.id ASC, m.ord ASC
           LIMIT 1
        ) c
       WHERE r.id = ${restaurantId}
         AND r.photo IS DISTINCT FROM c.url
      RETURNING r.id
    `;
    changed = rows.length > 0;
  }
  if (droppedUrls.length > 0) {
    const cleared = await sql`
      UPDATE restaurants
         SET photo = NULL, photo_alt = NULL, photo_w = NULL, photo_h = NULL
       WHERE id = ${restaurantId} AND photo = ANY(${droppedUrls})
      RETURNING id
    `;
    if (cleared.length > 0) changed = true;
  }
  return changed;
}

/** Every restaurant a user has posted at, for invalidating their cached pages. */
export async function restaurantIdsPostedBy(userId: string): Promise<string[]> {
  const rows = await sql`
    SELECT DISTINCT restaurant_id FROM posts
    WHERE user_id = ${userId} AND restaurant_id IS NOT NULL
  `;
  return rows.map((r) => String(r.restaurant_id));
}

/**
 * The viewer's own posts, newest first, with the menu's description and section
 * of the dish they named (matched on the folded name; null when the menu has no
 * such line). The seeds for Your taste's dish-level picks; nothing about votes,
 * hearts or saves. SELECT only.
 */
export async function postsForDishTaste(userId: string): Promise<ViewerPost[]> {
  const rows = await sql`
    SELECT p.restaurant_id, p.restaurant, p.dish_name, p.created_at, p.price, p.rating,
           p.text AS caption, p.vibe,
           d.description AS dish_description, d.section AS dish_section
    FROM posts p
    LEFT JOIN LATERAL (
      SELECT description, section FROM dishes d
      WHERE d.restaurant_id = p.restaurant_id AND lower(trim(d.name)) = lower(trim(p.dish_name))
      LIMIT 1
    ) d ON true
    WHERE p.user_id = ${userId} AND p.restaurant_id IS NOT NULL
    ORDER BY p.created_at DESC
  `;
  return rows.map((r) => ({
    restaurantId: String(r.restaurant_id),
    dishName: r.dish_name ? String(r.dish_name) : null,
    restaurantName: r.restaurant ? String(r.restaurant) : null,
    at: new Date(r.created_at).getTime(),
    price: r.price == null ? null : String(r.price),
    dishDescription: r.dish_description ? String(r.dish_description) : null,
    dishSection: r.dish_section ? String(r.dish_section) : null,
    rating: r.rating == null ? null : Number(r.rating),
    caption: typeof r.caption === "string" ? r.caption : null,
    vibe: typeof r.vibe === "string" ? r.vibe : null,
  }));
}

/**
 * Every rated post on the public feed's terms (meal courses are not posts of their own there), one row per post,
 * for the crowd bonus (lib/crowdBonus.ts). Nothing here is filtered by viewer; the bonus leaves out the viewer's
 * own posts and blocked pairs afterwards. SELECT only.
 */
export async function crowdPostsRows(): Promise<{ userId: string; restaurantId: string; at: number; rating: number }[]> {
  const rows = await sql`
    SELECT user_id, restaurant_id, created_at, rating
    FROM posts
    WHERE meal_id IS NULL AND restaurant_id IS NOT NULL AND rating IS NOT NULL
  `;
  return rows.map((r) => ({
    userId: String(r.user_id),
    restaurantId: String(r.restaurant_id),
    at: new Date(r.created_at).getTime(),
    rating: Number(r.rating),
  }));
}

/**
 * The menu lines of the given listed restaurants, in the shape the dish index
 * reads (descriptions cut to 160 characters: the index wants the first clause,
 * not the paragraph). The caller pages by restaurant so no one response nears
 * the driver's size cap. SELECT only.
 */
export async function dishRowsFor(restaurantIds: readonly string[]): Promise<DishRow[]> {
  const rows = await sql`
    SELECT restaurant_id, name, left(description, 160) AS description, price, section
    FROM dishes
    WHERE restaurant_id = ANY(${restaurantIds as string[]})
  `;
  return rows.map((r) => ({
    rid: String(r.restaurant_id),
    name: String(r.name),
    description: r.description == null ? null : String(r.description),
    price: r.price == null ? null : String(r.price),
    section: r.section == null ? null : String(r.section),
  }));
}

/** The menu profile of every place with a usable one: styles, dish types and median price. SELECT only. */
export async function profileRowsForDishTaste(): Promise<ProfileRow[]> {
  const rows = await sql`
    SELECT restaurant_id, styles, dish_types, main_cuisine,
           profile->'menu_stats'->>'median' AS median,
           profile->'signature_dishes' AS sig,
           profile->>'service' AS service,
           profile->>'summary' AS summary,
           profile->>'spice' AS spice
    FROM restaurant_profiles
    WHERE status = 'ok'
  `;
  return rows.map((r) => {
    const median = r.median == null ? NaN : Number(r.median);
    return {
      rid: String(r.restaurant_id),
      styles: Array.isArray(r.styles) ? r.styles.map(String) : [],
      dishTypes: Array.isArray(r.dish_types) ? r.dish_types.map(String) : [],
      signatures: Array.isArray(r.sig) ? r.sig.filter((x: unknown) => typeof x === "string") : [],
      service: typeof r.service === "string" ? r.service : null,
      mainCuisine: typeof r.main_cuisine === "string" ? r.main_cuisine : null,
      summary: typeof r.summary === "string" ? r.summary : null,
      spice: typeof r.spice === "string" ? r.spice : null,
      median: Number.isFinite(median) ? median : null,
    };
  });
}

export async function createPost(data: {
  /** The restaurant's cuisine, only to help label the plate on publish. */
  restaurantCuisine?: string | null;
  id: string;
  userId: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorPoints: number;
  text: string;
  restaurant?: string;
  restaurantId?: string;
  restaurantLat?: number;
  restaurantLng?: number;
  dishName?: string;
  price?: string;
  /** Native units — a 1-5 star count with ratingKind "restaurant", or a
      0-100 percent with ratingKind "dish". Never a pre-converted /10 value;
      the API route is what enforces that pairing before this is called. */
  rating?: number;
  ratingKind?: "restaurant" | "dish";
  locationLabel?: string;
  vibe?: string;
  media?: PostMedia[];
  /**
   * The author's share-photos setting AT THIS MOMENT — the caller reads
   * users.share_photos_publicly and passes it in, rather than this function
   * reading it live, so the value gets frozen onto the row exactly once and
   * never drifts if the setting changes later.
   */
  photosPublic: boolean;
  /** The aspect this review called the best thing about the place. */
  bestAspect?: string;
  /** The aspect that let them down, if they named one. */
  worstAspect?: string;
  /**
   * The rest of a meal, in the order it was entered. Each becomes its own
   * `posts` row pointing back at this one through `meal_id` — a real plate
   * with a real rating, so the dish sheet and the plate score count it —
   * while the words, the votes and the points stay on this hero row. The
   * route caps how many arrive; nothing here re-checks it.
   */
  courses?: Array<{
    dishName?: string;
    price?: string;
    rating: number;
    media: PostMedia[];
  }>;
}): Promise<Post> {
  const media = data.media ?? [];
  const rows = await sql`
    INSERT INTO posts (
      id, user_id, text, restaurant, restaurant_id, restaurant_lat, restaurant_lng,
      dish_name, category, price, rating, rating_kind, location_label, media, vibe,
      photos_public
    )
    VALUES (
      ${data.id}, ${data.userId}, ${data.text}, ${data.restaurant ?? null},
      ${data.restaurantId ?? null}, ${data.restaurantLat ?? null}, ${data.restaurantLng ?? null},
      ${data.dishName ?? null}, ${guessPlateCategory(data.dishName, data.restaurantCuisine)}, ${data.price ?? null}, ${data.rating ?? null}, ${data.ratingKind ?? null},
      ${data.locationLabel ?? null}, ${JSON.stringify(media)}::jsonb,
      ${data.vibe ?? null}, ${data.photosPublic}
    )
    RETURNING created_at
  `;

  /* The other courses, written straight after the hero so the FK holds.
     Same restaurant, same author, same photos_public snapshot — a course is
     the same visit as its hero, so every column that describes the visit is
     copied rather than re-decided. No text: the words belong to the meal and
     live once, on the hero. No self-upvote either — votes are cast on the
     card, and the card is the hero. `course_index` starts at 1; 0 is the
     hero's own default. */
  const courses = (data.courses ?? []).map((c, i) => ({
    ...c,
    id: `${data.id}-c${i + 1}`,
    courseIndex: i + 1,
  }));
  for (const c of courses) {
    await sql`
      INSERT INTO posts (
        id, user_id, text, restaurant, restaurant_id, restaurant_lat, restaurant_lng,
        dish_name, category, price, rating, rating_kind, location_label, media, vibe,
        photos_public, meal_id, course_index
      )
      VALUES (
        ${c.id}, ${data.userId}, '', ${data.restaurant ?? null},
        ${data.restaurantId ?? null}, ${data.restaurantLat ?? null}, ${data.restaurantLng ?? null},
        ${c.dishName ?? null}, ${guessPlateCategory(c.dishName, data.restaurantCuisine)}, ${c.price ?? null}, ${c.rating}, 'dish',
        ${data.locationLabel ?? null}, ${JSON.stringify(c.media)}::jsonb,
        NULL, ${data.photosPublic}, ${data.id}, ${c.courseIndex}
      )
    `;
  }

  /*
   * The author's own upvote, seeded at publish time so a fresh plate starts
   * at 1/up rather than waiting for the author to press the arrow themselves.
   *
   * `ON CONFLICT (post_id, user_id) DO NOTHING` against the table's own
   * primary key is what makes this idempotent: a retried write (a dropped
   * response, a client resend of the same create) inserts the row at most
   * once instead of erroring or double-counting.
   *
   * This deliberately never goes through castVote or awardPoints. A self-vote
   * must pay zero points, and the vote route's `isSelfVote` guard already
   * refuses to pay one cast through `/api/posts/[id]/vote` — but the surest
   * way to keep a seeded vote off the ledger is to never call the points path
   * for it at all. The `upvote:<postId>:<authorId>` reason key this would use
   * is simply never written, so there is nothing for a later self-vote toggle
   * to replay against.
   */
  await sql`
    INSERT INTO post_upvotes (post_id, user_id)
    VALUES (${data.id}, ${data.userId})
    ON CONFLICT (post_id, user_id) DO NOTHING
  `;

  /*
   * The restaurant's cover is its most-upvoted public plate photo, so a new
   * post can take it (it may be the only candidate, or the first poster keeps
   * it on a tie). The rules live in `refreshRestaurantCover`.
   *
   * Failure is swallowed on purpose: the post is already written and is the
   * thing the author is waiting on; a cover is a nicety, and a 500 here would
   * lose a review over a decoration.
   */
  if (data.restaurantId && data.photosPublic) {
    try {
      await refreshRestaurantCover(data.restaurantId);
    } catch {
      /* See above: a cover is never worth failing a post over. */
    }
  }

  /* One row per aspect the review had an opinion about. Written after the
     post so the FK holds, and guarded so a client that sends the same aspect
     as both its best and its worst can't write a self-cancelling pair — the
     table's PK would reject the second row anyway, but failing quietly here
     is better than surfacing a constraint error for a nonsense input. */
  const aspectVotes: Array<[string, "praise" | "fault"]> = [];
  if (data.bestAspect) aspectVotes.push([data.bestAspect, "praise"]);
  if (data.worstAspect && data.worstAspect !== data.bestAspect) {
    aspectVotes.push([data.worstAspect, "fault"]);
  }
  for (const [aspect, sentiment] of aspectVotes) {
    await sql`
      INSERT INTO post_aspect_votes (post_id, aspect, sentiment)
      VALUES (${data.id}, ${aspect}, ${sentiment})
      ON CONFLICT DO NOTHING
    `;
  }

  return {
    id: data.id,
    userId: data.userId,
    authorName: data.authorName,
    authorAvatarUrl: data.authorAvatarUrl,
    authorPoints: data.authorPoints,
    text: data.text,
    restaurant: data.restaurant,
    restaurantId: data.restaurantId,
    restaurantLat: data.restaurantLat,
    restaurantLng: data.restaurantLng,
    dishName: data.dishName,
    price: data.price,
    rating: data.rating,
    ratingKind: data.ratingKind,
    locationLabel: data.locationLabel,
    vibe: data.vibe,
    media,
    photosPublic: data.photosPublic,
    createdAt: new Date(rows[0].created_at).toISOString(),
    // The self-upvote seeded above, reflected here rather than re-queried —
    // it is the only vote this row can possibly have the instant it's created.
    upvoteCount: 1,
    downvoteCount: 0,
    upvotedByMe: true,
    downvotedByMe: false,
    heartedByMe: false,
    savedByMe: false,
    comments: [],
    courses:
      courses.length > 0
        ? courses.map((c) => ({
            id: c.id,
            dishName: c.dishName,
            price: c.price,
            rating: c.rating,
            media: c.media,
          }))
        : undefined,
  };
}

/**
 * Takes back what a post paid its author: the publish award, its upvotes, its
 * milestones and its comments. Without this, posting and deleting in a loop
 * paid 5 points a turn for nothing left on the site. Read before the post goes,
 * because the comment ids die with it. The ledger row goes too, so the
 * leaderboards, which sum the ledger, drop with the total.
 */
async function reversePostPoints(postId: string): Promise<void> {
  const owner = await sql`SELECT user_id FROM posts WHERE id = ${postId}`;
  const userId = owner[0]?.user_id as string | undefined;
  if (!userId) return;

  const reversed = (await sql`
    DELETE FROM point_events
    WHERE user_id = ${userId}
      AND (
        reason = ${`post:${postId}`}
        OR reason LIKE ${`upvote:${postId}:%`}
        OR reason LIKE ${`milestone:${postId}:%`}
        OR reason IN (SELECT 'comment:' || c.id FROM comments c WHERE c.post_id = ${postId})
      )
    RETURNING amount, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
  `) as { amount: number; month: string }[];
  if (reversed.length === 0) return;

  const total = reversed.reduce((sum, r) => sum + Number(r.amount), 0);
  const monthKey = currentMonthKey();
  const thisMonth = reversed
    .filter((r) => r.month === monthKey)
    .reduce((sum, r) => sum + Number(r.amount), 0);

  await sql`
    UPDATE users
    SET points = GREATEST(points - ${total}, 0),
        monthly_points = CASE WHEN monthly_points_month = ${monthKey}
          THEN GREATEST(monthly_points - ${thisMonth}, 0) ELSE monthly_points END
    WHERE id = ${userId}
  `;
}

/**
 * How many posts have paid this author in the last 24 hours. The composer's
 * award stops at `MAX_PAID_POSTS_PER_DAY` (lib/points.ts); the post still goes
 * up, so nobody loses a real plate to the cap.
 */
export async function countPaidPostsToday(userId: string): Promise<number> {
  const rows = await sql`
    SELECT count(*)::int AS n FROM point_events
    WHERE user_id = ${userId} AND reason LIKE 'post:%'
      AND created_at > now() - interval '24 hours'
  `;
  return Number(rows[0]?.n ?? 0);
}

/** True when this person has already commented on this post. */
export async function hasCommentedOn(postId: string, userId: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM comments WHERE post_id = ${postId} AND user_id = ${userId} LIMIT 1
  `;
  return rows.length > 0;
}

/**
 * Deletes a post and the photos on it.
 *
 * The photos are files in the blob store now and the row only holds their
 * addresses, so dropping the row alone would strand them: unreferenced,
 * still public at their URL, still billed, and no longer reachable from
 * anything that could tell you they existed. They have to be read before the
 * DELETE, because afterwards there is nothing left to read them from.
 *
 * A failed `del` does not fail the delete. What was asked for is the post
 * going away, and it has; a file that outlives it is a housekeeping problem,
 * not a reason to tell someone their post is still there.
 */
export async function deletePost(id: string): Promise<void> {
  await reversePostPoints(id);

  // A meal's courses go with their hero (the FK cascades), so their photos
  // are read here too — otherwise the cascade would strand them exactly the
  // way dropping the row alone would strand the hero's.
  const rows = (await sql`
    SELECT user_id, jsonb_array_elements(media)->>'url' AS url
      FROM posts
     WHERE (id = ${id} OR meal_id = ${id}) AND jsonb_array_length(media) > 0
  `) as { user_id: string; url: string | null }[];

  const restaurantRows = (await sql`
    SELECT DISTINCT restaurant_id FROM posts
     WHERE (id = ${id} OR meal_id = ${id}) AND restaurant_id IS NOT NULL
  `) as { restaurant_id: string }[];
  await sql`DELETE FROM posts WHERE id = ${id}`;

  // The deleted photos may have been the cover (or the runner-up): recompute,
  // and clear a cover left pointing at a file about to be removed. Failure
  // must not fail the delete.
  try {
    const gone = rows.map((r) => r.url).filter((u): u is string => typeof u === "string");
    for (const r of restaurantRows) await refreshRestaurantCover(r.restaurant_id, gone);
  } catch (err) {
    console.error(`[deletePost] ${id}: cover refresh failed`, err);
  }

  // The row's own author, read back from the DB — never trusted from the
  // caller — is the only identity a URL is allowed to match. Mirrors the
  // `storedPhotoOwner(url) === user.id` ownership check blob/upload's DELETE
  // enforces for the same reason: without it, this is an endpoint that lets
  // anyone delete any photo on the app whose URL they happen to know, by
  // attaching it to a throwaway post and deleting that post (CLAUDE-SECURITY
  // F28/F29).
  const ownerId = rows[0]?.user_id;
  const urls = ownerId
    ? rows
        .map((r) => r.url)
        .filter((u): u is string => typeof u === "string" && storedPhotoOwner(u) === ownerId)
    : [];
  if (urls.length === 0) return;

  try {
    await del(urls);
  } catch (err) {
    console.error(`[deletePost] ${id}: row deleted, ${urls.length} photo(s) left behind`, err);
  }
}

export async function addComment(
  postId: string,
  data: { id: string; userId: string; text: string; parentId?: string | null }
): Promise<Comment> {
  const parentId = data.parentId ?? null;
  const rows = await sql`
    INSERT INTO comments (id, post_id, user_id, text, parent_id)
    VALUES (${data.id}, ${postId}, ${data.userId}, ${data.text}, ${parentId})
    RETURNING created_at
  `;
  const user = await getUserById(data.userId);
  return {
    id: data.id,
    parentId,
    userId: data.userId,
    authorName: user?.name ?? "",
    authorAvatarUrl: user?.avatarUrl,
    text: data.text,
    createdAt: new Date(rows[0].created_at).toISOString(),
    upvoteCount: 0,
    downvoteCount: 0,
    myVote: null,
  };
}

/**
 * Who wrote a comment and which post it hangs off — the two things a caller
 * needs before it can pay someone or accept a reply. Null if there's no such
 * comment.
 */
export async function getCommentContext(
  commentId: string,
): Promise<{ postId: string; userId: string } | null> {
  const rows = await sql`SELECT post_id, user_id FROM comments WHERE id = ${commentId}`;
  if (!rows[0]) return null;
  return { postId: rows[0].post_id as string, userId: rows[0].user_id as string };
}

/**
 * Deletes a comment and every reply under it (the `parent_id` FK cascades),
 * and takes back what they paid: the `comment:<id>` award to the post's author
 * and the `comment-upvote:<id>:<voter>` awards to each comment's author. Same
 * reasoning as `reversePostPoints`: points must die with what earned them.
 * Read before the DELETE, because the reply ids go with the cascade.
 * Returns the post id it was on, or null when the comment was already gone.
 */
export async function deleteComment(commentId: string): Promise<string | null> {
  const ids = (await sql`
    WITH RECURSIVE thread AS (
      SELECT id, post_id FROM comments WHERE id = ${commentId}
      UNION ALL
      SELECT c.id, c.post_id FROM comments c JOIN thread t ON c.parent_id = t.id
    )
    SELECT id, post_id FROM thread
  `) as { id: string; post_id: string }[];
  if (ids.length === 0) return null;
  const commentIds = ids.map((r) => r.id);

  const reversed = (await sql`
    DELETE FROM point_events
    WHERE reason IN (SELECT 'comment:' || x FROM unnest(${commentIds}::text[]) AS x)
       OR EXISTS (
         SELECT 1 FROM unnest(${commentIds}::text[]) AS x
         WHERE point_events.reason LIKE 'comment-upvote:' || x || ':%'
       )
    RETURNING user_id, amount, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
  `) as { user_id: string; amount: number; month: string }[];

  const monthKey = currentMonthKey();
  const byUser = new Map<string, { total: number; thisMonth: number }>();
  for (const r of reversed) {
    const t = byUser.get(r.user_id) ?? { total: 0, thisMonth: 0 };
    t.total += Number(r.amount);
    if (r.month === monthKey) t.thisMonth += Number(r.amount);
    byUser.set(r.user_id, t);
  }
  for (const [userId, t] of byUser) {
    await sql`
      UPDATE users
      SET points = GREATEST(points - ${t.total}, 0),
          monthly_points = CASE WHEN monthly_points_month = ${monthKey}
            THEN GREATEST(monthly_points - ${t.thisMonth}, 0) ELSE monthly_points END
      WHERE id = ${userId}
    `;
  }

  await sql`DELETE FROM comments WHERE id = ${commentId}`;
  return ids[0].post_id;
}

/**
 * A comment's vote. Same three-state contract as castVote — pressing the
 * direction you already hold clears it, the other one switches sides — and the
 * same two-table shape, so the counts can't be confused with each other.
 *
 * `firstTimeUpvote` means the same thing it does for a post, and is what the
 * route pays out on: switching over from a downvote counts, re-pressing an
 * upvote already held doesn't, and a downvote never does.
 */
export async function castCommentVote(
  commentId: string,
  userId: string,
  direction: VoteDirection,
): Promise<{
  myVote: VoteDirection | null;
  upvoteCount: number;
  downvoteCount: number;
  firstTimeUpvote: boolean;
}> {
  const [hadUp, hadDown] = await Promise.all([
    sql`SELECT 1 FROM comment_upvotes WHERE comment_id = ${commentId} AND user_id = ${userId}`,
    sql`SELECT 1 FROM comment_downvotes WHERE comment_id = ${commentId} AND user_id = ${userId}`,
  ]);
  const held: VoteDirection | null =
    hadUp.length > 0 ? "up" : hadDown.length > 0 ? "down" : null;
  const myVote = held === direction ? null : direction;

  await sql`DELETE FROM comment_upvotes WHERE comment_id = ${commentId} AND user_id = ${userId}`;
  await sql`DELETE FROM comment_downvotes WHERE comment_id = ${commentId} AND user_id = ${userId}`;
  if (myVote === "up") {
    await sql`INSERT INTO comment_upvotes (comment_id, user_id) VALUES (${commentId}, ${userId})`;
  } else if (myVote === "down") {
    await sql`INSERT INTO comment_downvotes (comment_id, user_id) VALUES (${commentId}, ${userId})`;
  }

  const [upRows, downRows] = await Promise.all([
    sql`SELECT count(*)::int AS count FROM comment_upvotes WHERE comment_id = ${commentId}`,
    sql`SELECT count(*)::int AS count FROM comment_downvotes WHERE comment_id = ${commentId}`,
  ]);

  return {
    myVote,
    upvoteCount: upRows[0].count as number,
    downvoteCount: downRows[0].count as number,
    firstTimeUpvote: myVote === "up" && held !== "up",
  };
}

/** Which way a viewer voted on a post, or null for no vote at all. */
export type VoteDirection = "up" | "down";

/**
 * Discover's vote. Public in every direction — the counts this returns are
 * exactly what every viewer of the post sees, including the requester's own
 * state. Mirrors the old toggleLike, which this replaces: post_likes is
 * retired, not this function's shape.
 *
 * Three-state, not two toggles: pressing the direction you already hold
 * clears your vote, pressing the other one switches sides. The opposite row
 * is deleted before the new one is written, which is what keeps "nobody is
 * both up and down on a post" true — the two tables can't express that
 * constraint themselves.
 */
export async function castVote(
  postId: string,
  userId: string,
  direction: VoteDirection,
): Promise<{
  myVote: VoteDirection | null;
  upvoteCount: number;
  downvoteCount: number;
  firstTimeUpvote: boolean;
}> {
  const [hadUp, hadDown] = await Promise.all([
    sql`SELECT 1 FROM post_upvotes WHERE post_id = ${postId} AND user_id = ${userId}`,
    sql`SELECT 1 FROM post_downvotes WHERE post_id = ${postId} AND user_id = ${userId}`,
  ]);
  const held: VoteDirection | null =
    hadUp.length > 0 ? "up" : hadDown.length > 0 ? "down" : null;

  // Pressing what you already hold is "take it back".
  const myVote = held === direction ? null : direction;

  await sql`DELETE FROM post_upvotes WHERE post_id = ${postId} AND user_id = ${userId}`;
  await sql`DELETE FROM post_downvotes WHERE post_id = ${postId} AND user_id = ${userId}`;
  if (myVote === "up") {
    await sql`INSERT INTO post_upvotes (post_id, user_id) VALUES (${postId}, ${userId})`;
  } else if (myVote === "down") {
    await sql`INSERT INTO post_downvotes (post_id, user_id) VALUES (${postId}, ${userId})`;
  }

  const [upRows, downRows] = await Promise.all([
    sql`SELECT (count(*) + (SELECT upvote_boost FROM posts WHERE id = ${postId}))::int AS count FROM post_upvotes WHERE post_id = ${postId}`,
    sql`SELECT count(*)::int AS count FROM post_downvotes WHERE post_id = ${postId}`,
  ]);

  return {
    myVote,
    upvoteCount: upRows[0].count as number,
    downvoteCount: downRows[0].count as number,
    // Only an upvote that wasn't already there pays the author — switching
    // away from a downvote counts, re-pressing an upvote you already had
    // doesn't, and a downvote never does.
    firstTimeUpvote: myVote === "up" && held !== "up",
  };
}

/**
 * Friends' heart. Deliberately returns no count — see getHeartsForAuthor for
 * the one place a heart count is ever computed, and its access check. Any
 * function that could hand a heart count to an arbitrary caller is exactly
 * the leak this feature exists to prevent, so this one doesn't have the
 * option.
 */
export async function toggleHeart(postId: string, userId: string): Promise<{ hearted: boolean }> {
  const existing = await sql`
    SELECT 1 FROM post_hearts WHERE post_id = ${postId} AND user_id = ${userId}
  `;
  const nowHearted = existing.length === 0;

  if (nowHearted) {
    await sql`INSERT INTO post_hearts (post_id, user_id) VALUES (${postId}, ${userId})`;
  } else {
    await sql`DELETE FROM post_hearts WHERE post_id = ${postId} AND user_id = ${userId}`;
  }

  return { hearted: nowHearted };
}

export type HeartedBy = { userId: string; name: string; avatarUrl?: string };

/**
 * "Who hearted this" — the one place a post's full heart list is ever
 * materialized, and the access check lives inside the function rather than
 * trusted to callers: this throws unless `requesterId` is the post's own
 * author, so there is no code path in the app that can hand this list to
 * anyone else, including by future-developer mistake at a call site.
 */
export async function getHeartsForAuthor(
  postId: string,
  requesterId: string
): Promise<HeartedBy[]> {
  const postRows = await sql`SELECT user_id FROM posts WHERE id = ${postId}`;
  const authorId = postRows[0]?.user_id as string | undefined;
  if (!authorId || authorId !== requesterId) {
    throw new Error("Only a post's author can see who hearted it.");
  }

  const rows = await sql`
    SELECT u.id, u.name, u.avatar_url
    FROM post_hearts h
    JOIN users u ON u.id = h.user_id
    WHERE h.post_id = ${postId}
    ORDER BY h.created_at DESC
  `;
  return rows.map((r) => ({
    userId: r.id as string,
    name: r.name as string,
    avatarUrl: (r.avatar_url as string | null) ?? undefined,
  }));
}

export type ActivityKind = "comment" | "heart" | "upvote";

export type ActivityEvent = {
  /**
   * Unique across all three kinds. Built from the comment id, or from
   * post + actor for a heart or an upvote.
   */
  id: string;
  kind: ActivityKind;
  createdAt: string;
  /** Who did it. Set on every kind, upvotes included — see getPostUpvoters. */
  actorId?: string;
  actorName?: string;
  actorAvatarUrl?: string;
  postId: string;
  postRestaurant?: string;
  /** Static-array id, so the reference line can link to the restaurant page. */
  postRestaurantId?: string;
  postDishName?: string;
  postText: string;
  /** The plate's first photo, if it has one. The author's own, so always shown. */
  postThumbUrl?: string;
  /** The comment body. Only ever set on kind "comment". */
  text?: string;
};

/**
 * What other people did to YOUR plates — comments, hearts and upvotes in one
 * chronological list, for the activity section on /account.
 *
 * Same access rule as getHeartsForAuthor, enforced the same way: by
 * construction rather than by trusting the caller. The `mine` CTE is the only
 * source of post ids in this query, and it is filtered to `user_id = userId`,
 * so every branch below can only ever reach reactions on posts this user
 * wrote. There is no argument that widens it — pass someone else's id and you
 * get their activity for their posts, never a mix.
 *
 * That makes this the second place a full heart list is materialized, after
 * getHeartsForAuthor. Both are author-only; if you add a third, it must be
 * too. It is NOT a heart count for anyone else, and nothing here feeds
 * Discover's ranking — getDiscoverFeed still never names post_hearts.
 *
 * Upvotes name the person. They used to be anonymous, even to the author;
 * that was reversed on purpose (Nov 2026) so anyone can see who upvoted a
 * plate — the same names getPostUpvoters returns publicly. Downvotes stay
 * anonymous everywhere.
 *
 * Your own reactions to your own posts are excluded from every branch: this
 * list answers "what did other people do", and self-activity is noise in it.
 */
export async function getActivityForAuthor(
  userId: string,
  limit = 40
): Promise<ActivityEvent[]> {
  const rows = await sql`
    WITH mine AS (
      SELECT id, restaurant, restaurant_id, dish_name, text,
             -- The plate's first photo, for the notification's thumbnail.
             -- These are the author's own plates, so photos_public does not
             -- apply: the author always sees their own photos.
             (SELECT e->>'url' FROM jsonb_array_elements(media) e
              WHERE e->>'type' = 'image' LIMIT 1) AS thumb
      FROM posts WHERE user_id = ${userId}
    )
    SELECT 'comment' AS kind,
           'comment:' || c.id AS event_id,
           c.created_at,
           c.text AS body,
           u.id AS actor_id, u.name AS actor_name, u.avatar_url AS actor_avatar_url,
           m.id AS post_id, m.restaurant, m.restaurant_id, m.dish_name,
           m.text AS post_text, m.thumb
    FROM comments c
    JOIN mine m ON m.id = c.post_id
    JOIN users u ON u.id = c.user_id
    WHERE c.user_id <> ${userId}

    UNION ALL

    SELECT 'heart',
           'heart:' || h.post_id || ':' || h.user_id,
           h.created_at,
           NULL::text,
           u.id, u.name, u.avatar_url,
           m.id, m.restaurant, m.restaurant_id, m.dish_name, m.text, m.thumb
    FROM post_hearts h
    JOIN mine m ON m.id = h.post_id
    JOIN users u ON u.id = h.user_id
    WHERE h.user_id <> ${userId}

    UNION ALL

    SELECT 'upvote',
           'upvote:' || v.post_id || ':' || v.user_id,
           v.created_at,
           NULL::text,
           u.id, u.name, u.avatar_url,
           m.id, m.restaurant, m.restaurant_id, m.dish_name, m.text, m.thumb
    FROM post_upvotes v
    JOIN mine m ON m.id = v.post_id
    JOIN users u ON u.id = v.user_id
    WHERE v.user_id <> ${userId}

    ORDER BY created_at DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    id: r.event_id as string,
    kind: r.kind as ActivityKind,
    createdAt: new Date(r.created_at as string).toISOString(),
    actorId: (r.actor_id as string | null) ?? undefined,
    actorName: (r.actor_name as string | null) ?? undefined,
    actorAvatarUrl: (r.actor_avatar_url as string | null) ?? undefined,
    postId: r.post_id as string,
    postRestaurant: (r.restaurant as string | null) ?? undefined,
    postRestaurantId: (r.restaurant_id as string | null) ?? undefined,
    postDishName: (r.dish_name as string | null) ?? undefined,
    postText: r.post_text as string,
    postThumbUrl: (r.thumb as string | null) ?? undefined,
    text: (r.body as string | null) ?? undefined,
  }));
}

export type PostUpvoter = {
  id: string;
  name: string;
  avatarUrl?: string;
  createdAt: string;
  /** Whether this person is the viewer's friend. Always false signed out. */
  isFriend: boolean;
};

/**
 * Everyone who upvoted a plate, newest first — public, like the count.
 *
 * Downvoters are never listed anywhere. People on either side of a block
 * with the viewer are left out, the same way a block hides a post. Capped
 * at 500; past that the sheet just shows the first 500.
 */
export async function getPostUpvoters(
  postId: string,
  viewerId: string | null,
): Promise<{ upvoters: PostUpvoter[]; anonymous: number }> {
  const viewer = viewerId ?? "";
  const rows = await sql`
    SELECT u.id, u.name, u.avatar_url, v.created_at,
           EXISTS (
             SELECT 1 FROM friendships f
             WHERE (f.user_a = ${viewer} AND f.user_b = u.id)
                OR (f.user_b = ${viewer} AND f.user_a = u.id)
           ) AS is_friend
    FROM post_upvotes v
    JOIN users u ON u.id = v.user_id
    WHERE v.post_id = ${postId}
      AND NOT EXISTS (
        SELECT 1 FROM blocked_users b
        WHERE (b.blocker_id = ${viewer} AND b.blocked_id = u.id)
           OR (b.blocker_id = u.id AND b.blocked_id = ${viewer})
      )
    ORDER BY v.created_at DESC
    LIMIT 500
  `;
  const boostRows = await sql`SELECT upvote_boost FROM posts WHERE id = ${postId}`;
  const anonymous = Math.max(0, Number(boostRows[0]?.upvote_boost ?? 0));
  const upvoters = rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    avatarUrl: (r.avatar_url as string | null) ?? undefined,
    createdAt: new Date(r.created_at as string).toISOString(),
    isFriend: r.is_friend as boolean,
  }));
  return { upvoters, anonymous };
}

export async function toggleSave(postId: string, userId: string): Promise<boolean> {
  const existing = await sql`
    SELECT 1 FROM post_saves WHERE post_id = ${postId} AND user_id = ${userId}
  `;
  if (existing.length > 0) {
    await sql`DELETE FROM post_saves WHERE post_id = ${postId} AND user_id = ${userId}`;
    return false;
  }
  await sql`INSERT INTO post_saves (post_id, user_id) VALUES (${postId}, ${userId})`;
  return true;
}

// The old "would you eat this?" verdict wrote to post_votes. Nothing does
// anymore — see the note above post_votes in migrate.mjs, the table is left in
// place with its data. The up/down pair came back with castVote above, but it
// writes post_upvotes/post_downvotes; do not repoint it at post_votes, whose
// rows mean a different question.

// --- Friends: mutual friend requests ------------------------------------

export type FriendStatus = "none" | "friends" | "requested" | "incoming";

/**
 * Where two users stand relative to each other, from `viewerId`'s point of
 * view — "requested" (viewer sent it, awaiting the other side) and
 * "incoming" (the other side sent it, awaiting viewer) are deliberately
 * distinct so a Friend button can render "Request sent" vs "Accept" instead
 * of a single ambiguous "Pending".
 */
export async function getFriendStatus(viewerId: string, otherId: string): Promise<FriendStatus> {
  if (viewerId === otherId) return "none";

  const [a, b] = viewerId < otherId ? [viewerId, otherId] : [otherId, viewerId];
  const friendRows = await sql`
    SELECT 1 FROM friendships WHERE user_a = ${a} AND user_b = ${b}
  `;
  if (friendRows.length > 0) return "friends";

  const requestRows = await sql`
    SELECT requester_id FROM friend_requests
    WHERE status = 'pending'
      AND ((requester_id = ${viewerId} AND recipient_id = ${otherId})
        OR (requester_id = ${otherId} AND recipient_id = ${viewerId}))
  `;
  const requesterId = requestRows[0]?.requester_id as string | undefined;
  if (!requesterId) return "none";
  return requesterId === viewerId ? "requested" : "incoming";
}

/**
 * Sends a request, or — if the other person already sent one — accepts it
 * outright instead of creating a second pending row. Two people requesting
 * each other independently becomes friends immediately rather than needing
 * either of them to separately hit "accept" on a request that says what they
 * already asked for.
 */
export async function sendFriendRequest(
  requesterId: string,
  recipientId: string
): Promise<FriendStatus> {
  if (requesterId === recipientId) return "none";

  // Either direction of a block kills a friend request before it starts —
  // same as sending it and having it silently vanish, but without ever
  // creating the pending row.
  const blocked = await sql`
    SELECT 1 FROM blocked_users
    WHERE (blocker_id = ${requesterId} AND blocked_id = ${recipientId})
       OR (blocker_id = ${recipientId} AND blocked_id = ${requesterId})
  `;
  if (blocked.length > 0) return "none";

  // The recipient closed their door. Returns "none" — the same answer a block
  // gives — because the alternative is telling the requester something about
  // an account that has just declined to tell them anything.
  const closed = await sql`
    SELECT 1 FROM users WHERE id = ${recipientId} AND NOT friend_requests_open
  `;
  if (closed.length > 0) return "none";

  const reciprocal = await sql`
    SELECT id FROM friend_requests
    WHERE requester_id = ${recipientId} AND recipient_id = ${requesterId} AND status = 'pending'
  `;
  if (reciprocal.length > 0) {
    await acceptFriendRequest(reciprocal[0].id as string, requesterId);
    return "friends";
  }

  await sql`
    INSERT INTO friend_requests (id, requester_id, recipient_id)
    VALUES (${randomUUID()}, ${requesterId}, ${recipientId})
    ON CONFLICT (requester_id, recipient_id) DO UPDATE SET status = 'pending'
  `;
  return "requested";
}

/**
 * `respondingUserId` must be the request's recipient — a requester accepting
 * their own outgoing request would let one person will a friendship into
 * existence unilaterally, exactly what "both people must accept" rules out.
 */
/**
 * Returns who asked, so the route can tell them — the request row is gone by
 * the time this resolves, and it was the only place the requester was named.
 */
export async function acceptFriendRequest(
  requestId: string,
  respondingUserId: string,
): Promise<{ requesterId: string }> {
  const rows = await sql`
    SELECT requester_id, recipient_id FROM friend_requests WHERE id = ${requestId}
  `;
  const request = rows[0] as { requester_id: string; recipient_id: string } | undefined;
  if (!request || request.recipient_id !== respondingUserId) {
    throw new Error("Only the recipient of a friend request can accept it.");
  }

  const [a, b] =
    request.requester_id < request.recipient_id
      ? [request.requester_id, request.recipient_id]
      : [request.recipient_id, request.requester_id];

  await sql`
    INSERT INTO friendships (user_a, user_b) VALUES (${a}, ${b})
    ON CONFLICT DO NOTHING
  `;
  await sql`DELETE FROM friend_requests WHERE id = ${requestId}`;
  return { requesterId: request.requester_id };
}

export async function declineFriendRequest(requestId: string, respondingUserId: string): Promise<void> {
  const rows = await sql`
    SELECT recipient_id FROM friend_requests WHERE id = ${requestId}
  `;
  if (rows[0]?.recipient_id !== respondingUserId) {
    throw new Error("Only the recipient of a friend request can decline it.");
  }
  await sql`DELETE FROM friend_requests WHERE id = ${requestId}`;
}

/** Removes an existing friendship. Either side can end it. */
export async function unfriend(userId: string, otherId: string): Promise<void> {
  const [a, b] = userId < otherId ? [userId, otherId] : [otherId, userId];
  await sql`DELETE FROM friendships WHERE user_a = ${a} AND user_b = ${b}`;
}

export type FriendRequestSummary = {
  id: string;
  userId: string;
  name: string;
  avatarUrl?: string;
  createdAt: string;
};

export async function getFriendIds(userId: string): Promise<string[]> {
  const rows = await sql`
    SELECT CASE WHEN user_a = ${userId} THEN user_b ELSE user_a END AS friend_id
    FROM friendships WHERE user_a = ${userId} OR user_b = ${userId}
  `;
  return rows.map((r) => r.friend_id as string);
}

/* ---------- Your taste (lib/taste.ts) ---------- */

/** Thrown by applyTasteOp when taste_prefs has not been migrated yet. The route
 *  turns it into "use the caller's local prefs". */
export class TasteTableMissingError extends Error {
  constructor() {
    super("taste_prefs table does not exist");
    this.name = "TasteTableMissingError";
  }
}

function isUndefinedTable(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  return (
    e?.code === "42P01" ||
    (typeof e?.message === "string" && /relation "?taste_prefs"? does not exist/i.test(e.message))
  );
}

export type TastePrefsRead = {
  prefs: FullTastePrefs;
  /** A row exists for this user. */
  exists: boolean;
  /** False when the table itself is missing: callers fall back to local prefs. */
  available: boolean;
};

function tasteRowToPrefs(row: Record<string, unknown>): FullTastePrefs {
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return { loves: arr(row.loves), skips: arr(row.skips), been: arr(row.been), hidden: arr(row.hidden) };
}

/** The viewer's own stored taste. Missing table reads as empty prefs. */
export async function getTastePrefs(userId: string): Promise<TastePrefsRead> {
  try {
    const rows = await sql`
      SELECT loves, skips, been, hidden FROM taste_prefs WHERE user_id = ${userId}
    `;
    if (rows.length === 0) return { prefs: { ...EMPTY_PREFS }, exists: false, available: true };
    return { prefs: tasteRowToPrefs(rows[0]), exists: true, available: true };
  } catch (err) {
    if (isUndefinedTable(err)) return { prefs: { ...EMPTY_PREFS }, exists: false, available: false };
    throw err;
  }
}

/**
 * Writes a whole (already sanitized) prefs object for this user. Only the
 * session's own row is ever touched: callers pass the session user id.
 */
export async function saveTastePrefs(userId: string, p: FullTastePrefs): Promise<void> {
  try {
    await sql`
      INSERT INTO taste_prefs (user_id, loves, skips, been, hidden, updated_at)
      VALUES (${userId}, ${p.loves}, ${p.skips}, ${p.been}, ${p.hidden}, now())
      ON CONFLICT (user_id) DO UPDATE
        SET loves = EXCLUDED.loves, skips = EXCLUDED.skips,
            been = EXCLUDED.been, hidden = EXCLUDED.hidden, updated_at = now()
    `;
  } catch (err) {
    if (isUndefinedTable(err)) throw new TasteTableMissingError();
    throw err;
  }
}

/**
 * Applies one op to the viewer's stored prefs and returns the result. Read,
 * pure transform (lib/taste.ts), write: no SQL arithmetic on the arrays.
 */
export async function applyTasteOp(
  userId: string,
  op: TasteOp,
  cuisines: ReadonlySet<string>,
  ids: ReadonlySet<string>,
): Promise<FullTastePrefs> {
  const read = await getTastePrefs(userId);
  if (!read.available) throw new TasteTableMissingError();
  const next = applyOpToPrefs(read.prefs, op, cuisines, ids);
  await saveTastePrefs(userId, next);
  return next;
}

/**
 * Hero posts by the viewer's mutual friends, blocks removed in both
 * directions: the only source of "Sam posted here". SELECT only.
 */
export async function getFriendRestaurantVisits(viewerId: string): Promise<FriendVisit[]> {
  const [friendIds, blocked] = await Promise.all([
    getFriendIds(viewerId),
    getBlockedEitherWayIds(viewerId),
  ]);
  const blockedSet = new Set(blocked);
  const ids = friendIds.filter((id) => !blockedSet.has(id));
  if (ids.length === 0) return [];
  const rows = await sql`
    SELECT DISTINCT p.restaurant_id, p.user_id, u.name
    FROM posts p
    JOIN users u ON u.id = p.user_id
    WHERE p.user_id = ANY(${ids}) AND p.meal_id IS NULL AND p.restaurant_id IS NOT NULL
  `;
  return rows.map((r) => ({
    restaurantId: String(r.restaurant_id),
    friendId: String(r.user_id),
    name: String(r.name),
  }));
}

export type FriendSummary = {
  id: string;
  name: string;
  avatarUrl?: string;
  points: number;
};

/**
 * The same people getFriendIds returns, but as rows a list can render.
 *
 * Kept separate from getFriendIds rather than folded into it: that one is
 * called on every feed load to decide button states across a whole page of
 * posts, and it stays a bare id list precisely so it doesn't drag a users
 * join along a hot path.
 *
 * Ordered by name so the list doesn't reshuffle between loads. Nothing here
 * returns a total, and callers must not render one — friend counts never
 * display anywhere in this product.
 */
export async function getFriends(userId: string): Promise<FriendSummary[]> {
  const rows = await sql`
    SELECT u.id, u.name, u.avatar_url, u.points
    FROM friendships f
    JOIN users u ON u.id = CASE WHEN f.user_a = ${userId} THEN f.user_b ELSE f.user_a END
    WHERE f.user_a = ${userId} OR f.user_b = ${userId}
    ORDER BY u.name ASC
  `;
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    avatarUrl: (r.avatar_url as string | null) ?? undefined,
    points: r.points as number,
  }));
}

export type FriendsWeekly = {
  /** The viewer and each friend, with Plate Points earned inside each window. */
  people: { id: string; name: string; avatarUrl?: string; thisWeek: number; lastWeek: number }[];
};

/**
 * The viewer and their friends with the Plate Points each earned this
 * calendar week and last (lib/weekWindow.ts), for the friends board's This
 * week view and the leaderboard bubble.
 *
 * Summed from point_events, the ledger the site-wide board also reads, so a
 * point counts the same way here: +5 a post, +1 an upvote, +2 a comment and
 * every other award in lib/points.ts. Everyone is returned, zero or not. A
 * friend with no events is a seat at the table, not a missing row. Hidden
 * leaderboard accounts are not filtered: the friends board never filtered
 * them (it reads users.points), and these are people the viewer chose.
 *
 * `lastStart` <= created_at < `thisStart` is last week; created_at >=
 * `thisStart` is this one. Callers pass the instants, so the result never
 * depends on the database's clock or time zone.
 */
export async function getFriendsWeekly(
  userId: string,
  window: { lastStart: Date; thisStart: Date }
): Promise<FriendsWeekly> {
  const lastStart = window.lastStart.toISOString();
  const thisStart = window.thisStart.toISOString();
  const rows = await sql`
    WITH people AS (
      SELECT u.id, u.name, u.avatar_url FROM users u WHERE u.id = ${userId}
      UNION
      SELECT u.id, u.name, u.avatar_url
      FROM friendships f
      JOIN users u ON u.id = CASE WHEN f.user_a = ${userId} THEN f.user_b ELSE f.user_a END
      WHERE f.user_a = ${userId} OR f.user_b = ${userId}
    )
    SELECT p.id, p.name, p.avatar_url,
      COALESCE(SUM(e.amount) FILTER (WHERE e.created_at >= ${thisStart}), 0)::int AS this_pts,
      COALESCE(SUM(e.amount) FILTER (WHERE e.created_at >= ${lastStart} AND e.created_at < ${thisStart}), 0)::int AS last_pts
    FROM people p
    LEFT JOIN point_events e ON e.user_id = p.id AND e.created_at >= ${lastStart}
    GROUP BY p.id, p.name, p.avatar_url
    ORDER BY p.name ASC
  `;
  return {
    people: rows.map((r) => ({
      id: r.id as string,
      name: r.name as string,
      avatarUrl: (r.avatar_url as string | null) ?? undefined,
      thisWeek: r.this_pts as number,
      lastWeek: r.last_pts as number,
    })),
  };
}

/** Incoming (need this user's response) and outgoing (awaiting the other side). */
export async function getPendingFriendRequests(
  userId: string
): Promise<{ incoming: FriendRequestSummary[]; outgoing: FriendRequestSummary[] }> {
  const [incomingRows, outgoingRows] = await Promise.all([
    sql`
      SELECT fr.id, u.id AS user_id, u.name, u.avatar_url, fr.created_at
      FROM friend_requests fr
      JOIN users u ON u.id = fr.requester_id
      WHERE fr.recipient_id = ${userId} AND fr.status = 'pending'
      ORDER BY fr.created_at DESC
    `,
    sql`
      SELECT fr.id, u.id AS user_id, u.name, u.avatar_url, fr.created_at
      FROM friend_requests fr
      JOIN users u ON u.id = fr.recipient_id
      WHERE fr.requester_id = ${userId} AND fr.status = 'pending'
      ORDER BY fr.created_at DESC
    `,
  ]);

  const toSummary = (r: (typeof incomingRows)[number]): FriendRequestSummary => ({
    id: r.id as string,
    userId: r.user_id as string,
    name: r.name as string,
    avatarUrl: (r.avatar_url as string | null) ?? undefined,
    createdAt: new Date(r.created_at as string).toISOString(),
  });

  return { incoming: incomingRows.map(toSummary), outgoing: outgoingRows.map(toSummary) };
}

// --- Blocking ----------------------------------------------------------

export type BlockStatus = "none" | "blocked" | "blocked_by";

/** Where two users stand on blocking, from viewerId's point of view. */
export async function getBlockStatus(viewerId: string, otherId: string): Promise<BlockStatus> {
  if (viewerId === otherId) return "none";
  const rows = await sql`
    SELECT blocker_id FROM blocked_users
    WHERE (blocker_id = ${viewerId} AND blocked_id = ${otherId})
       OR (blocker_id = ${otherId} AND blocked_id = ${viewerId})
  `;
  const row = rows[0] as { blocker_id: string } | undefined;
  if (!row) return "none";
  return row.blocker_id === viewerId ? "blocked" : "blocked_by";
}

/**
 * Blocking tears down any existing friendship and any pending request in
 * either direction first — being blocked shouldn't leave a friendship or an
 * unanswered request behind it.
 */
/**
 * The reasons a plate can be reported.
 *
 * A closed set rather than free text as the primary signal: it is what makes a
 * queue triageable, and it is what App Review looks for when it checks that
 * reporting actually does something. `note` carries the free text alongside.
 */
export const REPORT_REASONS = [
  "spam",
  "harassment",
  "hate",
  "sexual",
  "violence",
  "wrong-info",
  "other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export type ContentReport = {
  id: string;
  /** Exactly one of the three targets is set. */
  postId: string | null;
  commentId: string | null;
  reportedUserId: string | null;
  reporterId: string | null;
  reason: ReportReason;
  note: string | null;
  status: string;
  createdAt: string;
};

export type ReportTarget =
  | { kind: "post"; id: string }
  | { kind: "comment"; id: string }
  | { kind: "user"; id: string };

/**
 * Files a report, or returns `false` if this person already reported this
 * target.
 *
 * The duplicate is swallowed rather than surfaced as an error: from the
 * reporter's side "I reported this" is already true, and telling them off for
 * tapping twice serves nobody. The unique indexes are what enforce it — a
 * second tap must not be able to inflate a report count. `ON CONFLICT DO
 * NOTHING` without a target covers all three (post / comment / user) indexes.
 */
export async function createReport(input: {
  id: string;
  target: ReportTarget;
  reporterId: string;
  reason: ReportReason;
  note?: string | null;
}): Promise<boolean> {
  const { kind, id } = input.target;
  const postId = kind === "post" ? id : null;
  const commentId = kind === "comment" ? id : null;
  const reportedUserId = kind === "user" ? id : null;
  const rows = await sql`
    INSERT INTO content_reports
      (id, post_id, comment_id, reported_user_id, reporter_id, reason, note)
    VALUES (${input.id}, ${postId}, ${commentId}, ${reportedUserId},
            ${input.reporterId}, ${input.reason}, ${input.note ?? null})
    ON CONFLICT DO NOTHING
    RETURNING id
  `;
  return rows.length > 0;
}

/**
 * How many open reports stand against one target.
 *
 * Read by the report route so the notification can say "this is the third
 * person to flag this", which is the difference between one annoyed diner and
 * something that needs looking at tonight.
 */
export async function openReportCount(target: ReportTarget): Promise<number> {
  const { kind, id } = target;
  const rows =
    kind === "post"
      ? await sql`SELECT count(*)::int AS c FROM content_reports
                  WHERE post_id = ${id} AND status = 'open'`
      : kind === "comment"
        ? await sql`SELECT count(*)::int AS c FROM content_reports
                    WHERE comment_id = ${id} AND status = 'open'`
        : await sql`SELECT count(*)::int AS c FROM content_reports
                    WHERE reported_user_id = ${id} AND status = 'open'`;
  return Number(rows[0]?.c ?? 0);
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  if (blockerId === blockedId) return;
  await unfriend(blockerId, blockedId);
  await sql`
    DELETE FROM friend_requests
    WHERE (requester_id = ${blockerId} AND recipient_id = ${blockedId})
       OR (requester_id = ${blockedId} AND recipient_id = ${blockerId})
  `;
  await sql`
    INSERT INTO blocked_users (blocker_id, blocked_id) VALUES (${blockerId}, ${blockedId})
    ON CONFLICT DO NOTHING
  `;
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  await sql`DELETE FROM blocked_users WHERE blocker_id = ${blockerId} AND blocked_id = ${blockedId}`;
}

export type BlockedUserSummary = { id: string; name: string; avatarUrl?: string };

/** Who this user has blocked — for the account settings list and its unblock action. */
export async function getBlockedUsers(userId: string): Promise<BlockedUserSummary[]> {
  const rows = await sql`
    SELECT u.id, u.name, u.avatar_url
    FROM blocked_users b
    JOIN users u ON u.id = b.blocked_id
    WHERE b.blocker_id = ${userId}
    ORDER BY u.name ASC
  `;
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    avatarUrl: (r.avatar_url as string | null) ?? undefined,
  }));
}

/**
 * Every id blocking or blocked by this user, either direction — the feed
 * filter. Blocking is directional in the table but symmetric in effect: if
 * either side blocked the other, neither should see the other's posts.
 */
export async function getBlockedEitherWayIds(userId: string): Promise<string[]> {
  const rows = await sql`
    SELECT CASE WHEN blocker_id = ${userId} THEN blocked_id ELSE blocker_id END AS other_id
    FROM blocked_users
    WHERE blocker_id = ${userId} OR blocked_id = ${userId}
  `;
  return rows.map((r) => r.other_id as string);
}

/**
 * Why someone is in a people list, as the row's second line says it. Kept to
 * what the viewer could already see for themselves: their own friends' names,
 * a request they're party to, and public plates. "Upvoted your plate" is not
 * a reason here, even though upvoters are public now (see `getPostUpvoters`)
 * — nobody has asked for it as a friend suggestion.
 */
export type PersonReason =
  | { kind: "friend" }
  | { kind: "requested" }
  | { kind: "incoming" }
  | { kind: "mutual"; via: string[] }
  | { kind: "sharedPlaces" }
  | { kind: "none" };

export type UserSearchResult = {
  id: string;
  name: string;
  avatarUrl?: string;
  reason: PersonReason;
};

/** Lowercased, accents folded — the same folding `unaccent(lower(...))` does in SQL. */
function foldQuery(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** The query is a LIKE pattern on the SQL side, so its own wildcards are literal. */
function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Finds people, by the same handle FoodPostCard shows next to their posts.
 * There's no separate username column — `handleFor` in that component derives
 * one from `name` (lowercase, spaces stripped), so the search normalizes both
 * sides the identical way rather than introducing a second notion of
 * "username" that could drift from what's actually displayed.
 *
 * It ranks like a typeahead, because that's what the box is: the person you
 * mean should be first after one or two letters. A score is the sum of two
 * parts, and the relationship part is deliberately the larger:
 *
 * - **Relationship** — a friend outranks a stranger whose handle matches
 *   better, then people your friends are friends with (more shared friends,
 *   higher), then people you've traded comments or hearts with, then people
 *   who rate the same restaurants you do. Hearts are counted only in the
 *   directions the viewer already knows about (sent, or received on their own
 *   plates); upvotes only as the ones the viewer cast, for the reason in
 *   `PersonReason`'s comment.
 * - **Match** — exact handle, then handle prefix, then the start of any word
 *   in the name ("ch" finds "Maya Chen"), then anywhere in the handle, then a
 *   near-miss for typos ("crason" finds "Carson"). How loose a match may be
 *   grows with the query: one letter only matches a prefix (a substring of one
 *   letter is most of the table), two letters add substrings, four add typos.
 *   A friend found only by a loose match gets a quarter of the relationship weight, so
 *   it can't bury a stranger whose handle starts with what was typed.
 *
 * Excludes the searcher and anyone blocked in either direction: a block is
 * supposed to end contact, and turning up in the other person's results would
 * be a way back in. Also excludes anyone who opted out of being findable, in
 * the WHERE rather than filtered after, so a hidden account never reaches a
 * response at all — that includes your own friends, who are on the friends
 * list below this box anyway.
 *
 * The users table is scanned rather than indexed: it is small, and the
 * relationship joins are what make the ranking, which no index on `name` could
 * serve. `getDiscoverPage` is the model for when that stops being true.
 */
export async function searchUsers(
  query: string,
  viewerId: string,
  limit = 10,
): Promise<UserSearchResult[]> {
  const words = foldQuery(query).trim().replace(/\s+/g, " ");
  const handle = words.replace(/ /g, "");
  if (!handle) return [];
  return rankPeople(viewerId, { handle, words }, limit);
}

/** One person found from the caller's address book. */
export type ContactMatch = {
  id: string;
  name: string;
  avatarUrl?: string;
  /** Friends are never returned, so there is no "friends" here. */
  status: "none" | "requested" | "incoming";
  /**
   * Which thing the caller sent matched, as a position in the list they sent.
   * This is how their phone puts its own contact name on the row without the
   * server ever being told a name — and why no address or number comes back.
   */
  ref: { kind: "email" | "phone"; index: number };
};

/** Past this many findable accounts, comparing in memory stops being sensible. */
const FINDABLE_SCAN_LIMIT = 20_000;

/**
 * Which of the caller's contacts are members who chose to be found.
 *
 * **The uploaded list never goes to the database.** The query below carries
 * only the viewer's id and their block list. It reads the accounts that are
 * allowed to be found by this viewer, and the comparison happens here, in
 * this function's memory, against `input`. So the addresses of people who are
 * not members — most of any address book, and none of whom agreed to
 * anything — are not sent to the database, not written to its logs, and not
 * kept anywhere once this returns. Do not "optimise" this into
 * `WHERE lower(email) = ANY(${input.emails})`: that is the same answer with
 * the privacy property removed. (If the findable set outgrows the scan, the
 * console line below says so, and that trade has to be made deliberately.)
 *
 * This is where the fourth privacy switch is enforced. An account is
 * returned only when ALL of these hold, and each is in the WHERE so a hidden
 * account never reaches this process at all:
 *
 * - it turned on `discoverable_by_contacts` itself;
 * - the thing that matched is proved: `email_verified_at` for an email hit
 *   (anyone can sign up with somebody else's address), a phone confirmed
 *   within the last 12 months for a phone hit (numbers get reassigned);
 * - it is not the viewer, and neither side has blocked the other — a blocked
 *   pair looks exactly like "not opted in";
 * - they are not already friends (the friends list shows those);
 * - it takes friend requests, or has already sent the viewer one. An Add
 *   button that silently does nothing would still confirm the account exists.
 *
 * Rows are read in id order so repeated calls walk the same sequence: a
 * caller cannot reshuffle past the cap to page through more than `limit`.
 * Never a count, and never `email_key` or `phone_hmac` in the result.
 *
 * `phoneHmacs` are already keyed hashes (`lib/phoneVerify.ts`); this function
 * never sees a phone number.
 */
export async function matchContacts(
  viewerId: string,
  input: { emails: string[]; phoneHmacs?: string[] },
  limit = 50,
): Promise<ContactMatch[]> {
  const emailIndex = new Map<string, number>();
  input.emails.forEach((email, i) => {
    if (!emailIndex.has(email)) emailIndex.set(email, i);
  });
  const phoneIndex = new Map<string, number>();
  (input.phoneHmacs ?? []).forEach((hmac, i) => {
    if (!phoneIndex.has(hmac)) phoneIndex.set(hmac, i);
  });
  if (emailIndex.size === 0 && phoneIndex.size === 0) return [];

  const blockedIds = await getBlockedEitherWayIds(viewerId);
  const phoneWindow = `${PHONE_VERIFICATION_MONTHS} months`;

  const rows = await sql`
    SELECT u.id, u.name, u.avatar_url,
           lower(u.email) AS email_key,
           (u.email_verified_at IS NOT NULL) AS email_ok,
           u.phone_hmac,
           (u.phone_hmac IS NOT NULL
             AND u.phone_verified_at > now() - ${phoneWindow}::interval) AS phone_ok,
           EXISTS (
             SELECT 1 FROM friend_requests r
             WHERE r.requester_id = ${viewerId} AND r.recipient_id = u.id AND r.status = 'pending'
           ) AS outgoing,
           EXISTS (
             SELECT 1 FROM friend_requests r
             WHERE r.requester_id = u.id AND r.recipient_id = ${viewerId} AND r.status = 'pending'
           ) AS incoming
    FROM users u
    WHERE u.discoverable_by_contacts
      AND u.id != ${viewerId}
      AND u.id != ALL(${blockedIds}::text[])
      AND NOT EXISTS (
        SELECT 1 FROM friendships f
        WHERE (f.user_a = u.id AND f.user_b = ${viewerId})
           OR (f.user_a = ${viewerId} AND f.user_b = u.id)
      )
      AND (
        u.friend_requests_open
        OR EXISTS (
          SELECT 1 FROM friend_requests r
          WHERE r.requester_id = u.id AND r.recipient_id = ${viewerId} AND r.status = 'pending'
        )
      )
      AND (
        u.email_verified_at IS NOT NULL
        OR (u.phone_hmac IS NOT NULL
          AND u.phone_verified_at > now() - ${phoneWindow}::interval)
      )
    ORDER BY u.id
    LIMIT ${FINDABLE_SCAN_LIMIT + 1}
  `;

  if (rows.length > FINDABLE_SCAN_LIMIT) {
    // Fixed text, no data. The first 20,000 are still checked.
    console.error(
      "[matchContacts] the findable set has outgrown in-memory matching; move to an indexed lookup",
    );
  }

  const matches: ContactMatch[] = [];
  for (const row of rows.slice(0, FINDABLE_SCAN_LIMIT)) {
    if (matches.length >= limit) break;

    let ref: ContactMatch["ref"] | null = null;
    const byEmail = row.email_ok ? emailIndex.get(String(row.email_key)) : undefined;
    if (byEmail !== undefined) {
      ref = { kind: "email", index: byEmail };
    } else {
      const byPhone =
        row.phone_ok && row.phone_hmac ? phoneIndex.get(String(row.phone_hmac)) : undefined;
      if (byPhone !== undefined) ref = { kind: "phone", index: byPhone };
    }
    if (!ref) continue;

    matches.push({
      id: row.id as string,
      name: row.name as string,
      avatarUrl: (row.avatar_url as string | null) ?? undefined,
      status: row.incoming ? "incoming" : row.outgoing ? "requested" : "none",
      ref,
    });
  }
  return matches;
}

/**
 * People you may know: the empty-box state of the same search, ranked by the
 * relationship part alone. Leaves out anyone you're already friends with or
 * have a request open with either way (both are listed elsewhere on the
 * screen), and anyone not taking requests, since the row's only action is Add.
 *
 * A brand-new account has no friends, comments or plates to go on, so it would
 * get an empty list exactly when it needs one most. The tail is filled with
 * the most active members who are on the public leaderboard — the same people
 * that board already shows to everyone, so it reveals nothing new.
 */
export async function getPeopleYouMayKnow(
  viewerId: string,
  limit = 8,
): Promise<UserSearchResult[]> {
  return rankPeople(viewerId, null, limit);
}

async function rankPeople(
  viewerId: string,
  q: { handle: string; words: string } | null,
  limit: number,
): Promise<UserSearchResult[]> {
  const blockedIds = await getBlockedEitherWayIds(viewerId);
  const searching = q !== null;
  const h = q ? escapeLike(q.handle) : "";
  const w = q ? escapeLike(q.words) : "";
  const len = q ? q.handle.length : 0;
  const first = q ? escapeLike(q.handle[0]) : "";
  const rows = await sql`
    WITH my_friends AS (
      SELECT CASE WHEN user_a = ${viewerId} THEN user_b ELSE user_a END AS id
      FROM friendships
      WHERE user_a = ${viewerId} OR user_b = ${viewerId}
    ),
    mutual AS (
      SELECT CASE WHEN f.user_a = mf.id THEN f.user_b ELSE f.user_a END AS id,
             count(*)::int AS n,
             (array_agg(via.name ORDER BY via.points DESC, via.name))[1:2] AS via_names
      FROM my_friends mf
      JOIN friendships f ON f.user_a = mf.id OR f.user_b = mf.id
      JOIN users via ON via.id = mf.id
      GROUP BY 1
    ),
    touched AS (
      SELECT other AS id, count(*)::int AS n FROM (
        SELECT c.user_id AS other FROM comments c JOIN posts p ON p.id = c.post_id
          WHERE p.user_id = ${viewerId}
        UNION ALL
        SELECT p.user_id FROM comments c JOIN posts p ON p.id = c.post_id
          WHERE c.user_id = ${viewerId}
        UNION ALL
        SELECT p.user_id FROM post_upvotes v JOIN posts p ON p.id = v.post_id
          WHERE v.user_id = ${viewerId}
        UNION ALL
        SELECT h.user_id FROM post_hearts h JOIN posts p ON p.id = h.post_id
          WHERE p.user_id = ${viewerId}
        UNION ALL
        SELECT p.user_id FROM post_hearts h JOIN posts p ON p.id = h.post_id
          WHERE h.user_id = ${viewerId}
      ) t
      GROUP BY other
    ),
    shared_places AS (
      SELECT theirs.user_id AS id, count(DISTINCT theirs.restaurant_id)::int AS n
      FROM posts mine
      JOIN posts theirs ON theirs.restaurant_id = mine.restaurant_id
      WHERE mine.user_id = ${viewerId} AND mine.restaurant_id IS NOT NULL
      GROUP BY theirs.user_id
    ),
    requests AS (
      SELECT recipient_id AS id, 'requested' AS dir FROM friend_requests
        WHERE requester_id = ${viewerId} AND status = 'pending'
      UNION ALL
      SELECT requester_id, 'incoming' FROM friend_requests
        WHERE recipient_id = ${viewerId} AND status = 'pending'
    ),
    candidates AS (
      SELECT u.id, u.name, u.avatar_url, u.points, u.hide_from_leaderboard,
             u.friend_requests_open,
             unaccent(lower(replace(u.name, ' ', ''))) AS handle,
             ' ' || unaccent(lower(u.name)) AS spaced,
             EXISTS (SELECT 1 FROM my_friends mf WHERE mf.id = u.id) AS is_friend,
             (SELECT r.dir FROM requests r WHERE r.id = u.id LIMIT 1) AS request_dir,
             coalesce(m.n, 0) AS mutuals, m.via_names,
             coalesce(t.n, 0) AS touches,
             coalesce(s.n, 0) AS places
      FROM users u
      LEFT JOIN mutual m ON m.id = u.id
      LEFT JOIN touched t ON t.id = u.id
      LEFT JOIN shared_places s ON s.id = u.id
      WHERE u.id != ${viewerId}
        AND u.id != ALL(${blockedIds})
        AND u.discoverable_by_username
    ),
    scored AS (
      SELECT c.*,
        CASE WHEN c.is_friend THEN 200 ELSE 0 END
        + CASE c.request_dir WHEN 'incoming' THEN 90 WHEN 'requested' THEN 60 ELSE 0 END
        + CASE WHEN c.mutuals > 0 THEN 60 + 15 * least(c.mutuals, 5) ELSE 0 END
        + CASE WHEN c.touches > 0 THEN 40 + 8 * least(c.touches, 5) ELSE 0 END
        + CASE WHEN c.places > 0 THEN 15 + 5 * least(c.places, 5) ELSE 0 END
          AS relation,
        CASE
          WHEN NOT ${searching} THEN 0
          WHEN c.handle = ${q?.handle ?? ""} THEN 300
          WHEN c.handle LIKE ${h + "%"} THEN 120
          WHEN c.spaced LIKE ${"% " + w + "%"} THEN 100
          WHEN ${len >= 2} AND c.handle LIKE ${"%" + h + "%"} THEN 40
          -- Typo candidates: scored in TypeScript (\`typoScore\`), because the
          -- typo people actually make is a swap — "crason" — and a swap
          -- shares almost no trigrams with the word it meant. Narrowed here to
          -- names with a word starting on the same letter, which a typo
          -- almost never gets wrong, so this stays a slice of the table.
          WHEN ${len >= 4} AND c.spaced LIKE ${"% " + first + "%"} THEN -2
          ELSE -1
        END AS match
      FROM candidates c
    )
    SELECT id, name, avatar_url, is_friend, request_dir, mutuals, via_names, places,
           relation, match, handle, spaced, points
    FROM scored
    WHERE CASE
      WHEN ${searching} THEN match >= 0 OR match = -2
      ELSE NOT is_friend AND request_dir IS NULL AND friend_requests_open
           AND (relation > 0 OR NOT hide_from_leaderboard)
    END
    ORDER BY relation + match DESC, points DESC, name
    LIMIT ${searching ? 500 : limit}
  `;

  type Row = (typeof rows)[number];
  let ranked: Row[] = rows;
  if (q) {
    const total = (r: Row) => {
      let match = r.match as number;
      if (match === -2) match = typoScore(q.handle, r.spaced as string);
      if (match < 0) return -1;
      // A loose match on a friend still beats a stranger's loose match, but
      // not by the whole friend margin — otherwise every friend whose name
      // merely contains the letters outranks the stranger whose name *starts*
      // with them, which is not who anyone typing "be" is looking for.
      const relation = r.relation as number;
      // Capped too, so a close friend you also comment on and share places
      // with (all of which add up) still can't climb past a prefix match.
      return match >= 100 ? relation + match : Math.min(relation, 240) / 4 + match;
    };
    ranked = rows
      .map((r) => ({ r, score: total(r) }))
      .filter((x) => x.score >= 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          (a.r.name as string).length - (b.r.name as string).length ||
          (a.r.name as string).localeCompare(b.r.name as string),
      )
      .slice(0, limit)
      .map((x) => x.r);
  }

  return ranked.map((r) => {
    const via = (r.via_names as string[] | null) ?? [];
    const reason: PersonReason = r.is_friend
      ? { kind: "friend" }
      : r.request_dir === "incoming"
        ? { kind: "incoming" }
        : r.request_dir === "requested"
          ? { kind: "requested" }
          : (r.mutuals as number) > 0 && via.length > 0
            ? { kind: "mutual", via }
            : (r.places as number) > 0
              ? { kind: "sharedPlaces" }
              : { kind: "none" };
    return {
      id: r.id as string,
      name: r.name as string,
      avatarUrl: (r.avatar_url as string | null) ?? undefined,
      reason,
    };
  });
}

/**
 * How well a typed query matches a name it doesn't literally match, as a
 * match score below every literal tier (substring is 40), or -1.
 *
 * Compares the query to the same-length start of the whole handle and of each
 * word — "crason" against "carson" in "carsonbrassell" — by optimal string
 * alignment distance, which counts a swapped pair as one edit. One edit is
 * allowed from four letters, two from seven; any looser and short queries
 * match half the table.
 */
function typoScore(query: string, spaced: string): number {
  const allowed = query.length >= 7 ? 2 : 1;
  const words = spaced.trim().split(" ");
  // One letter either side of the query's length, so a dropped or doubled
  // letter ("jesica") is compared against the stretch it actually spans.
  const starts = [words.join(""), ...words].flatMap((w) =>
    [-1, 0, 1].map((dl) => w.slice(0, query.length + dl)),
  );
  const best = Math.min(...starts.map((w) => osaDistance(query, w)));
  return best <= allowed ? 30 - 10 * best : -1;
}

function osaDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

// --- Profile favorites -----------------------------------------------------

/**
 * Structured references, not free text — `cuisine` is validated by the
 * caller against `cuisines` from data/restaurants.ts (there's no cuisines
 * table to constrain against here), and `restaurantId` is just stored as
 * given; the profile page resolves it against the static restaurants array
 * the same way findDishId already resolves dish references.
 */
export async function updateFavorites(
  userId: string,
  data: { cuisine?: string | null; restaurantId?: string | null }
): Promise<void> {
  if (data.cuisine !== undefined) {
    await sql`UPDATE users SET favorite_cuisine = ${data.cuisine} WHERE id = ${userId}`;
  }
  if (data.restaurantId !== undefined) {
    await sql`UPDATE users SET favorite_restaurant_id = ${data.restaurantId} WHERE id = ${userId}`;
  }
}

export async function updatePhotoSharing(userId: string, enabled: boolean): Promise<void> {
  await sql`UPDATE users SET share_photos_publicly = ${enabled} WHERE id = ${userId}`;
}

/**
 * Records that the first-post photo notice has been shown.
 *
 * One-way on purpose, and one-way *here* rather than at the route: there is no
 * caller that wants to un-tell somebody something, and a settable boolean would
 * let a replayed request put the notice back in front of a user who has already
 * answered it. The route passes no value.
 */
export async function markPhotoNoticeSeen(userId: string): Promise<void> {
  await sql`UPDATE users SET photo_notice_seen = true WHERE id = ${userId}`;
}

/**
 * Records whether the first-run coach tour has run. Two-way, unlike the photo
 * notice: clearing it is how the tour is put back in front of somebody on
 * purpose — a "show me again" control, or a re-arm on a dev box.
 */
export async function setTourSeen(userId: string, seen: boolean): Promise<void> {
  await sql`UPDATE users SET tour_seen = ${seen} WHERE id = ${userId}`;
}

/**
 * The four privacy switches, written one column at a time so a caller can
 * send one without having to know or resend the others — the same shape
 * `updateFavorites` uses, and the reason both take partials.
 *
 * `discoverableByContacts` also writes the consent record. Either answer
 * stamps `contacts_choice_answered_at` (which retires the one-time question
 * for good) and the time of that particular answer. None of the three
 * timestamps is ever set back to NULL: "asked, and said no" has to stay
 * distinguishable from "never asked". This function is the only writer of
 * the column, and the only caller is the settings route acting on a value
 * the person sent — nothing turns it on as a side effect.
 */
export async function updatePrivacySettings(
  userId: string,
  data: {
    hideFromLeaderboard?: boolean;
    discoverableByUsername?: boolean;
    friendRequestsOpen?: boolean;
    discoverableByContacts?: boolean;
  }
): Promise<void> {
  if (data.discoverableByContacts === true) {
    await sql`
      UPDATE users
      SET discoverable_by_contacts = true,
          contacts_choice_answered_at = now(),
          contacts_choice_on_at = now()
      WHERE id = ${userId}
    `;
  } else if (data.discoverableByContacts === false) {
    await sql`
      UPDATE users
      SET discoverable_by_contacts = false,
          contacts_choice_answered_at = now(),
          contacts_choice_off_at = now()
      WHERE id = ${userId}
    `;
  }
  if (data.hideFromLeaderboard !== undefined) {
    await sql`UPDATE users SET hide_from_leaderboard = ${data.hideFromLeaderboard} WHERE id = ${userId}`;
  }
  if (data.discoverableByUsername !== undefined) {
    await sql`UPDATE users SET discoverable_by_username = ${data.discoverableByUsername} WHERE id = ${userId}`;
  }
  if (data.friendRequestsOpen !== undefined) {
    await sql`UPDATE users SET friend_requests_open = ${data.friendRequestsOpen} WHERE id = ${userId}`;
  }
}

/**
 * Rename. The uniqueness check belongs to the caller — the route does it
 * against `getUserByName` so it can say "that username is taken" rather than
 * surface a constraint violation — but `idx_users_name_unique` is what
 * actually holds the line if two renames race.
 *
 * Nothing else has to change: posts, comments and the leaderboard all join
 * `users` for the display name rather than copying it, and a handle is derived
 * from the current name at render time. The one thing that does *not* follow
 * the rename is history someone else already read.
 */
export async function updateUserName(userId: string, name: string): Promise<void> {
  await sql`UPDATE users SET name = ${name} WHERE id = ${userId}`;
}

/** The free-form Name (not the @username). Caller has validated it. */
export async function updateUserDisplayName(userId: string, displayName: string): Promise<void> {
  await sql`UPDATE users SET display_name = ${displayName} WHERE id = ${userId}`;
}

/** Caller hashes. This never sees a plaintext password and must not start. */
export async function updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
  await sql`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${userId}`;
}

/**
 * Leaves the account with no password (NULL), so only a connected Apple or
 * Google sign-in opens it until the owner adds one. Used when a provider
 * proves the inbox of an account whose address was never confirmed — see
 * `connectByVerifiedEmail` in lib/oauth/complete.ts — because whoever chose
 * that password may not own the inbox.
 */
export async function clearPasswordHash(userId: string): Promise<void> {
  await sql`UPDATE users SET password_hash = NULL WHERE id = ${userId}`;
}

/* --- Email verification ----------------------------------------------------
 *
 * The rule these functions exist to hold: **`users.email` changes in exactly
 * one place**, `confirmEmail`, and only with a token in hand. Everything else
 * here either parks an address in `pending_email` (which authenticates
 * nothing) or reads a token. A second writer would quietly undo the guarantee.
 */

/** Parks an address as "asked for, not proved". Pass null to withdraw it. */
export async function setPendingEmail(userId: string, email: string | null): Promise<void> {
  await sql`UPDATE users SET pending_email = ${email} WHERE id = ${userId}`;
}

export async function createEmailVerification(data: {
  tokenHash: string;
  userId: string;
  email: string;
  expiresAt: Date;
}): Promise<void> {
  await sql`
    INSERT INTO email_verifications (token_hash, user_id, email, expires_at)
    VALUES (${data.tokenHash}, ${data.userId}, ${data.email}, ${data.expiresAt.toISOString()})
  `;
}

export type EmailVerification = {
  userId: string;
  /** The address this token proves — snapshotted, so a later edit can't retarget it. */
  email: string;
  expiresAt: string;
};

export async function getEmailVerification(tokenHash: string): Promise<EmailVerification | null> {
  const rows = await sql`
    SELECT user_id, email, expires_at FROM email_verifications WHERE token_hash = ${tokenHash}
  `;
  const row = rows[0];
  if (!row) return null;
  return { userId: row.user_id, email: row.email, expiresAt: row.expires_at };
}

/** Spend or discard one token. Redeeming clears the rest — see `confirmEmail`. */
export async function deleteEmailVerification(tokenHash: string): Promise<void> {
  await sql`DELETE FROM email_verifications WHERE token_hash = ${tokenHash}`;
}

/** Withdraw every outstanding link for this user — what "cancel" has to mean. */
export async function deleteEmailVerificationsForUser(userId: string): Promise<void> {
  await sql`DELETE FROM email_verifications WHERE user_id = ${userId}`;
}

/**
 * Stamp the current address as proved, without changing it.
 *
 * `confirmEmail` is the only writer of `users.email`; this is the one place
 * that can raise the verified flag on its own, and it exists for the password
 * reset — reading a link sent to an address is the same proof a verification
 * link asks for, so demanding a second one afterwards would be theatre.
 */
export async function markEmailVerified(userId: string): Promise<void> {
  await sql`UPDATE users SET email_verified_at = now() WHERE id = ${userId} AND email_verified_at IS NULL`;
}

/* --- Password resets -------------------------------------------------------
 *
 * Deliberately thin, and deliberately separate from the verification helpers
 * above: a reset token names an account and nothing else. It cannot carry an
 * address, so it can never move one.
 */

export async function createPasswordReset(data: {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
}): Promise<void> {
  await sql`
    INSERT INTO password_resets (token_hash, user_id, expires_at)
    VALUES (${data.tokenHash}, ${data.userId}, ${data.expiresAt.toISOString()})
  `;
}

export async function getPasswordReset(
  tokenHash: string
): Promise<{ userId: string; expiresAt: string } | null> {
  const rows = await sql`
    SELECT user_id, expires_at FROM password_resets WHERE token_hash = ${tokenHash}
  `;
  const row = rows[0];
  return row ? { userId: row.user_id, expiresAt: row.expires_at } : null;
}

export async function deletePasswordReset(tokenHash: string): Promise<void> {
  await sql`DELETE FROM password_resets WHERE token_hash = ${tokenHash}`;
}

/** Every outstanding reset for this account — spent on success, so a second
    link sitting in the inbox can't rewrite the password again later. */
export async function deletePasswordResetsForUser(userId: string): Promise<void> {
  await sql`DELETE FROM password_resets WHERE user_id = ${userId}`;
}

export async function getLastPasswordResetSentAt(userId: string): Promise<string | null> {
  const rows = await sql`
    SELECT created_at FROM password_resets
    WHERE user_id = ${userId}
    ORDER BY created_at DESC
    LIMIT 1
  `;
  return rows[0]?.created_at ?? null;
}

/** When this user last asked for a link, for the resend throttle. */
export async function getLastEmailVerificationSentAt(userId: string): Promise<string | null> {
  const rows = await sql`
    SELECT created_at FROM email_verifications
    WHERE user_id = ${userId}
    ORDER BY created_at DESC
    LIMIT 1
  `;
  return rows[0]?.created_at ?? null;
}

/**
 * Redeem: the address on the token becomes the account's, proved, and every
 * outstanding token for this user dies with it.
 *
 * The `WHERE NOT EXISTS` is the race guard. Two people can both start a change
 * to the same address, and both links are valid until one is clicked — so the
 * claim has to be re-checked at the moment of the write, not at the moment the
 * mail was sent. The UPDATE touching no rows is how the caller learns it lost.
 *
 * Deleting the user's other tokens is deliberate: after a successful change,
 * a link sitting in the old inbox must not still be able to move the account.
 */
export async function confirmEmail(userId: string, email: string): Promise<boolean> {
  const rows = await sql`
    UPDATE users SET email = ${email}, email_verified_at = now(), pending_email = NULL
    WHERE id = ${userId}
      AND NOT EXISTS (
        SELECT 1 FROM users other WHERE lower(other.email) = lower(${email}) AND other.id <> ${userId}
      )
    RETURNING id
  `;
  if (!rows[0]) return false;
  await sql`DELETE FROM email_verifications WHERE user_id = ${userId}`;
  return true;
}

/**
 * Ends every session except the one making the request, which is what "log out
 * everywhere else" has to mean — logging *this* device out too would answer a
 * request about other devices by signing you out of the one in your hand.
 *
 * Returns how many were ended, because "0 other devices" and "3 other devices"
 * deserve different sentences, and the caller can't count them afterwards.
 *
 * Compares against the hash of `keepToken`, since that's what's stored now;
 * the raw value is kept in the exclusion too so a caller mid-upgrade (a
 * legacy row that `getSessionUser` hasn't rewritten yet) never ends its own
 * session by matching neither form.
 */
export async function deleteOtherSessions(userId: string, keepToken: string): Promise<number> {
  const rows = await sql`
    DELETE FROM sessions
    WHERE user_id = ${userId} AND token <> ${hashToken(keepToken)}
    RETURNING token
  `;
  return rows.length;
}

/**
 * Everything this account has written, as plain data.
 *
 * The rule for what goes in: things *you* produced or chose. Your posts, your
 * comments, your saves, your points, who you're friends with. What stays out is
 * anything that would use your export to leak somebody else — the same line
 * `getActivityForAuthor` draws. Hearts you *received* are already author-only
 * and stay that way here; upvotes you received are counted, never named, which
 * is the standing rule everywhere in this app. Other people's comments on your
 * posts are theirs, not yours, so they are counted rather than reproduced.
 *
 * No password hash, obviously, and no session tokens: an export lands in a
 * downloads folder and gets emailed around, and neither of those should travel.
 */
export async function exportUserData(userId: string): Promise<Record<string, unknown>> {
  // The contacts switch, when each answer was last given, and what is on file
  // about a phone (last four digits and when it was confirmed — never the
  // keyed hash, which is ours, not theirs). Read separately and allowed to be
  // missing, so an export still works if this code runs before the migration
  // that adds the columns. Only "no such column" is swallowed.
  let contacts: Record<string, unknown> = {};
  try {
    const rows = await sql`
      SELECT discoverable_by_contacts, contacts_choice_on_at, contacts_choice_off_at,
             phone_last4, phone_verified_at
      FROM users WHERE id = ${userId}
    `;
    contacts = rows[0] ?? {};
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== "42703") throw error;
  }

  const [user, posts, comments, saves, points, friends] = await Promise.all([
    sql`SELECT id, name, email, points, avatar_url, share_photos_publicly,
               favorite_cuisine, favorite_restaurant_id, agreed_to_terms_at,
               hide_from_leaderboard, discoverable_by_username, friend_requests_open
        FROM users WHERE id = ${userId}`,
    sql`SELECT p.id, p.text, p.restaurant, p.restaurant_id, p.dish_name, p.price,
               p.rating, p.rating_kind, p.location_label, p.tags, p.amenities, p.vibe,
               p.photos_public, p.created_at,
               ((SELECT count(*) FROM post_upvotes v WHERE v.post_id = p.id) + p.upvote_boost)::int AS upvotes,
               (SELECT count(*) FROM comments c WHERE c.post_id = p.id)::int AS comment_count
        FROM posts p WHERE p.user_id = ${userId} AND p.meal_id IS NULL ORDER BY p.created_at ASC`,
    sql`SELECT id, post_id, text, created_at FROM comments
        WHERE user_id = ${userId} ORDER BY created_at ASC`,
    sql`SELECT post_id FROM post_saves WHERE user_id = ${userId}`,
    sql`SELECT amount, reason, created_at FROM point_events
        WHERE user_id = ${userId} ORDER BY created_at ASC`,
    sql`SELECT u.name, f.created_at
        FROM friendships f
        JOIN users u ON u.id = CASE WHEN f.user_a = ${userId} THEN f.user_b ELSE f.user_a END
        WHERE f.user_a = ${userId} OR f.user_b = ${userId}
        ORDER BY f.created_at ASC`,
  ]);

  return {
    exportedAt: new Date().toISOString(),
    account: user[0] ? { ...user[0], ...contacts } : null,
    posts,
    comments,
    savedPostIds: saves.map((r) => r.post_id),
    pointHistory: points,
    friends,
    // Photos are deliberately absent. They live as data URLs on the post rows
    // and would multiply the file size by an order of magnitude for something
    // the person already has in their camera roll.
    note: "Photos are not included. Posts older than the feed window are — nothing here is ever deleted.",
    contactsNote: "Contacts you checked are not included because they are never stored.",
  };
}

export type PublicProfile = {
  id: string;
  /** The unique @username. */
  name: string;
  /** The Name for the profile header: display_name, else the username. */
  displayName: string;
  avatarUrl?: string;
  points: number;
  favoriteCuisine?: string;
  favoriteRestaurantId?: string;
};

// --- Plate scores ----------------------------------------------------------
//
// Every plate average below is weighted twice over, and the two weights answer
// different questions. `plateScore.ts` weights a *dish* by how many ratings
// stand behind it — how well attested it is. The three queries here weight each
// individual *rating* by the rank its author has earned, off the ladder in
// `lib/ranks.ts`. A person who has been rating plates in this city for a year
// leans on a disagreement harder than an account opened this morning, and that
// happens inside the group average, before the confidence damping ever sees it.
//
// Both are narrow on purpose and neither can run away with a score. See the
// docstring at the top of `plateScore.ts`, which is where the whole model is
// written down.

/**
 * One row per distinct plate someone has rated at a restaurant.
 *
 * Grouped on a normalised dish name (`lower(trim(...))`) so "Al Pastor" and
 * "al pastor" are one plate rather than two thinly-rated ones — the composer
 * picks off a menu, but free-typed and legacy rows exist and two spellings of
 * the same dish would each get its own confidence weight.
 *
 * A rated post with no dish name falls into a single empty-key bucket rather
 * than being dropped: it is still somebody's rating of something they ate
 * there, and dropping it would quietly shrink the sample.
 *
 * Takes the table alias because the same expression has to be written two
 * ways: the aggregates below select `FROM posts` directly, while `POST_SELECT`
 * aliases it `p`. One function rather than a second string literal — this
 * normalisation already has a twin in `lib/dishRatingKey.ts` that must match
 * it, and a third copy is one more thing to drift.
 */
function plateGroupOn(alias: string): string {
  return `lower(trim(coalesce(${alias}.dish_name, '')))`;
}

const PLATE_GROUP = plateGroupOn("posts");

/**
 * The rank ladder from `lib/ranks.ts`, compiled down to a SQL `CASE` over the
 * rating author's lifetime points.
 *
 * It is generated rather than written out because the alternative is a second
 * copy of 4000/1200/400/100/10 living in a string, and two copies of a
 * threshold table drift the first time somebody decides Critic starts at 1,500.
 * The badge on a profile and the pull that person's rating carries have to come
 * from the same row or the product is quietly lying in one of the two places.
 * `RANKS` stays the only place those numbers exist.
 *
 * Every value spliced in is a number off our own constant table — nothing here
 * has ever touched a request — but it is coerced with `Number()` on the way
 * into the string anyway, so that even a future `RANKS` populated from
 * somewhere less trustworthy cannot turn this into an injection site. The arms
 * are emitted descending because a `CASE` returns on its first match, which is
 * what makes "at least this many points" work without an upper bound on each
 * arm; the lowest rung is the `ELSE` for the same reason.
 *
 * A missing author — the LEFT JOIN found nothing — is Regular's neutral 1.0,
 * never a drop. See the note on the joins below for why that matters.
 */
const RATER_WEIGHT = (() => {
  const neutral = rankByKey("regular").weight;
  const descending = [...RANKS].sort((a, b) => b.minPoints - a.minPoints);
  const floor = descending[descending.length - 1];
  const arms = descending
    .slice(0, -1)
    .map((rank) => `WHEN users.points >= ${Number(rank.minPoints)} THEN ${Number(rank.weight)}`)
    .join(" ");
  return `CASE WHEN users.points IS NULL THEN ${Number(neutral)} ${arms} ELSE ${Number(floor.weight)} END`;
})();

/**
 * One plate's average, with each rating pulling as hard as its author's rank.
 *
 * `NULLIF` guards a zero denominator that today's ladder cannot produce — every
 * weight in `RANKS` is positive, so any group with a row in it sums above zero.
 * It is here because it costs nothing and a division-by-zero raised inside a
 * page render is a 500 with a stack trace where a restaurant should be. It is
 * a guard, not a feature: a rung weighted 0 would still need handling in
 * `plateScore`, which has no null branch and would carry the NaN through.
 * Adding a zero weight to `RANKS` means going there first.
 *
 * The outer parentheses are load-bearing. Every call site casts this with
 * `::float`, and `::` binds tighter than `/` — unparenthesised, the cast lands
 * on the divisor alone and turns an exact `numeric` division into a float8 one.
 * `rating` is `numeric(5,1)`, so that was visible: a plate averaging exactly 58
 * came back as 57.99999999999999. Everything downstream rounds, so it never
 * reached a reader, but a score that is off in the sixteenth digit for no
 * reason is the kind of thing someone eventually spends an afternoon on.
 */
const PLATE_AVERAGE = `(SUM(rating * (${RATER_WEIGHT})) / NULLIF(SUM(${RATER_WEIGHT}), 0))`;

/**
 * What this restaurant's plates add up to — the only restaurant-level rating in
 * the product. See src/lib/plateScore.ts for the weighting and for why a
 * thinly-rated restaurant gets a null percent rather than a confident-looking
 * number off two ratings.
 *
 * The join is LEFT and not INNER, and the difference is a silent one. A rated
 * post whose author row has gone missing is still somebody's rating of
 * something they ate; an INNER join would drop it out of the sample entirely,
 * changing the count as well as the average, and nothing would ever say so.
 * It counts, at Regular's neutral 1.0 — the same reasoning as the empty-key
 * bucket in `PLATE_GROUP` above.
 *
 * `ratings` stays `count(*)`, the raw headcount, and that is not an oversight.
 * It is the number `plateScore` damps with `CONFIDENCE_K` and tests against
 * `MIN_RATED_DISHES` / `MIN_TOTAL_RATINGS`, and every one of those means "how
 * many people actually rated this", never "how much weight accumulated". Let
 * the weighted sum become the count and three Newcomers stop clearing a floor
 * of three — the restaurant goes back to "No plates rated yet" because of who
 * rated it, which is a different and much worse product than this one.
 */
export async function getRestaurantPlateScore(restaurantId: string): Promise<PlateScore> {
  const rows = await sql`
    SELECT ${sql.unsafe(PLATE_AVERAGE)}::float AS average, count(*)::int AS ratings
    FROM posts
    LEFT JOIN users ON users.id = posts.user_id
    WHERE restaurant_id = ${restaurantId}
      AND rating_kind = 'dish'
      AND rating IS NOT NULL
    GROUP BY ${sql.unsafe(PLATE_GROUP)}
  `;
  return plateScore(rows.map(toRatedDish));
}

/**
 * The same score for every restaurant at once, keyed by id.
 *
 * Discover needs all of them before it can order the grid, evaluate "Top rated"
 * or print a facet count, exactly as with the aspect tallies below — and for the
 * same reason this is one grouped aggregate rather than a request per card.
 *
 * Restaurants nobody has rated a plate at are absent rather than present with a
 * zeroed score; `plateScore([])` is what a caller should show for them, and a
 * missing key and an empty list mean the same thing to it.
 */
export async function getAllRestaurantPlateScores(): Promise<Record<string, PlateScore>> {
  const rows = await sql`
    SELECT restaurant_id,
           ${sql.unsafe(PLATE_AVERAGE)}::float AS average,
           count(*)::int AS ratings
    FROM posts
    LEFT JOIN users ON users.id = posts.user_id
    WHERE rating_kind = 'dish'
      AND rating IS NOT NULL
      AND restaurant_id IS NOT NULL
    GROUP BY restaurant_id, ${sql.unsafe(PLATE_GROUP)}
  `;

  const byRestaurant = new Map<string, RatedDish[]>();
  for (const row of rows) {
    const id = row.restaurant_id as string;
    const list = byRestaurant.get(id);
    if (list) list.push(toRatedDish(row));
    else byRestaurant.set(id, [toRatedDish(row)]);
  }

  const scores: Record<string, PlateScore> = {};
  for (const [id, dishes] of byRestaurant) scores[id] = plateScore(dishes);
  return scores;
}

function toRatedDish(row: Record<string, unknown>): RatedDish {
  return { average: row.average as number, ratings: row.ratings as number };
}

/**
 * Each plate's own rating at one restaurant, keyed by its normalised name.
 *
 * The same grouping the plate score is built from (`PLATE_GROUP`), returned per
 * dish instead of folded together — so the menu can print the number a plate
 * earned and the header's percent is visibly the average of exactly these.
 * A caller matches a menu row by `dishRatingKey(dish.name)`.
 *
 * `name` is the spelling the most recent rater used, because the key is
 * lowercased and a rated plate is not always on the menu — the composer takes
 * the dish name as free text, and a plate the menu extraction never saw still
 * has to print under a name someone wrote (`platesWithStats`).
 *
 * This is distinct from `dishes.yes_votes`/`no_votes`, the older "would you eat
 * this?" tally that `dishStats` reads. Both render as a percent, and that is a
 * known problem: they answer different questions from different inputs. Ratings
 * win where a plate has them — see the note in RestaurantDetail.
 */
export async function getDishRatingsForRestaurant(
  restaurantId: string,
): Promise<Record<string, RatedPlate>> {
  const rows = await sql`
    SELECT ${sql.unsafe(PLATE_GROUP)} AS dish_key,
           ${sql.unsafe(PLATE_AVERAGE)}::float AS average,
           count(*)::int AS ratings,
           (array_agg(trim(posts.dish_name) ORDER BY posts.created_at DESC))[1] AS name
    FROM posts
    LEFT JOIN users ON users.id = posts.user_id
    WHERE restaurant_id = ${restaurantId}
      AND rating_kind = 'dish'
      AND rating IS NOT NULL
      AND dish_name IS NOT NULL
    GROUP BY ${sql.unsafe(PLATE_GROUP)}
  `;

  const byDish: Record<string, RatedPlate> = {};
  for (const row of rows) {
    byDish[row.dish_key as string] = { ...toRatedDish(row), name: row.name as string };
  }
  return byDish;
}

/**
 * A photo OF a plate: the public photo on a post that names that plate at that restaurant.
 *
 * Discover's plate cards (the recommended row, the flavor row) show a dish, so the picture has to be of that dish,
 * never the restaurant's cover. Public means the post's `photos_public` snapshot is true (a private photo is
 * never read here), and displayable means our own storage, the same filter every other surface applies. The plate
 * is matched by `nameKey` (letters and digits only), so "Pad Kra Pao" and "pad kra-pao" are one plate. Newest
 * post wins. Keyed `"<restaurantId>|<nameKey>"`.
 */
export async function getPlatePhotos(restaurantIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (restaurantIds.length === 0) return out;
  const rows = await sql`
    SELECT restaurant_id, dish_name, media->0->>'url' AS url
    FROM posts
    WHERE restaurant_id = ANY(${[...new Set(restaurantIds)]})
      AND photos_public
      AND dish_name IS NOT NULL
      AND jsonb_typeof(media) = 'array' AND jsonb_array_length(media) > 0
    ORDER BY created_at DESC
  `;
  for (const row of rows) {
    const url = row.url as string | null;
    if (!url || !isStoredPhotoUrl(url)) continue;
    const key = `${row.restaurant_id as string}|${nameKey(row.dish_name as string)}`;
    if (!out.has(key)) out.set(key, url);
  }
  return out;
}

/**
 * The best-rated plates in the app, for Discover's "What we recommend".
 *
 * Every plate is the same grouping `getDishRatingsForRestaurant` uses
 * (`PLATE_GROUP`, rank-weighted `PLATE_AVERAGE`), taken across all restaurants
 * instead of one, so a plate's number here is the number its own page shows.
 * `minRatings` is the floor: a plate with one rating is one person's opinion,
 * and a recommendation rail is the last place to print it as a verdict. Listed
 * restaurants only, so a closed or held place never gets recommended.
 *
 * Ordered by the weighted average, then by how many ratings stand behind it. One plate per restaurant (its
 * best), and one per brand, so a place with a pile of posts takes one slot, not the row.
 */
export async function getTopPlates(
  minRatings: number,
  limit: number,
  market: Market = DEFAULT_MARKET,
): Promise<{ restaurantId: string; dishName: string; average: number; ratings: number; photo: string | null }[]> {
  /* Read well past `limit`: the same restaurant can own many of the best plates (one place with a pile of
     posts), and the list is cut to ONE plate per restaurant, and per brand, below. */
  const rows = await sql`
    SELECT posts.restaurant_id AS restaurant_id,
           ${sql.unsafe(PLATE_AVERAGE)}::float AS average,
           count(*)::int AS ratings,
           (array_agg(trim(posts.dish_name) ORDER BY posts.created_at DESC))[1] AS name
    FROM posts
    LEFT JOIN users ON users.id = posts.user_id
    WHERE posts.restaurant_id IN (SELECT id FROM restaurants WHERE listed AND market = ${market} AND hold_reason IS NULL)
      AND posts.rating_kind = 'dish'
      AND posts.rating IS NOT NULL
      AND posts.dish_name IS NOT NULL
    GROUP BY posts.restaurant_id, ${sql.unsafe(PLATE_GROUP)}
    HAVING count(*) >= ${minRatings}
    ORDER BY average DESC, ratings DESC
    LIMIT ${limit * 10}
  `;
  const ids = [...new Set(rows.map((row) => row.restaurant_id as string))];
  const named = ids.length
    ? await sql`SELECT id, name, neighborhood FROM restaurants WHERE id = ANY(${ids})`
    : [];
  const brandById = new Map(
    named.map((n) => [n.id as string, brandKey(n.name as string, [n.neighborhood as string | null]) || (n.id as string)]),
  );
  const seen = new Set<string>();
  const out: { restaurantId: string; dishName: string; average: number; ratings: number; photo: string | null }[] = [];
  for (const row of rows) {
    const id = row.restaurant_id as string;
    const brand = brandById.get(id) ?? id;
    if (seen.has(id) || seen.has(brand)) continue;
    seen.add(id);
    seen.add(brand);
    out.push({ restaurantId: id, dishName: row.name as string, average: row.average as number, ratings: row.ratings as number, photo: null });
    if (out.length >= limit) break;
  }
  /* The card's picture is that plate's own public post photo, or none (the client draws the grey block). */
  const photos = await getPlatePhotos(out.map((x) => x.restaurantId));
  for (const x of out) x.photo = photos.get(`${x.restaurantId}|${nameKey(x.dishName)}`) ?? null;
  return out;
}

/**
 * The single best-rated plate at each of these restaurants, whatever its rating count (one rating is enough
 * here: these are hand-picked places, so the floor `getTopPlates` applies to a ranking does not apply), with its
 * own photo if it has a public one. A restaurant with no rated plate is simply absent from the result.
 */
export async function getBestPlatesFor(
  restaurantIds: readonly string[],
): Promise<Map<string, { dishName: string; average: number; ratings: number; photo: string | null }>> {
  const out = new Map<string, { dishName: string; average: number; ratings: number; photo: string | null }>();
  if (restaurantIds.length === 0) return out;
  const rows = await sql`
    SELECT posts.restaurant_id AS restaurant_id,
           ${sql.unsafe(PLATE_AVERAGE)}::float AS average,
           count(*)::int AS ratings,
           (array_agg(trim(posts.dish_name) ORDER BY posts.created_at DESC))[1] AS name
    FROM posts
    LEFT JOIN users ON users.id = posts.user_id
    WHERE posts.restaurant_id = ANY(${[...restaurantIds]})
      AND posts.rating_kind = 'dish'
      AND posts.rating IS NOT NULL
      AND posts.dish_name IS NOT NULL
    GROUP BY posts.restaurant_id, ${sql.unsafe(PLATE_GROUP)}
    ORDER BY average DESC, ratings DESC
  `;
  for (const row of rows) {
    const id = row.restaurant_id as string;
    if (out.has(id)) continue;
    out.set(id, { dishName: row.name as string, average: row.average as number, ratings: row.ratings as number, photo: null });
  }
  const photos = await getPlatePhotos([...out.keys()]);
  for (const [id, x] of out) x.photo = photos.get(`${id}|${nameKey(x.dishName)}`) ?? null;
  return out;
}

/**
 * Enough to read the room about one plate. A dish is a much narrower subject
 * than a restaurant, so this is a ceiling that is rarely reached rather than a
 * page size — the sheet has no "load more" because there is nothing to load.
 */
const DISH_POSTS_LIMIT = 40;

/**
 * Every post about one plate at one restaurant, newest first.
 *
 * The same normalised name the ratings are grouped under (`plateGroupOn`), so
 * the list underneath a dish's percent is exactly the posts that percent was
 * computed from — two spellings of "Al Pastor" are one plate here for the same
 * reason they are one plate there. `dishRatingKey` normalises the parameter
 * side; the two must agree or a dish with ratings shows an empty list.
 *
 * Unrated posts that name the dish are included. `rating IS NOT NULL` belongs
 * on the aggregates — a number nobody entered cannot be averaged — but this is
 * a *reading* surface, and "I got the al pastor, skip the salsa verde" is
 * exactly what someone tapping a dish came for.
 *
 * **Not windowed.** Like `getPosts`, and for the reason in the note on
 * `FEED_WINDOW_DAYS`: freshness is a question the feeds ask, and a plate's
 * write-up is worth reading long after it would have scrolled off Discover.
 *
 * Photo privacy is enforced here rather than left to the client, the same way
 * `getDiscoverFeed` does it — a restaurant page is public, so a post whose
 * author never opted into public photos has its media stripped before the row
 * becomes a response.
 */
export async function getDishPosts(
  restaurantId: string,
  dishName: string,
  viewerId: string | null = null,
  limit = DISH_POSTS_LIMIT,
): Promise<Post[]> {
  // The empty key is a real bucket in the aggregates — every rated post that
  // named no dish. It is not a dish, so it can never be what was tapped.
  const key = dishRatingKey(dishName);
  if (!key) return [];

  const [blockedIds, branchIds] = await Promise.all([
    viewerId ? getBlockedEitherWayIds(viewerId) : [],
    getReviewedBranchIds(restaurantId),
  ]);
  const rows = await sql`
    ${sql.unsafe(POST_SELECT)}
    WHERE p.restaurant_id = ANY(${branchIds})
      AND p.dish_name IS NOT NULL
      AND ${sql.unsafe(plateGroupOn("p"))} = ${key}
      AND p.user_id != ALL(${blockedIds})
    ORDER BY p.created_at DESC
    LIMIT ${limit}
  `;
  const posts = await hydratePosts(rows, viewerId);
  return posts.map((post) => ({ ...post, media: post.photosPublic ? post.media : [] }));
}

// --- Per-aspect verdicts ---------------------------------------------------

export type RestaurantAspectTally = {
  /**
   * The restaurant's sourced rating on 1-5 — the base every category is spaced
   * around (`aspectScores`), and the only outside number in that model.
   *
   * Not the plate score, on purpose: a category is a claim about the place, the
   * plate score is a claim about its food, and anchoring categories to it made
   * them move whenever the menu did.
   */
  base: number;
  /** How many rated reviews the votes could have come from. */
  reviewCount: number;
  /** praised / faulted counts, keyed by aspect. Aspects nobody voted on are absent. */
  votes: Record<string, { praised: number; faulted: number }>;
};

/**
 * Aspect votes are read from **every** rated post, whatever its `rating_kind`.
 *
 * A vote is a claim about the place — "the drinks are what this bar is for" —
 * and which instrument the review that carried it happened to use says nothing
 * about that. Scoping these to `'dish'` when the star review was retired hid
 * every vote written before the change, which is most of them; the taps are
 * identical either way, so the kind of the host post is not a reason to discard
 * one.
 */
const VOTE_SOURCE_POSTS = `p.rating IS NOT NULL`;

/**
 * Everything src/lib/aspectScores.ts needs to score one restaurant: its own
 * average rating, how many reviews that came from, and the signed aspect
 * tallies.
 *
 * New taps ride along on a plate review — you were at the place to eat the
 * plate — but the read spans every rated post; see `VOTE_SOURCE_POSTS`.
 */
export async function getRestaurantAspectTally(
  restaurantId: string,
): Promise<RestaurantAspectTally> {
  const [voteRows, sourceRows, baseRows] = await Promise.all([
    sql`
      SELECT v.aspect,
             count(*) FILTER (WHERE v.sentiment = 'praise')::int AS praised,
             count(*) FILTER (WHERE v.sentiment = 'fault')::int   AS faulted
      FROM post_aspect_votes v
      JOIN posts p ON p.id = v.post_id
      WHERE p.restaurant_id = ${restaurantId}
        AND ${sql.unsafe(VOTE_SOURCE_POSTS)}
      GROUP BY v.aspect
    `,
    // The denominator `net` is taken over: how many rated reviews existed to
    // vote, not how many did. A category praised by 3 of 40 is a much weaker
    // claim than 3 of 4, and only this count can tell them apart.
    sql`
      SELECT count(*)::int AS n
      FROM posts p
      WHERE p.restaurant_id = ${restaurantId}
        AND ${sql.unsafe(VOTE_SOURCE_POSTS)}
    `,
    sql`SELECT rating FROM restaurants WHERE id = ${restaurantId}`,
  ]);

  const votes: Record<string, { praised: number; faulted: number }> = {};
  for (const row of voteRows) {
    votes[row.aspect as string] = {
      praised: row.praised as number,
      faulted: row.faulted as number,
    };
  }

  return {
    base: Number(baseRows[0]?.rating ?? 0),
    reviewCount: sourceRows[0]?.n ?? 0,
    votes,
  };
}

/**
 * The same tally as above, for every restaurant at once, keyed by id.
 *
 * Discover's "Rated well for" filter needs all 36 before it can decide which
 * cards to show or print a single facet count, and 36 round trips to do it
 * would be absurd — this is the same two aggregates grouped by restaurant
 * instead of filtered to one.
 *
 * Restaurants nobody has reviewed are simply absent from the result rather
 * than present with zeroes; a caller filtering on an aspect wants "no signal"
 * and "no match" to look the same from the outside, and aspectScores already
 * reports a 0-review tally as an honest null.
 */
export async function getAllRestaurantAspectTallies(): Promise<
  Record<string, RestaurantAspectTally>
> {
  const [voteRows, sourceRows] = await Promise.all([
    sql`
      SELECT p.restaurant_id,
             v.aspect,
             count(*) FILTER (WHERE v.sentiment = 'praise')::int AS praised,
             count(*) FILTER (WHERE v.sentiment = 'fault')::int   AS faulted
      FROM post_aspect_votes v
      JOIN posts p ON p.id = v.post_id
      WHERE ${sql.unsafe(VOTE_SOURCE_POSTS)}
        AND p.restaurant_id IS NOT NULL
      GROUP BY p.restaurant_id, v.aspect
    `,
    // The sourced rating plus how many rated reviews the votes could have come
    // from. Every restaurant is listed, including those with none, so a tally
    // exists for any restaurant a vote row might point at.
    sql`
      SELECT r.id, r.rating, count(p.id)::int AS review_count
      FROM restaurants r
      LEFT JOIN posts p
        ON p.restaurant_id = r.id AND p.rating IS NOT NULL
      WHERE r.listed
      GROUP BY r.id, r.rating
    `,
  ]);

  const tallies: Record<string, RestaurantAspectTally> = {};
  for (const row of sourceRows) {
    const id = row.id as string;
    tallies[id] = {
      base: Number(row.rating ?? 0),
      reviewCount: row.review_count as number,
      votes: {},
    };
  }

  // A vote row whose restaurant isn't in the corpus (an id rewritten by a data
  // refresh — `posts.restaurant_id` is a soft reference) is skipped rather than
  // given a tally of its own, which would score aspects against no anchor.
  for (const row of voteRows) {
    const tally = tallies[row.restaurant_id as string];
    if (!tally) continue;
    tally.votes[row.aspect as string] = {
      praised: row.praised as number,
      faulted: row.faulted as number,
    };
  }

  return tallies;
}

/**
 * What a profile page is allowed to show, by construction: this selects
 * exactly the columns the spec lists (name, avatar, favorites, points) and
 * nothing that could be used to browse a post history — there is no posts
 * join here at all, not even one that's filtered down to "empty."
 */
export async function getPublicProfile(userId: string): Promise<PublicProfile | null> {
  const rows = await sql`
    SELECT id, name, COALESCE(display_name, name) AS display_name, avatar_url, points, favorite_cuisine, favorite_restaurant_id
    FROM users WHERE id = ${userId}
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id as string,
    name: row.name as string,
    displayName: row.display_name as string,
    avatarUrl: (row.avatar_url as string | null) ?? undefined,
    points: row.points as number,
    favoriteCuisine: (row.favorite_cuisine as string | null) ?? undefined,
    favoriteRestaurantId: (row.favorite_restaurant_id as string | null) ?? undefined,
  };
}

/* --- Restaurants and menus ---------------------------------------------- */

/*
 * These used to be `import { restaurants } from "@/data/restaurants"` in
 * twenty files, several of them client components — so the whole array shipped
 * to the browser. The array is seed input now (loaded by
 * `npm run restaurants:import`) and every read goes through here.
 *
 * The `Restaurant` and `Dish` types still live in src/data/ rather than moving
 * here with the queries, which inverts this file's usual rule that db.ts owns
 * row shapes. That rule exists to keep client components from importing this
 * module and dragging the Neon driver into the bundle; a type-only import
 * pointing the other way costs nothing at runtime, and those two types are
 * shared vocabulary between the seed files, the fetch scripts and the UI.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToRestaurant(row: any): Restaurant {
  return {
    id: row.id,
    sourceKey: row.source_key ?? undefined,
    name: row.name,
    cuisine: row.cuisine ?? null,
    cuisineTags: row.cuisine_tags ?? undefined,
    cuisineSecondary: row.cuisine_secondary?.length ? row.cuisine_secondary : undefined,
    cuisineRaw: row.cuisine_raw ?? undefined,
    neighborhood: row.neighborhood,
    distance: row.distance,
    closingTime: row.closing_time,
    hours: row.hours ?? null,
    lat: row.lat,
    lng: row.lng,
    status: row.status,
    statusLabel: row.status_label,
    rating: row.rating,
    reviewCount: row.review_count,
    yelpRating: row.yelp_rating ?? undefined,
    yelpReviewCount: row.yelp_review_count ?? undefined,
    googleRating: row.google_rating ?? undefined,
    googleReviewCount: row.google_review_count ?? undefined,
    trending: row.trending ?? false,
    photo: displayablePhoto(row.photo),
    photoAlt: row.photo_alt ?? undefined,
    yelpUrl: row.yelp_url ?? undefined,
    // Detail page only. Deliberately absent from `RestaurantView`, which is
    // downloaded once per restaurant by every visitor to the grid — a street
    // address is ~40 bytes nobody reads until they have chosen a restaurant.
    address: row.address ?? undefined,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToDish(row: any): Dish {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    price: row.price,
    section: row.section,
    yesVotes: row.yes_votes,
    noVotes: row.no_votes,
  };
}

/**
 * Every restaurant, each carrying the price band derived from its menu.
 *
 * Selects the `RestaurantView` columns rather than `*`, and that narrowing is
 * load-bearing rather than tidiness: these rows are handed to client
 * components, so every column named here is serialised into the page payload
 * once per restaurant and downloaded by every visitor. `SELECT *` was sending
 * eight fields the grid never reads. The detail page still gets the whole row
 * from `getRestaurantById`, where it is one restaurant and something renders
 * them.
 *
 * `price_band` is read, not derived. It used to be computed on every call by
 * pulling the price and section of every dish in the table and banding them in
 * JS — fine against 125 dishes, a full scan of the menu corpus against a real
 * one. It changes only when menus are re-imported, so the import writes it
 * (see scripts/import-restaurants.mjs, which calls the same `bandFor`).
 */
export async function getRestaurants(market: Market = DEFAULT_MARKET): Promise<RestaurantView[]> {
  // Seed-file order, not id order — `id` is TEXT, so ordering by it would
  // put "10" ahead of "2" and reshuffle the grid. See the sort_order note in
  // scripts/migrate.mjs.
  /*
   * `WHERE listed` is the publication gate: a row is visible only once it can
   * say something about itself. It is enforced here and in
   * `getRestaurantFacets`, which together cover the grid, search, the map, the
   * filter menus and the restaurants API.
   *
   * It is not a nicety. A restaurant imported from OpenStreetMap has a name and
   * coordinates and nothing else, and a single unrated row in the result set
   * threw `Cannot read properties of null` out of `RestaurantSearch` and took
   * down the whole page for any query that matched its name — a far wider blast
   * radius than the one broken listing that caused it.
   *
   * Holding those rows back rather than teaching the UI to render an absence is
   * deliberate: a card with no photo, no rating and no menu is not a degraded
   * listing, it is an empty one. Never drop this predicate to "show more".
   */
  const restaurantRows = await sql`
    SELECT id, name, cuisine, cuisine_tags, cuisine_secondary, neighborhood, distance, hours,
           lat, lng, rating, review_count, trending, photo, photo_alt,
           photo_w, photo_h, price_band
    FROM restaurants WHERE listed AND market = ${market} ORDER BY sort_order, id
  `;

  return restaurantRows.map(rowToRestaurantView);
}

/**
 * Listed restaurants whose current cover photo shows food, per the labels
 * `scripts/classify-cover-photos.mjs` writes into `photo_labels`.
 *
 * Kept off `RestaurantView` on purpose: those rows go to the browser, and this
 * is only an ordering signal for Discover's server-side query. Joined on the
 * URL, so a photo that changed since the last labeling run is simply absent.
 */
export const FOOD_PHOTO_THRESHOLD = 0.5;

export async function getFoodPhotoRestaurantIds(): Promise<Set<string>> {
  const rows = await sql`
    SELECT r.id FROM restaurants r
    JOIN photo_labels p ON p.url = r.photo
    WHERE r.listed AND p.food >= ${FOOD_PHOTO_THRESHOLD}
  `;
  return new Set(rows.map((r) => r.id as string));
}

/**
 * The projection `getRestaurants` and `searchRestaurants` share.
 *
 * Pulled out so the two cannot drift: a column added to one and not the other
 * would give the search results a different shape than the grid, and every
 * caller reads both through the same `RestaurantView`.
 */
function rowToRestaurantView(row: Record<string, unknown>): RestaurantView {
  return {
    id: row.id as string,
    name: row.name as string,
    cuisine: (row.cuisine as string | null) ?? null,
    cuisineTags: (row.cuisine_tags as string | null) ?? "",
    ...((row.cuisine_secondary as string[] | null)?.length
      ? { cuisineSecondary: row.cuisine_secondary as string[] }
      : {}),
    // Present only on a search that joined the dish table; the grid's own
    // projection never selects these, so the field stays off browsing rows.
    ...(row.matched_dish
      ? {
          matchedDish: {
            id: row.matched_dish_id as string,
            name: row.matched_dish as string,
            price: (row.matched_dish_price as string) || null,
          },
        }
      : {}),
    neighborhood: row.neighborhood as string,
    distance: row.distance as string,
    hours: (row.hours as Hours) ?? null,
    lat: row.lat as number,
    lng: row.lng as number,
    rating: (row.rating as number | null) ?? null,
    reviewCount: (row.review_count as number | null) ?? null,
    trending: (row.trending as boolean) ?? false,
    photo: displayablePhoto(row.photo as string | null),
    photoAlt: (row.photo_alt as string | null) ?? undefined,
    // Both or neither: half a pair is not a ratio, and a caller that got one
    // would have to re-check the other anyway.
    photoW: (row.photo_w as number | null) ?? undefined,
    photoH: (row.photo_h as number | null) ?? undefined,
    // Null is meaningful: no menu means no band, and no price filter matches.
    priceBand: (row.price_band as PriceBand | null) ?? null,
  };
}

/**
 * Every listed restaurant, as the five fields a picker actually reads.
 *
 * `RestaurantPicker` uses `id`, `name`, `cuisine`, `neighborhood` and
 * `distance`; `restaurantRank.rank()` ranks on the middle three; the account
 * favourite picker uses `id` and `name` alone. None of them touches a photo, a
 * rating, coordinates, or `hours` - and `hours` is a JSONB blob that is on its
 * own about a third of the full projection's weight.
 *
 * Those three surfaces were fetching the whole corpus: 4,053 rows at 2.8 MB,
 * plus a full aggregate over `posts` for plate scores none of them render.
 * This exists because that is roughly a tenth of the transfer for exactly the
 * same behaviour.
 *
 * It is not a search - it deliberately returns everything, because a picker
 * filters as you type and a request per keystroke would be worse than one
 * request that is small. `searchRestaurants` below is the one that narrows.
 */
export type RestaurantIndexRow = Pick<
  RestaurantView,
  "id" | "name" | "cuisine" | "neighborhood" | "distance" | "lat" | "lng" | "rating"
>;

export async function getRestaurantIndex(market: Market = DEFAULT_MARKET): Promise<RestaurantIndexRow[]> {
  // `lat`/`lng` are here for the composer alone: picking a place stamps its
  // coordinates onto the post. Two floats against a JSONB `hours` blob and two
  // photo URLs is not the weight worth arguing about, and fetching them
  // separately on select would trade a tenth of a megabyte for a round trip in
  // the middle of someone's flow.
  // `rating` is a single number and the draft map-search fields print it, so it
  // rides along rather than justifying a third projection. The composer pickers
  // simply don't declare it.
  const rows = await sql`
    SELECT id, name, cuisine, neighborhood, distance, lat, lng, rating
    FROM restaurants WHERE listed AND market = ${market} ORDER BY sort_order, id
  `;
  return rows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    cuisine: (row.cuisine as string | null) ?? null,
    neighborhood: row.neighborhood as string,
    distance: row.distance as string,
    lat: row.lat as number,
    lng: row.lng as number,
    rating: (row.rating as number | null) ?? null,
  }));
}

/**
 * Every listed restaurant as the map reads it.
 *
 * `RestaurantMap` touches seven fields — `id`, `lat`, `lng`, `name`, `rating`,
 * `hours` and the plate score — and was being handed all fourteen plus two
 * photo URLs. It renders an unclustered WebGL circle layer, so it genuinely
 * does need every restaurant at every zoom (see AGENTS.md: the dots crowding
 * into bright districts is the intended effect, and clustering is explicitly
 * ruled out). What it does not need is the cuisine, the neighbourhood, the
 * walking distance, the price band, the review count, the trending flag, or
 * either photo.
 *
 * `hours` stays, and it is the heaviest thing left here — a seven-day array,
 * carried so one boolean can be recomputed on every clock tick (`closed`, which
 * dims a dot). Server-computing that boolean would halve this payload and
 * freeze the dimming until the next fetch, and sending only today's slot breaks
 * on the after-midnight wraparound `openStateFor` handles. Both are worth
 * doing and neither is worth guessing at: measure the real column first.
 */
export type RestaurantMapRow = Pick<
  RestaurantView,
  "id" | "name" | "lat" | "lng" | "rating" | "hours"
>;

export async function getRestaurantMapRows(market: Market = DEFAULT_MARKET): Promise<RestaurantMapRow[]> {
  /*
   * `hours` is trimmed to the two days that can affect the answer.
   *
   * Measured: the column is 1.37 MB across the listed rows, 324 bytes each, and
   * it was 67% of this endpoint's payload — seven near-identical slot objects
   * per restaurant, carried so the map could recompute one boolean. But
   * `windowsAround` in lib/openState.ts reads exactly two of them, today and
   * yesterday, the second only because a close after midnight belongs to the
   * previous day's window.
   *
   * Filtered in SQL rather than in JS after the query, and that distinction is
   * the whole point: Neon meters what leaves the database, so trimming after
   * the rows arrive would shrink the response to the browser and change the
   * bill not at all.
   *
   * The field keeps its name and shape - a `DaySlot[]`, just shorter - so
   * `openStateFor` needs no change. It already selects by `day`, and slots it
   * would have skipped are simply not there.
   *
   * "Today" is `localDay(new Date())` from lib/openState.ts: Los Angeles' day,
   * numbered the way the stored slots are. The two clocks agree on the zone;
   * what they once disagreed on was the numbering. Slots carry Yelp's day, where
   * 0 = Monday (see `DaySlot`), and this query used to work the weekday out for
   * itself from a Sunday-first array, so it kept {tomorrow, today} instead of
   * {today, yesterday}. Today's own slot survived, which is why daytime looked
   * right; yesterday's did not, so between midnight and the close of a late
   * night the dot of every place still running yesterday's overnight window
   * dimmed as closed ("Opens 11:30am") while its card, which has the full week,
   * said open. Taking the day from the same function `openStateFor` reads means
   * the two cannot be numbered differently again. Yesterday is
   * `(today + 6) % 7`, the expression `windowsAround` uses.
   *
   * A place with a published schedule and no slot on either day - closed both
   * days - would aggregate to NULL, and `openStateFor` reads a null as "no hours
   * on file": `unknown`, which draws the dot undimmed, where the full week says
   * "Closed today" and dims it. So such a place keeps its first slot as the
   * fallback. Any slot would do: by construction it is neither today's nor
   * yesterday's, so `windowsAround` ignores it and the verdict is the same
   * "Closed today", but it keeps `hours` non-empty. A place with no hours at all
   * has no first slot and stays null, as before.
   *
   * The route sends `s-maxage=60, stale-while-revalidate=300` (the httpCache
   * default) and is the same response for every viewer, so it needs nothing
   * here: the day is read on each request, not once at module load, and after
   * midnight a cached copy can carry the previous pair for a few minutes at
   * most. One dot's dimming, once a day.
   */
  const today = localDay(new Date());
  const yesterday = (today + 6) % 7;

  const rows = await sql`
    SELECT id, name, lat, lng, rating,
           COALESCE(
             (
               SELECT jsonb_agg(slot)
               FROM jsonb_array_elements(hours) AS slot
               WHERE (slot->>'day')::int IN (${today}, ${yesterday})
             ),
             CASE WHEN hours->0 IS NOT NULL THEN jsonb_build_array(hours->0) END
           ) AS hours
    FROM restaurants WHERE listed AND market = ${market} ORDER BY sort_order, id
  `;
  return rows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    lat: row.lat as number,
    lng: row.lng as number,
    rating: (row.rating as number | null) ?? null,
    hours: (row.hours as Hours) ?? null,
  }));
}

/**
 * Restaurants matching a search term, filtered and capped in Postgres.
 *
 * `/api/restaurants?q=` used to call `getRestaurants()` and filter the result
 * in JavaScript. That returned the right answer at any size and got steadily
 * slower with the table: 4,053 rows, 2.8 MB and ~1.8s measured per request,
 * for a typeahead that shows at most a dozen results. The route's own comment
 * had named this the seam to move into SQL, and this is that move.
 *
 * Four fields now, not three, matched the same case-insensitive substring way.
 * `cuisine_tags` joined when cuisine became a controlled vocabulary: the
 * filter collapsed 162 labels into 29, and this column is what keeps the
 * detail searchable — a shop tagged `taco` files under Mexican but still
 * answers "tacos". Without it the collapse would have quietly deleted a
 * hundred and thirty working search terms.
 *
 * Every part is coalesced because `cuisine` is nullable, and `a || b` is NULL
 * when either side is: an uncoalesced concatenation would make the ~400
 * restaurants with no cuisine unfindable by *name*. The concatenation mirrors
 * the trigram index in scripts/migrate.mjs; if you change one, change the
 * other or the planner will quietly fall back to a sequential scan.
 *
 * Dishes join the search as a fifth field, and they are the reason the query
 * grew a CTE. 171,662 dishes sat in that table unreachable by any search box:
 * "carne asada fries" returned nothing while 129 listed restaurants served it.
 * A restaurant now matches if its own text matches *or* one of its dishes
 * does.
 *
 * `DISTINCT ON (restaurant_id) ... ORDER BY length(name)` picks one dish per
 * restaurant, the shortest matching name. That is the "which one did I mean"
 * heuristic: for "carne asada fries", the plain `Carne Asada Fries` is a
 * better answer than `Carne Asada Fries Supreme w/ Extra Guacamole`, and one
 * dish per row is what the card has room to print.
 *
 * The matched dish rides back on the row rather than being looked up again,
 * because the card shows it *before* you click through — a query like
 * "california burrito" returns 184 restaurants that would otherwise be
 * indistinguishable walls of "Mexican · Barrio Logan".
 *
 * `LIMIT` exists because no search surface can show more than a handful of
 * rows. It is generous rather than tight - ranking happens after this, in the
 * caller, so cutting too close here would hide a better match that sorting
 * would have brought to the top.
  * **Every field is coalesced.** Postgres propagates NULL through
 * concatenation, so `name || ' ' || cuisine || ' ' || neighborhood` is NULL for
 * any row missing a cuisine or a neighborhood — and NULL never matches ILIKE.
 * That silently hid **404 listed restaurants** from every search term,
 * including their own exact name: they were browsable but unfindable, which
 * reads to a visitor as "this restaurant isn't on the app". `concat_ws` skips
 * `coalesce` turns each missing field into an empty string instead of
 * poisoning the whole expression. It is `coalesce` rather than the tidier
 * `concat_ws` because concat_ws is STABLE, and Postgres will not build an
 * index on a non-IMMUTABLE expression.
 *
 * The GIN trigram index has to be built on the *same* expression or the
 * planner cannot use it — `idx_restaurants_search_ws` in scripts/migrate.mjs
 * is that index. Change one, change both.
 */
export async function searchRestaurants(
  term: string,
  limit = 60,
  market: Market = DEFAULT_MARKET,
): Promise<RestaurantView[]> {
  const needle = `%${escapeLike(term)}%`;
  /* Apostrophe- and accent-blind twin of `needle` - see foldSearchText in
     lib/discoverFilters.ts. The query is folded here and the haystack is
     folded in SQL below; both sides have to lose the same characters or the
     comparison means nothing. */
  const folded = `%${escapeLike(foldAccents(term).replace(/['’`´]/g, ""))}%`;
  const rows = await sql`
    WITH dish_match AS (
      SELECT DISTINCT ON (d.restaurant_id)
             d.restaurant_id, d.id, d.name, d.price
      FROM dishes d
      WHERE d.name ILIKE ${needle}
      ORDER BY d.restaurant_id, length(d.name), d.sort_order
    )
    SELECT r.id, r.name, r.cuisine, r.cuisine_tags, r.cuisine_secondary, r.neighborhood, r.distance,
           r.hours, r.lat, r.lng, r.rating, r.review_count, r.trending,
           r.photo, r.photo_alt, r.photo_w, r.photo_h, r.price_band,
           dm.id AS matched_dish_id, dm.name AS matched_dish,
           dm.price AS matched_dish_price
    FROM restaurants r
    LEFT JOIN dish_match dm ON dm.restaurant_id = r.id
    WHERE r.listed
      AND r.market = ${market}
      AND (
        dm.restaurant_id IS NOT NULL
        OR (
          coalesce(r.name, '') || ' ' || coalesce(r.cuisine, '') || ' ' ||
          coalesce(r.cuisine_tags, '') || ' ' || coalesce(r.neighborhood, '')
        ) ILIKE ${needle}
        OR unaccent(translate(
          coalesce(r.name, '') || ' ' || coalesce(r.cuisine, '') || ' ' ||
          coalesce(r.cuisine_tags, '') || ' ' || coalesce(r.neighborhood, ''),
          '''’\x60´', ''
        )) ILIKE ${folded}
      )
    ORDER BY r.sort_order, r.id
    LIMIT ${limit}
  `;
  return rows.map(rowToRestaurantView);
}

/**
 * Which restaurants serve a dish matching this term, and which dish it is.
 *
 * Discover needs the same answer `searchRestaurants` computes, but it cannot
 * use that function: the grid runs `matchesFilters` over the in-memory corpus
 * so the facet counts and the results come from one predicate, and that corpus
 * has no dishes in it. Putting them there was the alternative and it is the
 * wrong trade — 171,662 dish names is megabytes of text held per server
 * instance to answer a question almost no request asks.
 *
 * So the dish half of a query is fetched once per request that has a `q`, as a
 * map the predicate can consult by id. Unfiltered by `listed` on purpose: the
 * caller intersects with its own corpus, which is already gated, and a
 * predicate that has to agree with a second gate is a second place to drift.
 *
 * Returns an empty map for a blank term rather than every dish in the city.
 */
export async function dishMatchesFor(term: string): Promise<Map<string, MatchedDish>> {
  const trimmed = term.trim();
  if (!trimmed) return new Map();

  const rows = await sql`
    SELECT DISTINCT ON (d.restaurant_id)
           d.restaurant_id, d.id, d.name, d.price
    FROM dishes d
    WHERE d.name ILIKE ${`%${escapeLike(trimmed)}%`}
    ORDER BY d.restaurant_id, length(d.name), d.sort_order
  `;

  return new Map(
    rows.map((row) => [
      row.restaurant_id as string,
      {
        id: row.id as string,
        name: row.name as string,
        price: (row.price as string) || null,
      },
    ]),
  );
}

/**
 * Which restaurants serve *this exact dish*, and the dish as they spell it.
 *
 * The sibling of `dishMatchesFor` above and deliberately not the same query.
 * That one answers "does any dish here contain the term the visitor typed",
 * which is the loose, ranked half of a free-text search. This one answers
 * "which menus list the dish they picked", which is a filter: `?dish=` comes
 * from the search dropdown, where the visitor chose one row out of a list of
 * real dish names, and a `%like%` would quietly widen that back into a search —
 * picking "Birria Taco" would drag in "Birria Taco Plate" and "Three Birria
 * Tacos", and the chip on screen would name a dish the grid is not filtering
 * on.
 *
 * Matched on `dishes.name_folded`, the stored generated column — so "Chef's
 * Special" and "Chefs Special" are one dish, and the comparison is an indexed
 * equality rather than a fold over 514,000 rows. scripts/migrate.mjs holds the
 * fold itself, and `normalize()` in lib/textMatch.ts is its twin on the typed
 * side; the caller folds the URL's text with that before calling this.
 *
 * Unfiltered by `listed` for the same reason as `dishMatchesFor`: the caller
 * intersects with its own already-gated corpus, and a second gate here is a
 * second place to drift.
 */
export async function dishesNamedExactly(folded: string): Promise<Map<string, MatchedDish>> {
  const key = folded.trim();
  if (!key) return new Map();

  const rows = await sql`
    SELECT DISTINCT ON (d.restaurant_id)
           d.restaurant_id, d.id, d.name, d.price
    FROM dishes d
    WHERE d.name_folded = ${key}
    ORDER BY d.restaurant_id, d.sort_order
  `;

  return new Map(
    rows.map((row) => [
      row.restaurant_id as string,
      {
        id: row.id as string,
        name: row.name as string,
        price: (row.price as string) || null,
      },
    ]),
  );
}

/**
 * The closest real dish name to a term no menu is spelled like — the dropdown's
 * spell-check for dishes.
 *
 * Only asked once `dishMatchesFor` has come back empty, which is what makes the
 * cost acceptable: a term that reaches any menu at all needs no correction, and
 * that is nearly every term anyone types.
 *
 * Reads `dish_names`, the materialised vocabulary rebuilt by
 * `scripts/index-dish-names.mjs`, never `dishes` itself. That is the whole
 * reason the table exists: ranked over 429,350 menu rows, a dish served by 300
 * places would get 300 chances to beat one served by two, and a correction would
 * quietly become a popularity contest. Here `place_count` is the last tiebreak
 * instead of a thumb on the scale.
 *
 * `%` is the pg_trgm similarity operator and `idx_dish_names_trgm` serves it.
 * Nothing contains the query by the time this runs, so similarity leads the
 * ordering and commonness only breaks its ties — the opposite of how a literal
 * match would be ranked, because a literal match has evidence beyond overlap.
 *
 * The caller holds the query to three characters or more; under that a trigram
 * index has nothing to match on.
 */
export async function nearestDishName(folded: string): Promise<string | null> {
  const key = folded.trim();
  if (!key) return null;

  const rows = await sql`
    SELECT label
    FROM dish_names
    WHERE name % ${key}
    ORDER BY similarity(name, ${key}) DESC, place_count DESC
    LIMIT 1
  `;
  return (rows[0]?.label as string) ?? null;
}

/**
 * One restaurant, or null if it is not ready to be shown.
 *
 * `AND listed` matters as much here as in the grid: without it an unlisted row
 * is unreachable by browsing but still reachable by URL, and the page it
 * renders is a crash rather than a 404. Returning null hands the caller a
 * missing restaurant, which `restaurant/[id]/page.tsx` already knows how to
 * turn into notFound().
 */
export async function getRestaurantById(id: string): Promise<Restaurant | null> {
  const rows = await sql`SELECT * FROM restaurants WHERE id = ${id} AND listed`;
  return rows[0] ? rowToRestaurant(rows[0]) : null;
}

/**
 * One branch of a chain, as the "other locations" strip renders it.
 *
 * Deliberately not a `RestaurantView`: this list is a row of links, and the
 * fields a card needs (photo, rating, hours, price band, cuisine tags) would
 * be downloaded once per branch to render nothing. Fourteen Luna Grills is
 * fourteen times that.
 */
export type SiblingLocation = {
  id: string;
  name: string;
  neighborhood: string;
  address: string | null;
  /** Straight-line miles from the branch being looked at. */
  miles: number;
  /** Whether this branch's menu is loaded — the strip says so when it isn't. */
  hasMenu: boolean;
};

/**
 * The other branches of the same restaurant, nearest first.
 *
 * The corpus has no notion of a chain: every branch is its own row, joined to
 * the others by nothing but a name written four different ways (see
 * `lib/brandName.ts`). So this matches on the folded brand key, computed the
 * same way on both sides — here in TypeScript for the row being viewed, and in
 * SQL for the candidates, which is why the SQL repeats the fold rather than
 * calling the helper.
 *
 * Two deliberate limits:
 *
 * - **Listed rows only.** A branch held for being permanently closed or out of
 *   county is not somewhere to send a reader, and the hold is the mechanism
 *   that decides that everywhere else in the product too.
 * - **The candidate set is a prefix match, then an exact brand-key match in
 *   TypeScript.** `LIKE 'lunagrill%'` narrows 9,000 rows to a handful using the
 *   index; the exact test is what rejects "Luna Grill Express" from being
 *   called a Luna Grill. Doing the whole thing in SQL would mean writing
 *   `brandKey`'s branch-suffix rule twice, in two languages, and the two
 *   drifting is exactly how a chain ends up half-linked.
 */
export async function getSiblingLocations(restaurantId: string): Promise<SiblingLocation[]> {
  const [self] = await sql`
    SELECT id, name, neighborhood, city, lat, lng FROM restaurants
    WHERE id = ${restaurantId} AND listed
  `;
  if (!self) return [];

  const key = brandKey(self.name as string, [
    self.neighborhood as string | null,
    self.city as string | null,
  ]);
  // A one-word brand ("Nomad", "Cracked") is a coincidence waiting to happen,
  // and the strip is worth nothing if it offers a reader a different business.
  if (key.length < 6) return [];

  const rows = await sql`
    SELECT r.id, r.name, r.neighborhood, r.city, r.address, r.lat, r.lng,
           EXISTS (SELECT 1 FROM dishes d WHERE d.restaurant_id = r.id) AS has_menu
    FROM restaurants r
    WHERE r.listed
      AND r.market = (SELECT market FROM restaurants WHERE id = ${restaurantId})
      AND r.id <> ${restaurantId}
      AND regexp_replace(lower(unaccent(r.name)), '[^a-z0-9]', '', 'g') LIKE ${`${key}%`}
  `;

  const here = { lat: self.lat as number, lng: self.lng as number };
  return rows
    .filter(
      (row) =>
        brandKey(row.name as string, [
          row.neighborhood as string | null,
          row.city as string | null,
        ]) === key,
    )
    .map((row) => ({
      id: row.id as string,
      name: row.name as string,
      neighborhood: row.neighborhood as string,
      address: (row.address as string | null) ?? null,
      miles: milesBetween(here, { lat: row.lat as number, lng: row.lng as number }),
      hasMenu: Boolean(row.has_menu),
    }))
    .sort((a, b) => a.miles - b.miles);
}

/** A restaurant's menu, in the order the menu itself listed it. */
export async function getDishesForRestaurant(restaurantId: string): Promise<Dish[]> {
  const rows = await sql`
    SELECT * FROM dishes WHERE restaurant_id = ${restaurantId} ORDER BY sort_order
  `;
  return rows.map(rowToDish);
}

/**
 * Menus for several restaurants at once, keyed by restaurant id — the shape
 * the old `dishesByRestaurant` map had, for the two surfaces that genuinely
 * need many menus at a time (the composer's dish picker and the feed map).
 */
export async function getDishesByRestaurant(
  restaurantIds?: readonly string[],
): Promise<Record<string, Dish[]>> {
  if (restaurantIds && restaurantIds.length === 0) return {};

  const rows = restaurantIds
    ? await sql`
        SELECT * FROM dishes
        WHERE restaurant_id = ANY(${restaurantIds as string[]})
        ORDER BY restaurant_id, sort_order
      `
    : await sql`SELECT * FROM dishes ORDER BY restaurant_id, sort_order`;

  const byRestaurant: Record<string, Dish[]> = {};
  for (const row of rows) {
    const id = row.restaurant_id as string;
    (byRestaurant[id] ??= []).push(rowToDish(row));
  }
  return byRestaurant;
}

/**
 * Restaurants with a dish or menu section matching any of these Postgres regular expressions, for Ask Platey looking
 * past the menus it already holds. The caller builds the patterns from its own lists; never pass raw user text.
 */
export async function restaurantIdsServing(patterns: readonly string[], market: Market = DEFAULT_MARKET): Promise<string[]> {
  if (patterns.length === 0) return [];
  const any = patterns.map((p) => `(?:${p})`).join("|");
  const rows = await sql`
    SELECT DISTINCT restaurant_id FROM dishes
    WHERE (name ~* ${any} OR section ~* ${any})
      AND restaurant_id IN (SELECT id FROM restaurants WHERE listed AND market = ${market})
    LIMIT 9000
  `;
  return rows.map((r) => r.restaurant_id as string);
}

/**
 * The distinct cuisines and neighbourhoods, for the pickers that offer them as
 * options. Derived from the rows rather than kept as a list, which is what
 * data/restaurants.ts did — the difference is that the database does the
 * grouping instead of the browser doing it over the whole array.
 */
/* --- Menu lookups -------------------------------------------------------- */

/*
 * The extraction ledger. `menu_lookups` records that a restaurant's menu was
 * ASKED ABOUT, separately from `dishes`, which records what came back. The
 * distinction is the whole point: a restaurant whose menu isn't on the open
 * web looks identical to one nobody has got to yet unless the attempt itself
 * is written down, and re-attempting those is the expensive mistake.
 *
 * Written by scripts/load-menus.mjs as menus are filled in ahead of time.
 * There is no per-visit lookup — see components/FullMenu.tsx.
 */

export type MenuLookup = {
  restaurantId: string;
  status: "found" | "not_found" | "error";
  sourceUrl?: string;
  confidence?: string;
  dishCount: number;
  attemptedAt: string;
};

/** Null when this restaurant has never been looked up — the only state in
    which spending money on it is allowed. */
export async function getMenuLookup(restaurantId: string): Promise<MenuLookup | null> {
  const rows = await sql`SELECT * FROM menu_lookups WHERE restaurant_id = ${restaurantId}`;
  const row = rows[0];
  if (!row) return null;
  return {
    restaurantId: row.restaurant_id as string,
    status: row.status as MenuLookup["status"],
    sourceUrl: (row.source_url as string | null) ?? undefined,
    confidence: (row.confidence as string | null) ?? undefined,
    dishCount: row.dish_count as number,
    attemptedAt: (row.attempted_at as Date).toISOString(),
  };
}

/** How many lookups have been attempted since a given moment — the daily cap. */
export async function countMenuLookupsSince(since: Date): Promise<number> {
  const rows = await sql`
    SELECT count(*)::int AS n FROM menu_lookups WHERE attempted_at >= ${since.toISOString()}
  `;
  return rows[0].n as number;
}

/**
 * Writes the attempt. `ON CONFLICT DO NOTHING` rather than an upsert: the row
 * means "we have already spent money asking about this", and a second attempt
 * must not be able to quietly reset that to look unspent.
 */
export async function recordMenuLookup(entry: {
  restaurantId: string;
  status: MenuLookup["status"];
  userId: string;
  sourceUrl?: string;
  confidence?: string;
  dishCount?: number;
}): Promise<void> {
  await sql`
    INSERT INTO menu_lookups
      (restaurant_id, status, source_url, confidence, dish_count, requested_by)
    VALUES (
      ${entry.restaurantId}, ${entry.status}, ${entry.sourceUrl ?? null},
      ${entry.confidence ?? null}, ${entry.dishCount ?? 0}, ${entry.userId}
    )
    ON CONFLICT (restaurant_id) DO NOTHING
  `;
}

/**
 * Swaps in a freshly read menu, as a set.
 *
 * Delete-then-insert rather than upsert by dish id, for the reason the import
 * script gives: a dish that has come off the menu has to actually leave, and
 * ids are positional within a restaurant so an upsert would leave a longer old
 * menu's tail behind.
 *
 * The delete is scoped to `source = 'menu'`, and has to be: a dish promoted out
 * of what diners typed into the composer (scripts/apply-dish-review.mjs) is not
 * part of the menu page this is swapping in, and unscoped this would drop every
 * one of them the first time a visitor asked for the restaurant's menu.
 */
export async function replaceDishesForRestaurant(
  restaurantId: string,
  dishes: readonly Dish[],
): Promise<void> {
  await sql`DELETE FROM dishes WHERE restaurant_id = ${restaurantId} AND source = 'menu'`;
  for (const [order, dish] of dishes.entries()) {
    await sql`
      INSERT INTO dishes
        (id, restaurant_id, name, description, price, section, yes_votes, no_votes, sort_order)
      VALUES (
        ${dish.id}, ${restaurantId}, ${dish.name}, ${dish.description ?? null},
        ${dish.price}, ${dish.section}, ${dish.yesVotes}, ${dish.noVotes}, ${order}
      )
    `;
  }
}

export async function getRestaurantFacets(): Promise<{
  cuisines: string[];
  neighborhoods: string[];
}> {
  // Gated like getRestaurants, and it matters more here than the row count
  // suggests: these two lists are Discover's filter menus. Ungated, every
  // cuisine and neighbourhood appearing anywhere in the staged rows becomes a
  // filter you can pick, and picking one returns an empty grid, because the
  // grid it filters is gated. An option that cannot match anything is worse
  // than an option that isn't offered.
  const [cuisineRows, neighborhoodRows] = await Promise.all([
    sql`SELECT DISTINCT cuisine FROM restaurants
           WHERE listed AND market = ${DEFAULT_MARKET} AND cuisine IS NOT NULL ORDER BY cuisine`,
    sql`SELECT DISTINCT neighborhood FROM restaurants WHERE listed AND market = ${DEFAULT_MARKET} ORDER BY neighborhood`,
  ]);
  return {
    cuisines: cuisineRows.map((r) => r.cuisine as string),
    neighborhoods: neighborhoodRows.map((r) => r.neighborhood as string),
  };
}

// ---------------------------------------------------------------------------
// Push devices — the APNs tokens the iOS app hands us. See lib/push.ts for the
// sender and scripts/migrate.mjs for why a row is bound to a session.
// ---------------------------------------------------------------------------

export type PushPlatform = "ios";

/**
 * Records (or refreshes) a device token for the signed-in session.
 *
 * Upsert on the token, not on the user: APNs hands the same device the same
 * token across launches, so re-registering on every launch is how
 * `last_seen_at` stays honest — and if the device was last registered under a
 * different account (a shared phone, a sign-out and sign-in), the row moves
 * to the new user and session rather than duplicating.
 *
 * `sessionToken` is the raw cookie value; the row stores its hash, which is
 * what `sessions.token` holds, so the foreign key can cascade.
 */
export async function registerPushDevice(
  userId: string,
  sessionToken: string,
  token: string,
  platform: PushPlatform,
): Promise<void> {
  await sql`
    INSERT INTO push_devices (token, user_id, session_token, platform)
    VALUES (${token}, ${userId}, ${hashToken(sessionToken)}, ${platform})
    ON CONFLICT (token) DO UPDATE SET
      user_id = EXCLUDED.user_id,
      session_token = EXCLUDED.session_token,
      platform = EXCLUDED.platform,
      last_seen_at = now()
  `;
}

/** Removes one device — only the user it belongs to can do it. */
export async function unregisterPushDevice(userId: string, token: string): Promise<void> {
  await sql`DELETE FROM push_devices WHERE token = ${token} AND user_id = ${userId}`;
}

/**
 * Every token that should still be paged for a user. Joined to `sessions` so
 * a device whose session has expired (the row is still there until the expiry
 * sweep) is skipped rather than sent a notification for an account it can
 * no longer open.
 */
export async function getPushTokensForUser(userId: string): Promise<{ token: string; platform: PushPlatform }[]> {
  const rows = await sql`
    SELECT d.token, d.platform
    FROM push_devices d
    JOIN sessions s ON s.token = d.session_token
    WHERE d.user_id = ${userId} AND s.expires_at > now()
  `;
  return rows.map((r) => ({ token: r.token as string, platform: r.platform as PushPlatform }));
}

/**
 * Drops tokens APNs has told us are dead (410 Unregistered, 400
 * BadDeviceToken). Called by the sender, never by a request handler.
 */
export async function deletePushTokens(tokens: string[]): Promise<void> {
  if (tokens.length === 0) return;
  await sql`DELETE FROM push_devices WHERE token = ANY(${tokens})`;
}

// ---------------------------------------------------------------------------
// Sign in with Apple / Google — identities, flows in flight, and the
// re-authentication stamp. See lib/oauth/ for the token checks and
// scripts/migrate.mjs for the tables.
//
// The rule these functions exist to hold: **a provider sign-in reaches an
// account through `(provider, subject)` and nothing else.** No function here
// takes an email and returns a user. An address is unverified on most
// accounts (signup never asked anyone to prove it), so letting it select an
// account would let whoever registered under your address first be handed
// your Google sign-in.
// ---------------------------------------------------------------------------

export type OAuthProvider = "google" | "apple";
export type OAuthMode = "native" | "web";
export type OAuthIntent = "signin" | "link" | "reauth";
/** The one action a provider confirmation may be spent on. */
export type ReauthPurpose = "delete" | "email" | "password" | "link";

/** What a verified provider token told us, in the shape both tables store. */
export type IdentityInput = {
  provider: OAuthProvider;
  subject: string;
  email: string | null;
  /** The provider vouches for `email` — see lib/oauth/idToken.ts for the rule. */
  emailVerified: boolean;
  /** An Apple "Hide My Email" relay address. */
  emailIsPrivate: boolean;
  /** The audience the token was verified against; Apple revocation needs the same one. */
  clientId: string | null;
  /** Apple's refresh token, sealed (lib/oauth/secretBox.ts). Never the raw value. */
  refreshTokenEnc: string | null;
};

export type Identity = IdentityInput & { userId: string };

/** Enough to revoke a stored Apple token after its row is gone. */
export type RevocableToken = {
  provider: OAuthProvider;
  refreshTokenEnc: string | null;
  clientId: string | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToIdentity(row: any): Identity {
  return {
    userId: row.user_id,
    provider: row.provider,
    subject: row.subject,
    email: row.email ?? null,
    emailVerified: row.email_verified ?? false,
    emailIsPrivate: row.email_is_private ?? false,
    clientId: row.client_id ?? null,
    refreshTokenEnc: row.refresh_token_enc ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToRevocable(row: any): RevocableToken {
  return {
    provider: row.provider,
    refreshTokenEnc: row.refresh_token_enc ?? null,
    clientId: row.client_id ?? null,
  };
}

/**
 * The account for an Apple/Google sign-up, and its identity, in ONE statement.
 *
 * The sql client runs a statement at a time with no transaction helper
 * (lib/sqlClient.ts), so two statements could leave a users row with no way
 * to sign in to it — no password, no identity. A data-modifying CTE is the
 * transaction: both rows land or neither does, including when the identity
 * loses a race on `idx_user_identities_subject` (two finish screens open for
 * one person), which the caller answers by signing in the winner.
 *
 * `password_hash` is NULL, which the login route treats as "no password can
 * match". `agreed_to_terms_at` is the database's clock, for the same reason
 * `createUser` gives. `email_verified_at` is stamped only when the caller says
 * the provider vouched for this exact address — a typed address never is.
 *
 * The casts are load-bearing: a bare parameter in a SELECT list resolves to
 * text, and Postgres will not assign text to a boolean column.
 */
export async function createOAuthUser(data: {
  id: string;
  name: string;
  displayName?: string;
  email: string;
  emailVerified: boolean;
  identity: IdentityInput;
}): Promise<User> {
  const i = data.identity;
  const rows = await sql`
    WITH u AS (
      INSERT INTO users (id, name, display_name, email, password_hash, agreed_to_terms_at, email_verified_at)
      VALUES (
        ${data.id}, ${data.name}, ${data.displayName ?? null}, ${data.email}, NULL, NOW(),
        CASE WHEN ${data.emailVerified}::boolean THEN NOW() ELSE NULL END
      )
      RETURNING *
    ), i AS (
      INSERT INTO user_identities
        (user_id, provider, subject, email, email_verified, email_is_private, client_id, refresh_token_enc)
      SELECT u.id, ${i.provider}::text, ${i.subject}::text, ${i.email}::text,
             ${i.emailVerified}::boolean, ${i.emailIsPrivate}::boolean,
             ${i.clientId}::text, ${i.refreshTokenEnc}::text
      FROM u
      RETURNING id
    )
    SELECT u.* FROM u
  `;
  return rowToUser(rows[0]);
}

/**
 * The identity for this provider's user number, and the account it belongs to.
 * This is the only lookup a provider sign-in is allowed to use.
 */
export async function getIdentity(
  provider: OAuthProvider,
  subject: string
): Promise<{ user: User; identity: Identity } | null> {
  const rows = await sql`
    SELECT u.*,
           i.user_id, i.provider, i.subject,
           i.email AS identity_email, i.email_verified, i.email_is_private,
           i.client_id, i.refresh_token_enc
    FROM user_identities i
    JOIN users u ON u.id = i.user_id
    WHERE i.provider = ${provider} AND i.subject = ${subject}
  `;
  const row = rows[0];
  if (!row) return null;
  // `u.*` and the identity both have an `email`; the identity's is aliased so
  // neither shadows the other.
  return { user: rowToUser(row), identity: rowToIdentity({ ...row, email: row.identity_email }) };
}

/**
 * Postgres `undefined_table`. The three functions below that existing routes
 * call (account deletion, the export, the password reset) treat it as "no
 * identities", because that is precisely what it means: a table that does
 * not exist holds no rows. It keeps those routes working if this code is
 * ever deployed ahead of `npm run db:migrate`. Nothing else is swallowed —
 * a reset that skipped its eviction on an ordinary query failure would be
 * failing open.
 */
function isMissingTable(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === "42P01";
}

export async function listIdentities(userId: string): Promise<Identity[]> {
  try {
    const rows = await sql`
      SELECT user_id, provider, subject, email, email_verified, email_is_private,
             client_id, refresh_token_enc
      FROM user_identities WHERE user_id = ${userId} ORDER BY created_at ASC
    `;
    return rows.map(rowToIdentity);
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

/**
 * Attach a provider to an account that is already signed in. False when either
 * unique index refused it: the subject is on some account already, or this
 * account already has one of that provider. The caller has re-authenticated
 * and checked the account's email is verified before reaching here — this
 * function trusts that it has.
 */
export async function linkIdentity(userId: string, i: IdentityInput): Promise<boolean> {
  const rows = await sql`
    INSERT INTO user_identities
      (user_id, provider, subject, email, email_verified, email_is_private, client_id, refresh_token_enc)
    VALUES (${userId}, ${i.provider}, ${i.subject}, ${i.email}, ${i.emailVerified},
            ${i.emailIsPrivate}, ${i.clientId}, ${i.refreshTokenEnc})
    ON CONFLICT DO NOTHING
    RETURNING id
  `;
  return rows.length > 0;
}

/**
 * A returning sign-in: note the time and take whatever the token refreshed.
 *
 * The email and its flags move only when the token carried an address, and
 * the client id only alongside a new refresh token — revocation has to name
 * the client the stored token was issued to, so the two travel as a pair.
 */
export async function touchIdentity(i: IdentityInput): Promise<void> {
  await sql`
    UPDATE user_identities SET
      last_used_at = now(),
      email = COALESCE(${i.email}::text, email),
      email_verified = CASE WHEN ${i.email}::text IS NULL THEN email_verified ELSE ${i.emailVerified}::boolean END,
      email_is_private = CASE WHEN ${i.email}::text IS NULL THEN email_is_private ELSE ${i.emailIsPrivate}::boolean END,
      refresh_token_enc = COALESCE(${i.refreshTokenEnc}::text, refresh_token_enc),
      client_id = CASE WHEN ${i.refreshTokenEnc}::text IS NULL THEN client_id ELSE ${i.clientId}::text END
    WHERE provider = ${i.provider} AND subject = ${i.subject}
  `;
}

/**
 * Disconnect a provider — only from an account that has a password.
 *
 * The password guard is inside the statement, not a check before it, and it
 * leans on a fact about this schema: no route ever removes a password. So the
 * condition cannot change underneath the delete, and two Disconnects fired at
 * once cannot race each other down to an account with no way in. Returns the
 * row's token for revocation, or null if nothing was removed.
 */
export async function unlinkIdentity(
  userId: string,
  provider: OAuthProvider
): Promise<RevocableToken | null> {
  const rows = await sql`
    DELETE FROM user_identities i USING users u
    WHERE i.user_id = u.id AND u.id = ${userId} AND i.provider = ${provider}
      AND u.password_hash IS NOT NULL
    RETURNING i.provider, i.refresh_token_enc, i.client_id
  `;
  return rows[0] ? rowToRevocable(rows[0]) : null;
}

/**
 * Remove every sign-in method that is not provably this account's own inbox.
 * Called by the password reset and nothing else.
 *
 * A reset is the "someone else is in my account" remedy. It already ends
 * sessions and pending email changes; without this, an identity an attacker
 * attached (or an account they made with Apple/Google and typed your address
 * into) would outlive the reset and they would simply sign back in. What
 * survives is an identity whose provider vouched for the same address the
 * reset link was just read at — that is the same person by the same proof.
 */
export async function evictUntrustedIdentities(
  userId: string,
  accountEmail: string
): Promise<RevocableToken[]> {
  try {
    const rows = await sql`
      DELETE FROM user_identities
      WHERE user_id = ${userId}
        AND NOT (email_verified AND email IS NOT NULL AND lower(email) = lower(${accountEmail}))
      RETURNING provider, refresh_token_enc, client_id
    `;
    return rows.map(rowToRevocable);
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

export type OAuthFlow = {
  provider: OAuthProvider;
  mode: OAuthMode;
  intent: OAuthIntent;
  purpose: ReauthPurpose | null;
  nonce: string;
  codeVerifier: string | null;
  /** SHA-256 of the `state` sent to the provider. Web flows only. */
  stateHash: string | null;
  /** Who started a link / re-auth flow. Null for a plain sign-in. */
  userId: string | null;
  returnTo: string;
  nextPath: string | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToFlow(row: any): OAuthFlow {
  return {
    provider: row.provider,
    mode: row.mode,
    intent: row.intent,
    purpose: row.purpose ?? null,
    nonce: row.nonce,
    codeVerifier: row.code_verifier ?? null,
    stateHash: row.state_hash ?? null,
    userId: row.user_id ?? null,
    returnTo: row.return_to,
    nextPath: row.next_path ?? null,
  };
}

/** Ten minutes, on the database's clock so issue and expiry share one. */
export async function createOAuthFlow(tokenHash: string, flow: OAuthFlow): Promise<void> {
  await sql`
    INSERT INTO oauth_flows
      (token_hash, state_hash, provider, mode, intent, purpose, nonce, code_verifier,
       user_id, return_to, next_path, expires_at)
    VALUES (${tokenHash}, ${flow.stateHash}, ${flow.provider}, ${flow.mode}, ${flow.intent},
            ${flow.purpose}, ${flow.nonce}, ${flow.codeVerifier}, ${flow.userId},
            ${flow.returnTo}, ${flow.nextPath}, now() + interval '10 minutes')
  `;
}

/** Read without spending — the web callback compares `state` before it takes the row. */
export async function getOAuthFlow(tokenHash: string): Promise<OAuthFlow | null> {
  const rows = await sql`
    SELECT * FROM oauth_flows WHERE token_hash = ${tokenHash} AND expires_at > now()
  `;
  return rows[0] ? rowToFlow(rows[0]) : null;
}

/**
 * Spend a flow. The DELETE is the single-use guarantee: two requests carrying
 * the same cookie cannot both get the row back, so a replayed callback or a
 * double-posted token finds nothing.
 */
export async function takeOAuthFlow(tokenHash: string): Promise<OAuthFlow | null> {
  const rows = await sql`
    DELETE FROM oauth_flows WHERE token_hash = ${tokenHash} AND expires_at > now() RETURNING *
  `;
  return rows[0] ? rowToFlow(rows[0]) : null;
}

export type PendingSignup = IdentityInput & { nextPath: string | null };

export async function createPendingSignup(tokenHash: string, p: PendingSignup): Promise<void> {
  await sql`
    INSERT INTO oauth_pending_signups
      (token_hash, provider, subject, email, email_verified, email_is_private,
       client_id, refresh_token_enc, next_path, expires_at)
    VALUES (${tokenHash}, ${p.provider}, ${p.subject}, ${p.email}, ${p.emailVerified},
            ${p.emailIsPrivate}, ${p.clientId}, ${p.refreshTokenEnc}, ${p.nextPath},
            now() + interval '10 minutes')
  `;
}

export async function getPendingSignup(tokenHash: string): Promise<PendingSignup | null> {
  const rows = await sql`
    SELECT * FROM oauth_pending_signups WHERE token_hash = ${tokenHash} AND expires_at > now()
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    provider: row.provider,
    subject: row.subject,
    email: row.email ?? null,
    emailVerified: row.email_verified ?? false,
    emailIsPrivate: row.email_is_private ?? false,
    clientId: row.client_id ?? null,
    refreshTokenEnc: row.refresh_token_enc ?? null,
    nextPath: row.next_path ?? null,
  };
}

/**
 * Deletes the row, and returns its token so a cancelled sign-up can be
 * revoked with Apple — but only when that is safe to revoke.
 *
 * **Null when the row's (provider, subject) now has an identity row**, as
 * well as when there was no row. Revoking one Apple refresh token ends the
 * person's whole authorization for the app, including the token stored on
 * their real account. A parked sign-up can outlive the moment its person
 * became a member: the same Apple ID finishing on a second device, or the
 * finish screen's own success path. Its token is then a spare copy of a live
 * authorization, not a leftover to clean up. The NOT EXISTS runs in the same
 * statement as the delete, so no caller can forget it.
 */
export async function deletePendingSignup(tokenHash: string): Promise<RevocableToken | null> {
  const rows = await sql`
    WITH gone AS (
      DELETE FROM oauth_pending_signups WHERE token_hash = ${tokenHash}
      RETURNING provider, subject, refresh_token_enc, client_id
    )
    SELECT g.provider, g.refresh_token_enc, g.client_id
    FROM gone g
    WHERE NOT EXISTS (
      SELECT 1 FROM user_identities i WHERE i.provider = g.provider AND i.subject = g.subject
    )
  `;
  return rows[0] ? rowToRevocable(rows[0]) : null;
}

/**
 * Housekeeping for both in-flight tables. Returns the tokens of sign-ups that
 * expired on the finish screen, so the caller can revoke them — otherwise
 * PlateMaps would linger in someone's "Sign in with Apple" list for an
 * account that was never made. Rows whose person has since become a member
 * are deleted but not returned — see deletePendingSignup for why revoking
 * those would break a live account's authorization.
 */
export async function pruneExpiredOAuth(): Promise<RevocableToken[]> {
  await sql`DELETE FROM oauth_flows WHERE expires_at < now()`;
  const rows = await sql`
    WITH gone AS (
      DELETE FROM oauth_pending_signups WHERE expires_at < now()
      RETURNING provider, subject, refresh_token_enc, client_id
    )
    SELECT g.provider, g.refresh_token_enc, g.client_id
    FROM gone g
    WHERE NOT EXISTS (
      SELECT 1 FROM user_identities i WHERE i.provider = g.provider AND i.subject = g.subject
    )
  `;
  return rows.map(rowToRevocable);
}

/**
 * Record that this session just confirmed with its provider, and for what.
 * `token` is the raw cookie value; `sessions.token` holds its hash. Bound to
 * the user id as well, so a stamp can only land on that user's own session.
 */
export async function stampSessionReauth(
  token: string,
  userId: string,
  purpose: ReauthPurpose
): Promise<void> {
  await sql`
    UPDATE sessions SET reauth_at = now(), reauth_for = ${purpose}
    WHERE token = ${hashToken(token)} AND user_id = ${userId}
  `;
}

/**
 * Spend the stamp. True exactly once per confirmation.
 *
 * One statement on purpose: check-then-clear as two would let two requests
 * both pass the check. The purpose has to match, so a confirmation given to
 * delete the account cannot be spent adding a password, and three minutes is
 * long enough to come back from Google's page and short enough that a phone
 * put down afterwards is not still armed.
 */
export async function consumeSessionReauth(token: string, purpose: ReauthPurpose): Promise<boolean> {
  const rows = await sql`
    UPDATE sessions SET reauth_at = NULL, reauth_for = NULL
    WHERE token = ${hashToken(token)}
      AND reauth_for = ${purpose}
      AND reauth_at > now() - interval '3 minutes'
    RETURNING 1 AS ok
  `;
  return rows.length > 0;
}

/* ---------- Verified phone number (find friends from contacts, Tier B) ---------- */

/**
 * Put a just-verified phone on an account, taking it off whoever had it.
 *
 * `hmac` is the keyed hash from `lib/phoneVerify.ts`; the number itself never
 * reaches this file. The caller has already had the code confirmed by the SMS
 * provider — this function trusts that it has.
 *
 * **Two plain statements, in this order, because there are no transactions**
 * (`lib/sqlClient.ts`). First the hash is cleared from every OTHER account,
 * then set on this one. If the second fails the number belongs to nobody,
 * which is harmless: nobody is findable by it and the person tries again. The
 * other order would briefly need two rows with one hash, which the unique
 * index refuses.
 *
 * A number is moved rather than refused as "already in use", because refusing
 * would tell the caller that the number has an account. The ids that lost it
 * are returned so the route can email those people.
 *
 * `ok: false` is the race: two accounts verifying the same number at the same
 * moment, where the other one's write landed between our two statements.
 */
export async function setVerifiedPhone(
  userId: string,
  hmac: string,
  last4: string,
): Promise<{ ok: boolean; movedFromUserIds: string[] }> {
  const moved = await sql`
    UPDATE users
    SET phone_hmac = NULL, phone_last4 = NULL, phone_verified_at = NULL
    WHERE phone_hmac = ${hmac} AND id <> ${userId}
    RETURNING id
  `;
  const movedFromUserIds = moved.map((r) => r.id as string);

  try {
    await sql`
      UPDATE users
      SET phone_hmac = ${hmac}, phone_last4 = ${last4}, phone_verified_at = now()
      WHERE id = ${userId}
    `;
  } catch (error) {
    if (uniqueViolationConstraint(error) !== "idx_users_phone_hmac") throw error;
    return { ok: false, movedFromUserIds };
  }
  return { ok: true, movedFromUserIds };
}

/**
 * Remove the caller's phone: all three columns, at once. The withdraw-consent
 * control.
 *
 * The keyed hash is also the key of two limiter counters (the per-number one
 * and this account's per-number pair), so those rows go too: "removed" should
 * not leave the hash sitting in another table. Best effort, after the columns
 * are cleared — a failed tidy-up must not make Remove fail, and anything left
 * is swept within 30 days like every other limiter row.
 */
export async function clearPhone(userId: string): Promise<void> {
  const before = await sql`SELECT phone_hmac FROM users WHERE id = ${userId}`;
  const old = (before[0]?.phone_hmac as string | null | undefined) ?? null;

  await sql`
    UPDATE users
    SET phone_hmac = NULL, phone_last4 = NULL, phone_verified_at = NULL
    WHERE id = ${userId}
  `;

  if (!old) return;
  try {
    await sql`
      DELETE FROM rate_limit_hits
      WHERE (scope = 'phone-send:number' AND key = ${old})
         OR (scope = 'phone-send:pair' AND key = ${userId + ":" + old})
    `;
  } catch {
    /* see above */
  }
}
/* --- Marketing-mail opt-out ------------------------------------------------
 *
 * `users.marketing_opt_out_at` (NULL = may receive promotional mail) and
 * `users.unsubscribe_token`, a per-user random value minted on first use.
 * Callers live in `lib/unsubscribe.ts`; account mail never reads either.
 */

/** The user's unsubscribe token, minting it on first use. Null if no such user. */
export async function getOrCreateUnsubscribeToken(
  userId: string,
  candidate: string,
): Promise<string | null> {
  // Only writes when empty, so two racing callers converge on one value.
  await sql`
    UPDATE users SET unsubscribe_token = ${candidate}
    WHERE id = ${userId} AND unsubscribe_token IS NULL
  `;
  const rows = await sql`SELECT unsubscribe_token FROM users WHERE id = ${userId}`;
  return (rows[0]?.unsubscribe_token as string | null | undefined) ?? null;
}

/** Resolves a token to a user id and current opt-out state, or null. */
export async function findUserByUnsubscribeToken(
  token: string,
): Promise<{ userId: string; token: string; optedOut: boolean } | null> {
  const rows = await sql`
    SELECT id, unsubscribe_token, marketing_opt_out_at
    FROM users WHERE unsubscribe_token = ${token}
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    userId: row.id as string,
    token: row.unsubscribe_token as string,
    optedOut: row.marketing_opt_out_at != null,
  };
}

/** Idempotent: keeps the original timestamp if already opted out. */
export async function setMarketingOptOut(userId: string, optedOut: boolean): Promise<void> {
  if (optedOut) {
    await sql`
      UPDATE users SET marketing_opt_out_at = now()
      WHERE id = ${userId} AND marketing_opt_out_at IS NULL
    `;
  } else {
    await sql`UPDATE users SET marketing_opt_out_at = NULL WHERE id = ${userId}`;
  }
}

export async function isMarketingOptedOut(userId: string): Promise<boolean> {
  const rows = await sql`SELECT marketing_opt_out_at FROM users WHERE id = ${userId}`;
  return rows[0]?.marketing_opt_out_at != null;
}

/* ---------- notification center ---------- */

/**
 * When this user last opened the notification center, or null if never.
 * Author-scoped by construction: it reads the caller's own row only.
 */
export async function getNotificationsSeenAt(userId: string): Promise<string | null> {
  const rows = await sql`SELECT notifications_seen_at FROM users WHERE id = ${userId}`;
  const v = rows[0]?.notifications_seen_at as string | null | undefined;
  return v ? new Date(v).toISOString() : null;
}

/**
 * "Mark all read": moves the floor to now. Per-row reads are all at or before
 * now (markNotificationsRead clamps them), so the floor covers every one of
 * them and the caller's rows are dropped to keep the table small.
 */
export async function markNotificationsSeen(userId: string): Promise<void> {
  await sql`UPDATE users SET notifications_seen_at = now() WHERE id = ${userId}`;
  try {
    await sql`DELETE FROM notification_reads WHERE user_id = ${userId}`;
  } catch {
    // Table not migrated yet: nothing to prune.
  }
}

/**
 * When each notification row was last clicked, keyed by the center's row key
 * (`up:<postId>`, `comment:<id>`, `heart:<post>:<user>`, `req:<id>`). Only the
 * caller's own rows. Before the `notification_reads` migration has run this
 * returns {} and the center falls back to the `notifications_seen_at` floor.
 */
export async function getNotificationReads(userId: string): Promise<Record<string, string>> {
  try {
    const rows = await sql`
      SELECT key, read_at FROM notification_reads WHERE user_id = ${userId}
    `;
    const out: Record<string, string> = {};
    for (const r of rows) out[r.key as string] = new Date(r.read_at as string).toISOString();
    return out;
  } catch {
    return {};
  }
}

/**
 * Mark rows read for the caller. `at` is the newest event time the client was
 * showing for that row — stored instead of now() so an upvote that landed
 * after the list was drawn still counts as unread — clamped to now() so a
 * future time cannot pre-read events, and never moved backwards. Keys must be
 * de-duplicated by the caller. Returns false if the table does not exist yet.
 */
export async function markNotificationsRead(
  userId: string,
  items: { key: string; at: string | null }[],
): Promise<boolean> {
  if (items.length === 0) return true;
  const keys = items.map((i) => i.key);
  const ats = items.map((i) => i.at);
  try {
    await sql`
      INSERT INTO notification_reads (user_id, key, read_at)
      SELECT ${userId}, t.k, LEAST(COALESCE(t.a, now()), now())
      FROM unnest(${keys}::text[], ${ats}::timestamptz[]) AS t(k, a)
      ON CONFLICT (user_id, key)
      DO UPDATE SET read_at = GREATEST(notification_reads.read_at, EXCLUDED.read_at)
    `;
    return true;
  } catch {
    return false;
  }
}

/**
 * Try next, computed from the person's own plates (2026-11-30, SPEC probe/for-me/try-next-auto/SPEC.md).
 *
 * The person-independent half is the `try_next_pool` table; the person-dependent half is lib/tryNext.ts.
 * Only the accounts in lib/forMeGate.ts get computed picks until this flag is flipped on Calvin's say.
 */
export const TRY_NEXT_AUTO_EVERYONE = true;

const TN_COLS =
  "t.id, t.restaurant, t.rkey, t.dish, t.dkey, t.description, t.section, t.s, " +
  Array.from({ length: 41 }, (_, k) => `t.z${k}`).join(", ") +
  ", t.novel, t.near, t.known, t.bigchain, t.meat, t.fmt";

function tnPoolRow(r: Record<string, unknown>): PoolRow {
  return {
    id: Number(r.id),
    restaurant: String(r.restaurant),
    rkey: String(r.rkey),
    dish: String(r.dish),
    dkey: String(r.dkey),
    description: (r.description as string | null) ?? "",
    section: (r.section as string | null) ?? null,
    s: (r.s as unknown[]).map(Number),
    z: Array.from({ length: 41 }, (_, k) => Number(r[`z${k}`])),
    novel: Number(r.novel),
    near: Number(r.near),
    known: !!r.known,
    bigchain: !!r.bigchain,
    meat: !!r.meat,
    fmt: String(r.fmt),
  };
}

/* How many of each cuisine sit in the 1,524 hand-scored menu dishes the wheel is measured against
   (probe compute.mjs `base`); 345 more are coffee, drinks and desserts, which never count as a cuisine. */
const WORLD_BASE = 1524;
const WORLD_COUNTS: Record<string, number> = {
  american: 373, mexican: 305, japanese: 118, italian: 116, chinese: 69, vietnamese: 26, thai: 25, mediterranean: 23,
  indian: 22, other: 15, "middle-eastern": 15, korean: 14, hawaiian: 14, "seafood-generic": 13, "bbq-southern": 11,
  "latin-other": 7, french: 5, "european-other": 4, caribbean: 1, filipino: 1, spanish: 1, "southeast-asian-other": 1,
};
/* The app's restaurant cuisines in those terms. Coffee, juice and bakeries are left out on purpose. */
const WORLD_CUISINE: Record<string, string> = {
  Mexican: "mexican", American: "american", Japanese: "japanese", Pizza: "italian", Bars: "american",
  "Breakfast & Brunch": "american", Sandwiches: "american", Mediterranean: "mediterranean", Italian: "italian",
  Chinese: "chinese", Seafood: "seafood-generic", Burgers: "american", Thai: "thai", Vietnamese: "vietnamese",
  Chicken: "american", Asian: "southeast-asian-other", Indian: "indian", BBQ: "bbq-southern", Hawaiian: "hawaiian",
  Korean: "korean", Steakhouse: "american", "Latin American": "latin-other", Vegetarian: "other", French: "french",
  "Fast Food": "american", African: "other",
};

/** "World foods": how many cuisines these plates span against the same number of menu dishes drawn at random, as a z-score. */
function worldFoodsZ(n: number, distinct: number): number {
  const p = Object.values(WORLD_COUNTS).map((c) => c / WORLD_BASE);
  const q = p.map((x) => Math.pow(1 - x, n));
  const mean = q.reduce((s, x) => s + (1 - x), 0);
  let v = q.reduce((s, x) => s + x * (1 - x), 0);
  for (let i = 0; i < p.length; i++)
    for (let j = 0; j < p.length; j++) if (i !== j) v += Math.pow(1 - p[i] - p[j], n) - q[i] * q[j];
  return v > 1e-9 ? (distinct - mean) / Math.sqrt(v) : 0;
}

/**
 * The flavor wheel worked out from scored plates, the way the hand-built ones were: every flavor's lean
 * against the menu baseline, weighted by the ratings, plus the World foods line. Null when fewer than a
 * few plates could be scored.
 */
async function scoredWheelFor(
  userId: string,
  posts: readonly WheelSource[],
  snapshot: FlavorWheel | undefined,
): Promise<FlavorWheel | null> {
  const rated = tnRated(posts);
  if (rated.length === 0) return null;
  const { plates, reads } = await tnPlatesFor(userId, rated);
  if (plates.length < MIN_PLATES) return null;
  const idOf = new Map<string, string>();
  for (const p of posts) if (p.restaurant?.trim() && p.restaurantId) idOf.set(tnNorm(p.restaurant), p.restaurantId);
  const ids = Array.from(new Set(idOf.values()));
  const cuisineOf = new Map<string, string>();
  if (ids.length > 0) {
    const rows = await sql`SELECT id, cuisine FROM restaurants WHERE id = ANY(${ids})`;
    for (const r of rows) if (r.cuisine) cuisineOf.set(String(r.id), String(r.cuisine));
  }
  const cuisines = new Set<string>();
  for (const m of plates) {
    const c = WORLD_CUISINE[cuisineOf.get(idOf.get(tnNorm(m.restaurant)) ?? "") ?? ""];
    if (c) cuisines.add(c);
  }
  const wz = worldFoodsZ(plates.length, cuisines.size);
  const wheel: FlavorWheel["wheel"] = [
    ...wheelOf(plates, WHEEL_CONSTS).res,
    ["World foods", +(wz / 10).toFixed(2), +wz.toFixed(2)],
  ];
  wheel.sort((a, b) => b[1] - a[1] || b[2] - a[2]);
  const sentence = (w: string[]) => (w.length > 1 ? `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}` : (w[0] ?? ""));
  const flavors: FlavorWheel["flavors"] = {};
  for (const m of plates) {
    const key = `${m.restaurant}|${m.dish}`;
    const shown = shownScores(m.s);
    const fl = TN_AX.map((x, a): [string, number] => [TN_LABEL[x], +shown[a].toFixed(1)])
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const read =
      snapshot?.flavors[key]?.read ??
      reads.get(key) ??
      `${m.dish} at ${m.restaurant}. Reads as ${sentence(fl.slice(0, 5).map(([n]) => n.toLowerCase()))}.`;
    flavors[key] = { read, fl };
  }
  return { wheel, flavors, next: [] };
}

type TnRated = { id?: string; restaurantId?: string | null; restaurant: string; dish: string; rating: number | null };

/** A person's named plates, ratings on the 0-100 scale (a pre-2026 restaurant review carries 1-5 stars). */
const tnRated = (posts: readonly WheelSource[]): TnRated[] =>
  posts
    .filter((p) => p.restaurant?.trim() && p.dishName?.trim() && !/forgot the name/i.test(p.dishName))
    .map((p) => ({
      id: p.id ?? undefined,
      restaurantId: p.restaurantId ?? null,
      restaurant: p.restaurant!.trim(),
      dish: p.dishName!.trim(),
      rating: typeof p.rating === "number" ? (p.ratingKind === "restaurant" ? p.rating * 20 : p.rating) : null,
    }));

/**
 * The scored plates behind both the flavor wheel and Try next: one 41-flavor vector per post. `reads`
 * holds the menu description for posts matched to a named dish on the restaurant's own menu, and
 * `beenKeys` the restaurants of posts that could not be scored at all.
 */
/**
 * The menu number a normalized dish name starts with, or null. A post: "13", "no 13", "number 13",
 * "13 pho tai" (rest "pho tai"). A menu item (`menu` true) may also carry a one- or two-letter section
 * code: "p13 rare steak", "c 13 combo". Up to three digits, so "2024 special" or "12oz" is not a number.
 */
export function tnMenuNumber(k: string, menu = false): { n: number; rest: string } | null {
  const m = (menu ? /^(?:[a-z]{1,2} ?)?0*(\d{1,3})(?: (.*))?$/ : /^(?:(?:no|number|num) )?0*(\d{1,3})(?: (.*))?$/).exec(k);
  return m ? { n: Number(m[1]), rest: (m[2] ?? "").trim() } : null;
}

/** A user-supplied dish description's flavor vector, by post id. The table may not exist yet: then there are none. */
async function tnNotesFor(ids: readonly string[]): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (ids.length === 0) return out;
  try {
    const rows = await sql`SELECT post_id, s FROM post_flavor_notes WHERE post_id = ANY(${[...ids]}) AND s IS NOT NULL`;
    for (const r of rows) {
      const s = (r.s as unknown[]).map(Number);
      if (s.length === 41 && s.every(Number.isFinite)) out.set(String(r.post_id), s);
    }
  } catch {
    /* no table yet */
  }
  return out;
}

/** Menu sections that are not the food list, for counting a menu number by position. */
const TN_DRINK_SECTION = /beverage|drink|coffee|tea\b|juice|smoothie|cocktail|beer|wine|soda|shake|boba/i;

type TnResolved = { s: number[] | null; source: "user" | "menu" | "name" | "none"; unknown: boolean; read?: string };
type TnCand = { s: number[]; sim: number; d: string; k: string; sec: string };

/**
 * A dish's stored grade from its name. `dish_haiku_scores` is a model's read of every food dish that has
 * no menu description (2026-12-10); `dish_name_scores` is the word-rule read, kept for drinks, which the
 * model run left out. `s` null means the dish was looked at and deliberately left ungraded (a made-up
 * name, an add-on, an "of the day"), which is an answer: nothing further down may guess at it.
 * `partial` means only the certain flavors are there.
 */
type TnStored = { s: number[] | null; partial: boolean };
function tnStoredOf(x: Record<string, unknown>): TnStored | null {
  const vec = (v: unknown): number[] | null => {
    const s = Array.isArray(v) ? v.map(Number) : [];
    return s.length === 41 && s.every(Number.isFinite) && s.some((n) => n > 0) ? s : null;
  };
  if (typeof x.status === "string") return { s: x.status === "ok" || x.status === "partial" ? vec(x.hs) : null, partial: x.status !== "ok" };
  if (typeof x.kind === "string") return { s: x.kind === "scored" || x.kind === "partial" ? vec(x.ns) : null, partial: x.kind !== "scored" };
  return null;
}

/**
 * What one menu section's scored dishes agree on, for a dish pinned to that section (a bare menu number
 * whose own row has no score). A flavor is kept when at least 80% of the section has it, at the strength
 * 80% of them reach. It needs five dishes: with one or two, "80% agree" just copies them. Only ever the
 * dish's own section, never the whole restaurant.
 */
const TN_MIN_CANDIDATES = 5;
function tnConfident(cands: readonly number[][]): number[] | null {
  const n = cands.length;
  if (n < TN_MIN_CANDIDATES) return null;
  const s = new Array<number>(41).fill(0);
  for (let a = 0; a < 41; a++) {
    const col = cands.map((c) => c[a]).sort((x, y) => x - y);
    if (col.filter((v) => v > 0).length / n >= 0.8) s[a] = col[Math.floor(0.2 * n)];
  }
  return s.some((v) => v > 0) ? s : null;
}

/** Stored name grades for (restaurant, dish) pairs, by position. The grade tables may not exist: then there are none. */
async function tnNameGrades(rids: readonly (string | null)[], rests: readonly string[], folds: readonly string[]): Promise<Map<number, TnStored>> {
  const out = new Map<number, TnStored>();
  if (folds.length === 0) return out;
  try {
    const rows = await sql`
      SELECT DISTINCT ON (q.i) q.i, h.status, h.s AS hs, n.kind, n.s AS ns
      FROM unnest(${folds.map((_, j) => j)}::int[], ${[...rids]}::text[], ${[...rests]}::text[], ${[...folds]}::text[]) AS q(i, rid, rest, fold)
      JOIN dishes d ON d.name_folded = q.fold
      JOIN restaurants r ON r.id = d.restaurant_id AND (r.id::text = q.rid OR (q.rid IS NULL AND lower(r.name) = lower(q.rest)))
      LEFT JOIN dish_haiku_scores h ON h.dish_id = d.id::text
      LEFT JOIN dish_name_scores n ON n.dish_id = d.id::text
      WHERE h.dish_id IS NOT NULL OR n.dish_id IS NOT NULL
      ORDER BY q.i, (h.status = 'ok') DESC NULLS LAST, (h.status = 'partial') DESC NULLS LAST, (n.kind = 'scored') DESC NULLS LAST`;
    for (const x of rows as Record<string, unknown>[]) {
      const g = tnStoredOf(x);
      if (g) out.set(Number(x.i), g);
    }
  } catch {
    /* no grade tables yet */
  }
  return out;
}

/**
 * One flavor vector per post, best source first: the person's own dish description; the same dish at the
 * same restaurant (a bare menu number counts as that item, by code on the pool row or else by its position
 * on the saved menu); that dish's stored grade from its name; the closest named dish on that restaurant's
 * menu; and last the words of the name itself. Never another restaurant's dishes, and never an average of
 * the restaurant: that step read no part of the name and scored a Coke as Carbs and Meat (2026-12-10).
 */
async function tnResolve(rated: readonly TnRated[]): Promise<TnResolved[]> {
  const out: TnResolved[] = rated.map(() => ({ s: null, source: "none", unknown: false }));
  const notes = await tnNotesFor(rated.map((r) => r.id).filter((x): x is string => !!x));
  const open: number[] = [];
  rated.forEach((r, i) => {
    const n = r.id ? notes.get(r.id) : undefined;
    if (n) out[i] = { s: n, source: "user", unknown: false };
    else open.push(i);
  });
  if (open.length === 0) return out;
  const rk = open.map((i) => tnNorm(rated[i].restaurant));
  const dk = open.map((i) => tnNorm(rated[i].dish));
  const here = await sql`
    SELECT q.i, t.s, t.description, t.dkey, t.section, similarity(t.dkey, q.dkey) AS sim
    FROM unnest(${open.map((_, j) => j)}::int[], ${rk}::text[], ${dk}::text[]) AS q(i, rkey, dkey)
    JOIN try_next_pool t ON t.rkey = q.rkey`;
  const by = new Map<number, TnCand[]>();
  for (const x of here as Record<string, unknown>[]) {
    const s = (x.s as unknown[]).map(Number);
    if (s.length !== 41) continue;
    const l = by.get(Number(x.i)) ?? [];
    l.push({ s, sim: Number(x.sim), d: typeof x.description === "string" ? x.description.trim() : "", k: typeof x.dkey === "string" ? x.dkey : "", sec: typeof x.section === "string" ? tnNorm(x.section) : "" });
    by.set(Number(x.i), l);
  }
  const stored = await tnNameGrades(open.map((i) => rated[i].restaurantId ?? null), open.map((i) => rated[i].restaurant), open.map((i) => tnFoldName(rated[i].dish)));
  const named = (g: TnStored): TnResolved => (g.s ? { s: g.s, source: "name", unknown: g.partial } : { s: null, source: "none", unknown: false });
  const avg = (vs: number[][]) => vs[0].map((_, k) => vs.reduce((t, v) => t + v[k], 0) / vs.length);
  for (let j = 0; j < open.length; j++) {
    const i = open[j];
    const r = rated[i];
    const h = (by.get(j) ?? []).sort((x, y) => y.sim - x.sim);
    const menu = (c: TnCand[], read = true): TnResolved => ({ s: c.length === 1 ? c[0].s : avg(c.map((x) => x.s)), source: "menu", unknown: false, read: read && c[0].d ? c[0].d : undefined });
    /* A post named by its menu number ("#13", "No. 13", "13 pho tai") means that restaurant's item 13,
       which menus write as "P13. RARE STEAK…", "13. …" or "#13 …". Its name looks nothing like "13" to
       the similarity match, and a city-wide step once borrowed some other restaurant's "13" (a pho scored
       as a chicken curry, 2026-12-07). So: the number on this menu's own codes; else the Nth dish of its
       saved menu, food sections only. */
    const num = tnMenuNumber(dk[j]);
    const coded = num ? h.filter((x) => tnMenuNumber(x.k, true)?.n === num.n) : [];
    if (num && coded.length > 0) {
      const best = num.rest ? Math.max(...coded.map((x) => x.sim)) : 0;
      out[i] = menu(num.rest ? coded.filter((x) => x.sim >= best - 0.1) : coded);
      continue;
    }
    if (num && !num.rest && r.restaurantId) {
      try {
        const rows = await sql`
          SELECT d.name, d.section, g.status, g.s AS hs, n.kind, n.s AS ns
          FROM dishes d LEFT JOIN dish_haiku_scores g ON g.dish_id = d.id::text LEFT JOIN dish_name_scores n ON n.dish_id = d.id::text
          WHERE d.restaurant_id = ${r.restaurantId} ORDER BY d.sort_order, d.id`;
        const food = (rows as Record<string, unknown>[]).filter((d) => !TN_DRINK_SECTION.test(String(d.section ?? "")));
        const hit = food[num.n - 1];
        const key = hit ? tnNorm(String(hit.name)) : "";
        const row = key ? h.find((x) => x.k === key) : undefined;
        if (row) {
          out[i] = menu([row]);
          continue;
        }
        const g = hit ? tnStoredOf(hit) : null;
        if (g) {
          out[i] = named(g);
          continue;
        }
        const sec = hit ? tnNorm(String(hit.section ?? "")) : "";
        const peers = sec ? tnConfident(h.filter((x) => x.sec === sec).map((x) => x.s)) : null;
        if (peers) {
          out[i] = { s: peers, source: "menu", unknown: true };
          continue;
        }
      } catch {
        /* no menu to count */
      }
    }
    const typed = !num || !!num.rest;
    /* The same dish, described on the menu: the best read there is. */
    if (typed && h.length > 0 && h[0].sim >= 0.9) {
      out[i] = menu([h[0]]);
      continue;
    }
    /* The same dish with no description: its stored grade, or its stored "cannot be graded". */
    const g = stored.get(j);
    if (g) {
      out[i] = named(g);
      continue;
    }
    if (typed && h.length > 0 && h[0].sim >= 0.4) {
      out[i] = menu([h[0]]);
      continue;
    }
    /* Not on the saved menu at all: what the words of the name say, and only what they say. */
    if (typed) {
      const w = readDishName(r.dish, undefined, r.restaurant);
      if ((w.kind === "scored" || w.kind === "partial") && w.s.some((v) => v > 0)) out[i] = { s: w.s, source: "name", unknown: w.kind === "partial" };
    }
  }
  return out;
}

async function tnPlatesFor(
  userId: string,
  rated: readonly TnRated[],
): Promise<{ plates: TryNextPlate[]; beenKeys: string[]; reads: Map<string, string> }> {
  const own = TRY_NEXT_DATA[userId];
  const reads = new Map<string, string>();
  /* Plates: the hand-scored vector where the account has one, otherwise the pool table's. */
  const left = [...(own?.plates ?? [])];
  const plates: TryNextPlate[] = [];
  const lookup: TnRated[] = [];
  for (const r of rated) {
    const i = left.findIndex((m) => tnNorm(m.restaurant) === tnNorm(r.restaurant) && tnNorm(m.dish) === tnNorm(r.dish));
    if (i >= 0) {
      const [m] = left.splice(i, 1);
      plates.push({ restaurant: r.restaurant, dish: r.dish, rating: r.rating, adj: m.rating === r.rating ? m.adj : undefined, s: m.s });
    } else lookup.push(r);
  }
  const beenKeys: string[] = [];
  if (lookup.length > 0) {
    const res = await tnResolve(lookup);
    lookup.forEach((r, i) => {
      const x = res[i];
      if (x.s) {
        plates.push({ restaurant: r.restaurant, dish: r.dish, rating: r.rating, s: x.s });
        if (x.read) reads.set(`${r.restaurant}|${r.dish}`, x.read);
      } else beenKeys.push(tnNorm(r.restaurant));
    });
  }
  return { plates, beenKeys, reads };
}

export type PostFlavors = {
  bars: { key: string; label: string; v: number }[];
  unknown: boolean;
  source: "user" | "menu" | "name" | "none";
};

/** One post's flavor bars exactly as the wheel reads it (see tnResolve). Null when the post has no named dish. */
export async function getPostFlavors(postId: string): Promise<PostFlavors | null> {
  try {
    const rows = await sql`
      SELECT p.user_id, p.restaurant, p.restaurant_id, p.dish_name FROM posts p WHERE p.id = ${postId}`;
    const p = rows[0];
    if (!p || !String(p.restaurant ?? "").trim() || !String(p.dish_name ?? "").trim()) return null;
    const r: TnRated = { id: postId, restaurant: String(p.restaurant).trim(), dish: String(p.dish_name).trim(), rating: null, restaurantId: (p.restaurant_id as string | null) ?? null };
    let x: TnResolved = { s: null, source: "none", unknown: false };
    const own = TRY_NEXT_DATA[String(p.user_id)];
    const m = own?.plates.find((q) => tnNorm(q.restaurant) === tnNorm(r.restaurant) && tnNorm(q.dish) === tnNorm(r.dish));
    const notes = await tnNotesFor([postId]);
    if (notes.has(postId)) x = { s: notes.get(postId)!, source: "user", unknown: false };
    else if (m) x = { s: m.s, source: "menu", unknown: false };
    else x = (await tnResolve([r]))[0];
    if (!x.s) return { bars: [], unknown: false, source: "none" };
    const shown = shownScores(x.s);
    const bars = TN_AX.map((k, a) => ({ key: k, label: TN_LABEL[k], v: Math.min(10, Math.round(shown[a])) }))
      .filter((b) => b.v > 0)
      .sort((a, b) => b.v - a.v)
      .slice(0, 8);
    return { bars, unknown: x.unknown, source: x.source };
  } catch {
    return null;
  }
}

/**
 * The person's Try next cards, or null when they cannot be computed (no plates with flavor scores, the
 * pool table is missing, any failure). Callers fall back to what they showed before.
 *
 * Plates come from lib/tryNextData.ts for the five hand-scored accounts and from the pool table, by
 * (restaurant, dish) name, for everything else. A post with no match adds nothing to the profile but its
 * restaurant still counts as "been". Picks are cached in `try_next_cache` and recomputed only when the
 * person's posts or the formula version change.
 */
/**
 * Filters on the Discover picks (Calvin 2026-12-14): they narrow which dishes the formula may pick from, and the
 * cards are still ranked by taste. Price is the dish's own menu price, matched by restaurant and folded name;
 * a dish with no readable price is left out once a price filter is on. Quick bite is restaurant_kind q;
 * sit-down is t or u. A filtered call neither reads nor writes try_next_cache, which holds the unfiltered 12.
 */
export type TryNextFilters = {
  near?: { lat: number; lng: number; miles: number };
  price?: "lo" | "mid" | "hi";
  kind?: "quick" | "sit";
};

export async function getTryNextFor(
  userId: string,
  posts: readonly WheelSource[],
  filters: TryNextFilters = {},
): Promise<FlavorWheel["next"] | null> {
  const filtered = !!(filters.near || filters.price || filters.kind);
  try {
    const own = TRY_NEXT_DATA[userId];
    const rated = tnRated(posts);
    if (rated.length === 0) return null;
    const fb: TryNextFeedback = { ...(own?.feedback ?? {}) };
    /* Looks good / Not for me taps. Only keys that have entries are added, so everyone without reactions keeps their old signature. */
    const rx = await tnReactionsFor(userId);
    if (rx.wanted.length) fb.wanted = rx.wanted;
    if (rx.passed.length) fb.passed = rx.passed;
    const notes = await tnNotesFor(rated.map((r) => r.id).filter((x): x is string => !!x));
    const sig = createHash("sha1")
      .update(TRY_NEXT_VERSION + JSON.stringify([rated.map((r) => [tnNorm(r.restaurant), tnNorm(r.dish), r.rating]), fb]) + (notes.size ? JSON.stringify([...notes]) : ""))
      .digest("hex");
    try {
      const hit = await sql`SELECT sig, next FROM try_next_cache WHERE user_id = ${userId}`;
      if (!filtered && hit[0] && hit[0].sig === sig && Array.isArray(hit[0].next) && hit[0].next.length > 0) {
        return hit[0].next as FlavorWheel["next"];
      }
    } catch {
      /* no cache table yet: compute every time */
    }

    const { plates, beenKeys } = await tnPlatesFor(userId, rated);
    if (plates.length === 0) return null;

    /* The dishes feedback names, whether or not they are eligible picks. */
    const fbKeys = [fb.liked, fb.okay, fb.disliked, fb.seen, fb.wanted, fb.passed]
      .flatMap((l) => l ?? [])
      .map((e) => {
        const [dish, spot] = e.split(" @ ");
        return `${tnNorm(dish)}@${tnNorm(spot ?? "")}`;
      });
    const fbRows: PoolRow[] =
      fbKeys.length > 0
        ? (
            await sql.query(
              `SELECT ${TN_COLS} FROM try_next_pool t WHERE (t.dkey || '@' || t.rkey) = ANY($1) ORDER BY t.id`,
              [fbKeys],
            )
          ).map(tnPoolRow)
        : [];

    const P = prepTryNext({ plates, beenKeys, feedback: fb, wheel: WHEEL_CONSTS }, fbRows);
    /* Raw fit is summed in the database; the top 3000 come back whole for the in-process rerank. */
    const params: unknown[] = [];
    const bind = (v: unknown) => {
      params.push(v);
      return "$" + params.length;
    };
    const terms = Object.entries(P.prof)
      .filter(([, w]) => Number.isFinite(w) && w !== 0)
      .map(([k, w]) => `(${w})*LEAST(${ZCAP}, GREATEST(${-ZCAP}, t.z${Number(k)}))`);
    /* The best dishes of each kind the person gets cards for: about 3,600 rows, shared out by slots. */
    /* A filtered run already has a narrow pool, so it takes a third of the rows: the payload is most of its time. */
    const [tnMin, tnTotal] = filtered ? [200, 1200] : [600, 3600];
    const tnLimits = P.slots.map((n) => (n > 0 ? Math.max(tnMin, Math.round((tnTotal * n) / 12)) : 0));
    const where = [
      "t.eligible",
      "(t.restaurant_id IS NULL OR (r.id IS NOT NULL AND r.listed AND r.market = 'sd' AND r.hold_reason IS NULL AND r.lat IS NOT NULL AND r.lng IS NOT NULL))",
      `NOT (t.rkey = ANY(${bind([...P.been])}))`,
      `NOT ((t.dkey || '@' || t.rkey) = ANY(${bind([...P.gone])}))`,
    ];
    if (P.needMeat) where.push(`(${kindSql()}) <> 3`);
    for (const a of P.avoidAx) where.push(`t.s[${Number(a) + 1}] < 6`);
    if (fb.niche) where.push("NOT t.bigchain");
    if (filters.near) {
      const { lat, lng, miles } = filters.near;
      const la = bind(lat);
      where.push(
        `r.id IS NOT NULL AND 69.0 * sqrt(power(r.lat - ${la}::float8, 2) + power((r.lng - ${bind(lng)}::float8) * cos(radians(${la}::float8)), 2)) <= ${bind(miles)}::float8`,
      );
    }
    if (filters.kind) {
      where.push(
        `EXISTS (SELECT 1 FROM restaurant_kind rk WHERE rk.restaurant_id = t.restaurant_id AND rk.kind = ANY(${bind(filters.kind === "quick" ? ["q"] : ["t", "u"])}))`,
      );
    }
    /* Price is looked up only for the best 2,000 of each kind by raw fit, after every other filter, so a run reads
       about 8,000 menu prices instead of folding the whole menu table. Most match dishes.name_folded on its index; the
       fold is the fallback for the tenth that differ ("&" against "and"). A dish with no readable price drops out. */
    const priceCond = !filters.price
      ? ""
      : filters.price === "lo"
        ? "dp.price < 15"
        : filters.price === "mid"
          ? "dp.price >= 15 AND dp.price <= 30"
          : "dp.price > 30";
    for (const a of (fb.avoid ?? []).map(tnNorm)) where.push(`position(${bind(a)} in t.rkey) = 0`);
    /* Ranked on light rows (id, fit, kind) and only the rows that survive the per-kind limit are fetched whole:
       windowing 100,000 rows that carry all 41 scores was most of the query's time. */
    const light = `SELECT t.id, t.restaurant_id AS prid, t.dkey, (${terms.join(" + ") || "0"}) AS raw, (${kindSql()}) AS kind
             FROM try_next_pool t LEFT JOIN restaurants r ON r.id = t.restaurant_id
             WHERE ${where.join(" AND ")}`;
    const ranked = priceCond
      ? `SELECT w.id, w.raw, w.kind FROM (
           SELECT v.*, row_number() OVER (PARTITION BY v.kind ORDER BY v.raw DESC, v.id) AS r0 FROM (${light}) v WHERE v.kind >= 0
         ) w CROSS JOIN LATERAL (
           SELECT COALESCE(
             (SELECT min(NULLIF(substring(d.price from '[0-9]+(?:\\.[0-9]+)?'), '')::numeric) FROM dishes d WHERE d.name_folded = w.dkey AND d.restaurant_id = w.prid),
             (SELECT min(NULLIF(substring(d.price from '[0-9]+(?:\\.[0-9]+)?'), '')::numeric) FROM dishes d
              WHERE d.restaurant_id = w.prid AND btrim(regexp_replace(lower(d.name), '[^a-z0-9]+', ' ', 'g')) = w.dkey)
           ) AS price
         ) dp WHERE w.r0 <= 2000 AND ${priceCond}`
      : `SELECT v.id, v.raw, v.kind FROM (${light}) v WHERE v.kind >= 0`;
    const cand = (
      await sql.query(
        `SELECT ${TN_COLS}, x.raw, x.kind FROM (
           SELECT y.*, row_number() OVER (PARTITION BY y.kind ORDER BY y.raw DESC, y.id) AS rn FROM (${ranked}) y
         ) x JOIN try_next_pool t ON t.id = x.id
         WHERE x.rn <= (ARRAY[${tnLimits.join(", ")}])[x.kind + 1]
         ORDER BY x.raw DESC, x.id`,
        params,
      )
    ).map(tnPoolRow);

    const next = rankTryNext({ plates, beenKeys, feedback: fb, wheel: WHEEL_CONSTS, candidates: cand, feedbackRows: fbRows });
    if (next.length > 0 && !filtered) {
      try {
        await sql`
          INSERT INTO try_next_cache (user_id, sig, next, updated_at)
          VALUES (${userId}, ${sig}, ${JSON.stringify(next)}::jsonb, now())
          ON CONFLICT (user_id) DO UPDATE SET sig = EXCLUDED.sig, next = EXCLUDED.next, updated_at = now()`;
      } catch {
        /* cache is optional */
      }
    }
    return next;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Saved + Try next reactions (2026-12-08, For me users only; SPEC probe/for-me/must-try/SPEC.md).
// Tables: try_next_reactions, saved_restaurants (scripts/migrate.mjs). Feed posts reuse post_saves.
// Everything here is keyed by the session's own user id and never reachable with someone else's.
// ---------------------------------------------------------------------------

/** "dish @ spot" strings the Try next ranking reads, from the person's live reactions. */
async function tnReactionsFor(userId: string): Promise<{ wanted: string[]; passed: string[] }> {
  const out = { wanted: [] as string[], passed: [] as string[] };
  if (!isForMeUser(userId)) return out;
  try {
    const rows = await sql`
      SELECT r.reaction, t.dish, t.restaurant
        FROM try_next_reactions r JOIN try_next_pool t ON t.id = r.pool_id
       WHERE r.user_id = ${userId} AND r.removed_at IS NULL`;
    for (const r of rows) {
      const e = `${String(r.dish).replace(/ @ /g, " ")} @ ${String(r.restaurant).replace(/ @ /g, " ")}`;
      (r.reaction === "want" ? out.wanted : out.passed).push(e);
    }
  } catch {
    /* table not migrated yet: no reactions */
  }
  /* Sorted so the cache signature does not depend on row order. */
  out.wanted.sort();
  out.passed.sort();
  return out;
}

export type SavedCard = { flavors: string[]; from: [string, string] | null; restaurantId: string | null };

/** The pool dish a Try next card names, or null. */
async function tnPoolIdFor(dish: string, spot: string): Promise<number | null> {
  const rows = await sql`SELECT id FROM try_next_pool WHERE dkey = ${tnNorm(dish)} AND rkey = ${tnNorm(spot)} ORDER BY id LIMIT 1`;
  return rows[0] ? Number(rows[0].id) : null;
}

/**
 * Records, replaces or undoes a reaction to a Try next card. "want" is Looks good (needs the card to
 * draw the Saved tile from), "pass" is Not for me, "clear" undoes either. False when the dish is not in the pool.
 */
export async function setTryNextReaction(
  userId: string,
  dish: string,
  spot: string,
  reaction: "want" | "pass" | "clear",
  card: SavedCard | null,
): Promise<boolean> {
  const poolId = await tnPoolIdFor(dish, spot);
  if (poolId == null) return false;
  if (reaction === "clear") {
    await sql`UPDATE try_next_reactions SET removed_at = now() WHERE user_id = ${userId} AND pool_id = ${poolId}`;
    return true;
  }
  await sql`
    INSERT INTO try_next_reactions (user_id, pool_id, reaction, card, created_at, removed_at)
    VALUES (${userId}, ${poolId}, ${reaction}, ${reaction === "want" && card ? JSON.stringify(card) : null}::jsonb, now(), NULL)
    ON CONFLICT (user_id, pool_id) DO UPDATE
      SET reaction = EXCLUDED.reaction, card = EXCLUDED.card, created_at = now(), removed_at = NULL`;
  return true;
}

/** Saves or unsaves a listed restaurant for the person. False when no such restaurant. */
export async function setRestaurantSaved(userId: string, restaurantId: string, saved: boolean): Promise<boolean> {
  if (!saved) {
    await sql`DELETE FROM saved_restaurants WHERE user_id = ${userId} AND restaurant_id = ${restaurantId}`;
    return true;
  }
  const ok = await sql`SELECT 1 FROM restaurants WHERE id = ${restaurantId} AND listed`;
  if (ok.length === 0) return false;
  await sql`INSERT INTO saved_restaurants (user_id, restaurant_id) VALUES (${userId}, ${restaurantId}) ON CONFLICT DO NOTHING`;
  return true;
}

/** Ids only: the cheap read the restaurant page's bookmark uses. */
export async function getSavedRestaurantIds(userId: string): Promise<string[]> {
  try {
    const rows = await sql`SELECT restaurant_id FROM saved_restaurants WHERE user_id = ${userId}`;
    return rows.map((r) => r.restaurant_id as string);
  } catch {
    return [];
  }
}

export type SavedListItem =
  | { kind: "post"; at: string; post: Post; by: string; restaurantId: string | null }
  | { kind: "dish"; at: string; dish: string; spot: string; flavors: string[]; from: [string, string] | null; restaurantId: string | null }
  | { kind: "spot"; at: string; id: string; name: string; area: string; cuisine: string; lat: number | null; lng: number | null; percent: number | null };

/** Everything the person saved, newest first. Posts have no save time, so they sit at the post's own date. */
export async function getSavedFor(userId: string): Promise<SavedListItem[]> {
  const [blocked, postRows, dishRows, spotRows] = await Promise.all([
    getBlockedEitherWayIds(userId).catch(() => [] as string[]),
    sql.query(
      `${POST_SELECT} WHERE p.meal_id IS NULL AND p.id IN (SELECT post_id FROM post_saves WHERE user_id = $1) ORDER BY p.created_at DESC LIMIT 200`,
      [userId],
    ),
    sql`SELECT r.card, r.created_at, t.dish, t.restaurant FROM try_next_reactions r JOIN try_next_pool t ON t.id = r.pool_id
         WHERE r.user_id = ${userId} AND r.reaction = 'want' AND r.removed_at IS NULL ORDER BY r.created_at DESC LIMIT 200`.catch(() => []),
    sql`SELECT s.created_at, x.id, x.name, x.cuisine, x.neighborhood, x.lat, x.lng
          FROM saved_restaurants s JOIN restaurants x ON x.id = s.restaurant_id
         WHERE s.user_id = ${userId} AND x.listed ORDER BY s.created_at DESC LIMIT 200`.catch(() => []),
  ]);
  const items: SavedListItem[] = [];
  const hidden = new Set(blocked);
  const posts = (await hydratePosts(postRows, userId)).filter((p) => !hidden.has(p.userId));
  for (const p of posts) items.push({ kind: "post", at: p.createdAt, post: p, by: p.authorName, restaurantId: p.restaurantId ?? null });
  for (const r of dishRows) {
    const c = (r.card ?? {}) as Partial<SavedCard>;
    items.push({
      kind: "dish",
      at: new Date(r.created_at as string).toISOString(),
      dish: String(r.dish),
      spot: String(r.restaurant),
      flavors: Array.isArray(c.flavors) ? c.flavors.slice(0, 2).map(String) : [],
      from: Array.isArray(c.from) && c.from.length === 2 ? [String(c.from[0]), String(c.from[1])] : null,
      restaurantId: typeof c.restaurantId === "string" ? c.restaurantId : null,
    });
  }
  const scores = await Promise.all(spotRows.map((r) => getRestaurantPlateScore(r.id as string).catch(() => null)));
  spotRows.forEach((r, i) =>
    items.push({
      kind: "spot",
      at: new Date(r.created_at as string).toISOString(),
      id: r.id as string,
      name: r.name as string,
      area: (r.neighborhood as string | null) ?? "",
      cuisine: (r.cuisine as string | null) ?? "",
      lat: r.lat == null ? null : Number(r.lat),
      lng: r.lng == null ? null : Number(r.lng),
      percent: scores[i]?.percent ?? null,
    }),
  );
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

// ---------------------------------------------------------------------------
// One-off "go post" push nudge (app/api/push/nudge). Admin-triggered, sent
// once per campaign per user; marketing_sends is the re-run guard.
// ---------------------------------------------------------------------------

/**
 * Everyone with a live push device who has not posted in `quietDays` days,
 * and who has not already been claimed for `campaign`. `hasPosted` picks the
 * wording: "it's been a minute" makes no sense to someone with no plates.
 */
export async function getPostNudgeAudience(
  campaign: string,
  quietDays: number
): Promise<{ userId: string; hasPosted: boolean }[]> {
  const rows = await sql`
    WITH reach AS (
      SELECT DISTINCT d.user_id
      FROM push_devices d
      JOIN sessions s ON s.token = d.session_token
      WHERE s.expires_at > now()
    ), last AS (
      SELECT r.user_id, (SELECT max(p.created_at) FROM posts p WHERE p.user_id = r.user_id) AS last_post
      FROM reach r
    )
    SELECT l.user_id, (l.last_post IS NOT NULL) AS has_posted
    FROM last l
    WHERE (l.last_post IS NULL OR l.last_post < now() - make_interval(days => ${quietDays}::int))
      AND NOT EXISTS (
        SELECT 1 FROM marketing_sends m WHERE m.user_id = l.user_id AND m.campaign = ${campaign}
      )
  `;
  return rows.map((r) => ({ userId: r.user_id as string, hasPosted: r.has_posted === true }));
}

/** Claims one user for a campaign. False means somebody already sent it. */
export async function claimMarketingSend(userId: string, campaign: string): Promise<boolean> {
  const rows = await sql`
    INSERT INTO marketing_sends (user_id, campaign, provider_id)
    VALUES (${userId}, ${campaign}, 'apns')
    ON CONFLICT (user_id, campaign) DO NOTHING
    RETURNING user_id
  `;
  return rows.length > 0;
}

/* ---------- content-shoot scheduler (team only) ---------- */

/*
 * The team says when they are free in their own words; Claude, run by Calvin
 * on his laptop (scripts/shoots.mjs), reads the replies and books. These
 * functions are everything the app side needs: whether someone owes an answer
 * today (the in-app check-in), saving a reply, the board /m/shoots draws,
 * adding a shoot, and the reads the daily cron makes. None of them books.
 *
 * `users.is_team` is the gate and it is applied here, in the queries, not only
 * in the routes: the board lists team members only, a shoot can only be given
 * team members, and the cron can only ever push to team members. A route that
 * forgot its own check still could not reach anyone else.
 */

export type ShootStatus = "open" | "booked" | "done" | "cancelled";

export type ShootReply = { body: string; at: string };

export type ShootPerson = {
  id: string;
  name: string;
  /** Answered at any point today, Los Angeles time. */
  answeredToday: boolean;
  lastReply: ShootReply | null;
};

export type ShootCard = {
  id: string;
  title: string;
  dueDate: string | null;
  lengthMin: number;
  status: ShootStatus;
  bookedStart: string | null;
  bookedEnd: string | null;
  people: ShootPerson[];
};

/** One line of a person's thread: something they sent, or a booking change on a shoot they are on. */
export type ShootThreadItem =
  | { kind: "reply"; body: string; at: string }
  | { kind: "booked" | "reopened" | "cancelled"; title: string; detail: string | null; at: string };

export type ShootBoard = {
  me: { answeredToday: boolean; thread: ShootThreadItem[] };
  team: { id: string; name: string }[];
  shoots: ShootCard[];
};

/** What the in-app check-in needs to decide whether to take over the screen. */
export type ShootCheckin = {
  due: boolean;
  /** Only shoots booked for today: the check-in confirms the day, it never asks about the week. */
  shoots: { title: string; time: string; lengthMin: number; crew: string[] }[];
};

export async function isTeamMember(userId: string): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM users WHERE id = ${userId} AND is_team`;
  return rows.length > 0;
}

/**
 * Whether this person owes a day-of confirmation: on the team, on a shoot
 * booked for today (Los Angeles), and has not replied since midnight there.
 * Calvin's call (2026-12-19): the week is planned from everyone's general
 * schedules, so nobody is asked "when are you free this week" any more; the
 * check-in only confirms today's shoot and takes changes for today. Anyone
 * else gets `due: false` and nothing about any shoot.
 */
export async function getShootCheckin(userId: string, now: Date = new Date()): Promise<ShootCheckin> {
  const today = laToday(now);
  const rows = await sql`
    SELECT s.id, s.title, s.booked_start, s.booked_end, s.length_min,
           (SELECT coalesce(array_agg(u2.name ORDER BY lower(u2.name)), '{}')
              FROM shoot_people sp2 JOIN users u2 ON u2.id = sp2.user_id AND u2.is_team
             WHERE sp2.shoot_id = s.id AND u2.id <> ${userId}) AS crew,
           (c.answered_at IS NOT NULL
            AND (c.answered_at AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date) AS answered_today
      FROM users u
      JOIN shoot_people sp ON sp.user_id = u.id
      JOIN shoots s ON s.id = sp.shoot_id AND s.status = 'booked'
       AND (s.booked_start AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date
      LEFT JOIN team_checkins c ON c.user_id = u.id
     WHERE u.id = ${userId} AND u.is_team
     ORDER BY s.booked_start
  `;
  if (rows.length === 0) return { due: false, shoots: [] };
  return {
    due: rows[0].answered_today !== true,
    shoots: rows.map((r) => ({
      title: r.title as string,
      time: formatTimeRange(new Date(r.booked_start as string), new Date(r.booked_end as string)),
      lengthMin: Number(r.length_min),
      crew: r.crew as string[],
    })),
  };
}

/** Saves one reply and marks the person as having answered today. */
export async function saveTeamReply(userId: string, body: string): Promise<void> {
  await sql`INSERT INTO team_replies (user_id, body) VALUES (${userId}, ${body})`;
  await sql`
    INSERT INTO team_checkins (user_id, answered_at) VALUES (${userId}, now())
    ON CONFLICT (user_id) DO UPDATE SET answered_at = now()
  `;
}

/** Everything /m/shoots draws, for one team member. */
export async function getShootBoard(userId: string, now: Date = new Date()): Promise<ShootBoard> {
  const today = laToday(now);

  const [team, latest, checkins, shoots, people, mine, events] = await Promise.all([
    sql`SELECT id, name FROM users WHERE is_team ORDER BY lower(name)`,
    sql`SELECT DISTINCT ON (r.user_id) r.user_id, r.body, r.created_at
          FROM team_replies r JOIN users u ON u.id = r.user_id AND u.is_team
         ORDER BY r.user_id, r.created_at DESC`,
    sql`SELECT c.user_id,
               (c.answered_at IS NOT NULL
                AND (c.answered_at AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date) AS answered_today
          FROM team_checkins c JOIN users u ON u.id = c.user_id AND u.is_team`,
    sql`SELECT id, title, to_char(due_date, 'YYYY-MM-DD') AS due_date, length_min, status,
               booked_start, booked_end
          FROM shoots
         WHERE status IN ('open', 'booked')
            OR (status = 'done' AND updated_at > now() - interval '14 days')
         ORDER BY (status = 'done'), due_date NULLS LAST, created_at`,
    sql`SELECT sp.shoot_id, u.id, u.name
          FROM shoot_people sp JOIN users u ON u.id = sp.user_id AND u.is_team
         ORDER BY lower(u.name)`,
    sql`SELECT body, created_at FROM team_replies
         WHERE user_id = ${userId} AND created_at > now() - interval '14 days'
         ORDER BY created_at`,
    sql`SELECT e.kind, e.detail, e.created_at, s.title
          FROM shoot_events e
          JOIN shoots s ON s.id = e.shoot_id
          JOIN shoot_people sp ON sp.shoot_id = e.shoot_id AND sp.user_id = ${userId}
         WHERE e.kind IN ('booked', 'reopened', 'cancelled') AND e.created_at > now() - interval '14 days'
         ORDER BY e.created_at`,
  ]);

  const iso = (v: unknown) => new Date(v as string).toISOString();
  const last = new Map(latest.map((r) => [r.user_id as string, { body: r.body as string, at: iso(r.created_at) }]));
  const answered = new Set(checkins.filter((c) => c.answered_today === true).map((c) => c.user_id as string));

  const cards: ShootCard[] = shoots.map((s) => ({
    id: s.id as string,
    title: s.title as string,
    dueDate: (s.due_date as string | null) ?? null,
    lengthMin: Number(s.length_min),
    status: s.status as ShootStatus,
    bookedStart: s.booked_start ? iso(s.booked_start) : null,
    bookedEnd: s.booked_end ? iso(s.booked_end) : null,
    people: people
      .filter((p) => p.shoot_id === s.id)
      .map((p) => ({
        id: p.id as string,
        name: p.name as string,
        answeredToday: answered.has(p.id as string),
        lastReply: last.get(p.id as string) ?? null,
      })),
  }));

  const thread: ShootThreadItem[] = [
    ...mine.map((r) => ({ kind: "reply" as const, body: r.body as string, at: iso(r.created_at) })),
    ...events.map((e) => ({
      kind: e.kind as "booked" | "reopened" | "cancelled",
      title: e.title as string,
      detail: (e.detail as string | null) ?? null,
      at: iso(e.created_at),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return {
    me: { answeredToday: answered.has(userId), thread },
    team: team.map((t) => ({ id: t.id as string, name: t.name as string })),
    shoots: cards,
  };
}

/**
 * Adds a shoot. People who are not on the team are dropped by the INSERT's
 * own join, so a forged id in the request cannot put an outsider on a shoot.
 * Returns how many people it was given.
 */
export async function createShoot(input: {
  id: string;
  title: string;
  ideaRef: string | null;
  dueDate: string | null;
  lengthMin: number;
  peopleIds: string[];
  createdBy: string;
}): Promise<number> {
  await sql`
    INSERT INTO shoots (id, title, idea_ref, due_date, length_min, created_by)
    VALUES (${input.id}, ${input.title}, ${input.ideaRef}, ${input.dueDate}, ${input.lengthMin}, ${input.createdBy})
  `;
  const added = await sql.query(
    `INSERT INTO shoot_people (shoot_id, user_id)
     SELECT $1, u.id FROM users u WHERE u.id = ANY($2::text[]) AND u.is_team
     ON CONFLICT DO NOTHING RETURNING user_id`,
    [input.id, input.peopleIds],
  );
  await sql`
    INSERT INTO shoot_events (shoot_id, kind, user_id, detail)
    VALUES (${input.id}, 'created', ${input.createdBy}, ${`${added.length} people`})
  `;
  return added.length;
}

/**
 * Team members on a shoot booked for today (Los Angeles), with what the cron
 * needs to decide whether to ask them to confirm or remind them. Shoot titles
 * and the first start time come along for the words.
 */
export async function getTeamToAsk(now: Date = new Date()): Promise<
  { userId: string; titles: string[]; firstStart: string; answeredToday: boolean; askedToday: boolean; remindedToday: boolean }[]
> {
  const today = laToday(now);
  const rows = await sql`
    SELECT u.id,
           array_agg(s.title ORDER BY s.booked_start) AS titles,
           min(s.booked_start) AS first_start,
           bool_or(c.answered_at IS NOT NULL AND (c.answered_at AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date) AS answered_today,
           bool_or(c.asked_at IS NOT NULL AND (c.asked_at AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date) AS asked_today,
           bool_or(c.reminded_at IS NOT NULL AND (c.reminded_at AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date) AS reminded_today
      FROM users u
      JOIN shoot_people sp ON sp.user_id = u.id
      JOIN shoots s ON s.id = sp.shoot_id AND s.status = 'booked'
       AND (s.booked_start AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date
      LEFT JOIN team_checkins c ON c.user_id = u.id
     WHERE u.is_team
     GROUP BY u.id
  `;
  return rows.map((r) => ({
    userId: r.id as string,
    titles: r.titles as string[],
    firstStart: new Date(r.first_start as string).toISOString(),
    answeredToday: r.answered_today === true,
    askedToday: r.asked_today === true,
    remindedToday: r.reminded_today === true,
  }));
}

export async function markTeamPushed(userId: string, kind: "asked" | "reminded"): Promise<void> {
  if (kind === "asked") {
    await sql`
      INSERT INTO team_checkins (user_id, asked_at) VALUES (${userId}, now())
      ON CONFLICT (user_id) DO UPDATE SET asked_at = now()
    `;
  } else {
    await sql`
      INSERT INTO team_checkins (user_id, reminded_at) VALUES (${userId}, now())
      ON CONFLICT (user_id) DO UPDATE SET reminded_at = now()
    `;
  }
}

/**
 * Booking changes waiting to be pushed (written by scripts/shoots.mjs), each
 * with the team members on that shoot. Claimed in the same statement that
 * reads them, so two overlapping cron runs cannot push the same event twice.
 */
export async function claimPendingShootPushes(): Promise<
  { kind: string; title: string; detail: string | null; userIds: string[] }[]
> {
  // Every pending push is claimed, but only today's are returned: a change
  // queued on an earlier day is stale news, and Calvin's rule (2026-12-19) is
  // that nobody is messaged except about a shoot on that day.
  const today = laToday();
  const rows = await sql`
    WITH claimed AS (
      UPDATE shoot_events SET push_pending = false
       WHERE push_pending
       RETURNING id, shoot_id, kind, detail, created_at
    )
    SELECT c.id, c.kind, c.detail, s.title,
           coalesce(array_agg(u.id) FILTER (WHERE u.id IS NOT NULL), '{}') AS user_ids
      FROM claimed c
      JOIN shoots s ON s.id = c.shoot_id
      LEFT JOIN shoot_people sp ON sp.shoot_id = c.shoot_id
      LEFT JOIN users u ON u.id = sp.user_id AND u.is_team
     WHERE (c.created_at AT TIME ZONE 'America/Los_Angeles')::date = ${today}::date
     GROUP BY c.id, c.kind, c.detail, s.title
     ORDER BY c.id
  `;
  return rows.map((r) => ({
    kind: r.kind as string,
    title: r.title as string,
    detail: (r.detail as string | null) ?? null,
    userIds: r.user_ids as string[],
  }));
}
