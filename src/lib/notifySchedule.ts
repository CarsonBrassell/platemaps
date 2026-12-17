import { randomBytes } from "node:crypto";
import { sql } from "@/lib/sqlClient";
import { getOrCreateUnsubscribeToken } from "@/lib/db";
import { appUrl, sendHtmlMail } from "@/lib/mail";
import { pushConfigured, sendPushToUser, type PushMessage } from "@/lib/push";
import { trendingScore } from "@/lib/feedSort";
import { HAVASU_POST_SQL } from "@/lib/havasu";
import { isStoredPhotoUrl } from "@/lib/photos";
import {
  buildInactiveEmail,
  buildWeeklyEmail,
  buildWelcomeEmail,
  type BuiltEmail,
  type DigestData,
} from "@/lib/notifyEmail";

/**
 * Scheduled notifications: welcome email, weekly digest, inactivity nudge,
 * friends push and weekly trending push. One daily cron (api/cron/notify) calls
 * `runNotify`; the sign-up routes call `sendWelcomeEmail`.
 *
 * SAFETY GATE. Unless `NOTIFY_LIVE` is exactly "1", every send (push and email,
 * all five types) goes ONLY to Calvin's account, and everyone else is counted.
 * Gated people are never claimed, so going live later still reaches them.
 *
 * Dedupe: `marketing_sends (user_id, campaign)` is claimed BEFORE sending, so a
 * rerun never double-sends. provider_id records the channel ('apns' | 'email'),
 * which is also how the global rules (one push a day, one marketing email a
 * Pacific week) are enforced across types.
 *
 * Content scope: San Diego only. A restaurant must be listed, not held
 * (`hold_reason IS NULL`), not Denver and not Havasu.
 */

export const CALVIN_ID = "940561ca-05c8-4010-b8a9-f397235378b9";

export const notifyLive = () => process.env.NOTIFY_LIVE === "1";
const mayReceive = (userId: string) => notifyLive() || userId === CALVIN_ID;

// Cadences, each a little under the nominal period so a cron that fires a few
// minutes earlier than yesterday still counts the day as elapsed.
const INACTIVE_AFTER = "7 days";
const NUDGE_EVERY = "6 days 20 hours";
const FRIENDS_EVERY = "2 days 20 hours";
const PUSH_DAY = "20 hours";
const MAX_UNANSWERED_NUDGES = 3;

const NOT_DEMO = `u.email NOT LIKE '%@demo.platemaps.app'`;
/** Restaurant `r` is publishable San Diego content. */
const SD_RESTAURANT = `r.listed AND r.hold_reason IS NULL AND r.market <> 'denver'`;
const REACH = `SELECT DISTINCT d.user_id FROM push_devices d
  JOIN sessions s ON s.token = d.session_token WHERE s.expires_at > now()`;

type Row = Record<string, unknown>;

// ------------------------------------------------------------------ time

const DOW: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function pacificClock(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  const dow = DOW[parts.weekday as string] ?? 1;
  // ISO week of the Pacific calendar date.
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86400000 + 1) / 7);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    dow,
    weekKey: `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`,
  };
}

// ----------------------------------------------------------------- claims

async function claim(userId: string, campaign: string, channel: "apns" | "email"): Promise<boolean> {
  const rows = await sql`
    INSERT INTO marketing_sends (user_id, campaign, provider_id)
    VALUES (${userId}, ${campaign}, ${channel})
    ON CONFLICT (user_id, campaign) DO NOTHING
    RETURNING user_id`;
  return rows.length > 0;
}

/** A send that did not go out gives its claim back so tomorrow's run retries it. */
async function release(userId: string, campaign: string): Promise<void> {
  await sql`DELETE FROM marketing_sends WHERE user_id = ${userId} AND campaign = ${campaign}`;
}

/**
 * Most scheduled emails sent per daily run. Resend's free plan allows 100 a day,
 * and that quota is shared with sign-up verification, password resets and the
 * welcome email, so this leaves them about 20. NOTIFY_EMAIL_DAILY_CAP overrides it.
 */
const EMAIL_DAILY_CAP = Number(process.env.NOTIFY_EMAIL_DAILY_CAP) || 80;

/** Scheduled (non-welcome) emails already sent in the last PUSH_DAY. */
async function emailsSentRecently(): Promise<number> {
  const rows = await sql.query(
    `SELECT count(*)::int AS n FROM marketing_sends
      WHERE provider_id = 'email' AND campaign <> 'welcome' AND sent_at > now() - interval '${PUSH_DAY}'`,
  );
  return Number(rows[0]?.n ?? 0);
}

/** People who already had a push in the last PUSH_DAY (any campaign, including the one-off nudge). */
async function pushedRecently(): Promise<Set<string>> {
  const rows = await sql.query(
    `SELECT DISTINCT user_id FROM marketing_sends
      WHERE provider_id = 'apns' AND sent_at > now() - interval '${PUSH_DAY}'`,
  );
  return new Set(rows.map((r: Row) => r.user_id as string));
}

// ------------------------------------------------------------------ email

async function footerFor(userId: string) {
  const postalAddress = process.env.MAIL_POSTAL_ADDRESS;
  if (!postalAddress) return null;
  const token = await getOrCreateUnsubscribeToken(userId, randomBytes(32).toString("hex"));
  if (!token) return null;
  const site = appUrl();
  return {
    postalAddress,
    unsubscribeUrl: `${site}/unsubscribe?token=${token}`,
    oneClickUrl: `${site}/api/unsubscribe?token=${token}`,
  };
}

const PLACEHOLDER_FOOTER = {
  postalAddress: "PlateMaps, (postal address)",
  unsubscribeUrl: "https://example.com/unsubscribe?token=PREVIEW",
};

/** Claims, builds and sends one email. False (claim released) when it did not go out. */
async function sendEmail(
  userId: string,
  to: string,
  campaign: string,
  build: (footer: { postalAddress: string; unsubscribeUrl: string }) => BuiltEmail,
): Promise<boolean> {
  if (!(await claim(userId, campaign, "email"))) return false;
  let ok = false;
  try {
    const footer = await footerFor(userId);
    if (footer) {
      const mail = build(footer);
      const res = await sendHtmlMail({ to, subject: mail.subject, html: mail.html, text: mail.text, oneClickUrl: footer.oneClickUrl });
      ok = res.ok;
    }
  } catch {
    ok = false;
  }
  if (!ok) await release(userId, campaign);
  return ok;
}

/**
 * The welcome email, called from both sign-up paths inside `after()`. Transactional
 * (ignores the opt-out) but still carries the footer. Never throws.
 */
export async function sendWelcomeEmail(user: { id: string; email: string; name?: string | null }): Promise<void> {
  try {
    if (!mayReceive(user.id)) return; // gated: not even counted, nothing exists to count against
    if (!user.email || user.email.endsWith("@demo.platemaps.app")) return;
    await sendEmail(user.id, user.email, "welcome", (footer) => buildWelcomeEmail({ name: user.name, ...footer }));
  } catch {
    /* sign-up must never fail because of mail */
  }
}

// ------------------------------------------------------------ weekly data

const absolute = (url: string) => (url.startsWith("/") ? `${appUrl()}${url}` : url);

/** The last 7 days of public San Diego activity. Read-only. */
export async function getDigestData(): Promise<DigestData> {
  const totals = await sql.query(
    `SELECT count(DISTINCT p.user_id)::int AS people, count(*)::int AS dishes
       FROM posts p JOIN restaurants r ON r.id = p.restaurant_id
      WHERE p.created_at > now() - interval '7 days'
        AND ${SD_RESTAURANT} AND NOT ${HAVASU_POST_SQL}`,
  );
  const top = await sql.query(
    `SELECT p.dish_name, r.id AS rid, r.name AS rname,
            (COALESCE(uv.n, 0) + p.upvote_boost - COALESCE(dv.n, 0))::int AS net,
            CASE WHEN p.photos_public THEN p.media->0->>'url' END AS photo
       FROM posts p
       JOIN restaurants r ON r.id = p.restaurant_id
       LEFT JOIN (SELECT post_id, count(*) AS n FROM post_upvotes GROUP BY post_id) uv ON uv.post_id = p.id
       LEFT JOIN (SELECT post_id, count(*) AS n FROM post_downvotes GROUP BY post_id) dv ON dv.post_id = p.id
      WHERE p.created_at > now() - interval '7 days'
        AND p.meal_id IS NULL AND p.dish_name IS NOT NULL AND p.dish_name <> ''
        AND ${SD_RESTAURANT} AND NOT ${HAVASU_POST_SQL}
      ORDER BY net DESC, p.created_at DESC
      LIMIT 6`,
  );
  const seen = new Set<string>();
  const dishes = [];
  for (const row of top) {
    const key = `${row.rid}|${String(row.dish_name).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const photo = typeof row.photo === "string" && row.photo && isStoredPhotoUrl(row.photo) ? absolute(row.photo) : null;
    dishes.push({
      dish: String(row.dish_name),
      restaurant: String(row.rname),
      restaurantUrl: `${appUrl()}/restaurant/${encodeURIComponent(String(row.rid))}`,
      votes: Number(row.net),
      photoUrl: photo,
    });
    if (dishes.length === 3) break;
  }
  return { people: Number(totals[0]?.people ?? 0), dishes: Number(totals[0]?.dishes ?? 0), top: dishes };
}

/** The week's top trending plate (lib/feedSort's math), or null. Read-only. */
export async function getTrendingSpot(): Promise<{ restaurantId: string; restaurant: string; dish: string | null } | null> {
  const rows = await sql.query(
    `SELECT p.id, p.dish_name, p.created_at, r.id AS rid, r.name AS rname,
            COALESCE(uv.n, 0) + p.upvote_boost AS up, COALESCE(dv.n, 0) AS down
       FROM posts p
       JOIN restaurants r ON r.id = p.restaurant_id
       LEFT JOIN (SELECT post_id, count(*) AS n FROM post_upvotes GROUP BY post_id) uv ON uv.post_id = p.id
       LEFT JOIN (SELECT post_id, count(*) AS n FROM post_downvotes GROUP BY post_id) dv ON dv.post_id = p.id
      WHERE p.created_at > now() - interval '7 days'
        AND p.meal_id IS NULL
        AND ${SD_RESTAURANT} AND NOT ${HAVASU_POST_SQL}`,
  );
  let best: { score: number; at: number; row: Row } | null = null;
  const now = Date.now();
  for (const row of rows) {
    const at = new Date(row.created_at as string).getTime();
    const score = trendingScore({ up: Number(row.up), down: Number(row.down), ageHours: (now - at) / 3600000 });
    if (!best || score > best.score || (score === best.score && at > best.at)) best = { score, at, row };
  }
  if (!best) return null;
  return {
    restaurantId: String(best.row.rid),
    restaurant: String(best.row.rname),
    dish: best.row.dish_name ? String(best.row.dish_name) : null,
  };
}

// -------------------------------------------------------------- push copy

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const firstName = (s: string) => clip((s.trim().split(/\s+/)[0] ?? "A friend").replace(/^@/, ""), 20);

export function inactivePush(hasPosted: boolean, collapseId: string): PushMessage {
  return hasPosted
    ? {
        title: "You haven't posted in a while",
        body: "Eaten somewhere good lately? Post your plate and see where your friends are eating.",
        url: "/m/feed",
        collapseId,
      }
    : {
        title: "Your first plate is waiting",
        body: "Next time you eat out, snap it and post it on PlateMaps.",
        url: "/m/feed",
        collapseId,
      };
}

export function friendsPush(friend: string, dish: string | null, restaurant: string, restaurantId: string, collapseId: string): PushMessage {
  const who = firstName(friend);
  const rest = clip(restaurant, 40);
  const action = dish ? `just got the ${clip(dish, 30)} at ${rest}` : `just posted at ${rest}`;
  return {
    title: "Check out where your friends are eating",
    body: clip(`${who} ${action}`, 110),
    url: `/m/restaurant/${restaurantId}`,
    collapseId,
  };
}

export function trendingPush(restaurant: string, dish: string | null, restaurantId: string, collapseId: string): PushMessage {
  let body = `This spot has been trending: ${clip(restaurant, 50)}`;
  if (dish && body.length + dish.length + 12 <= 110) body += `${/[.!?]$/.test(body) ? "" : "."} Try the ${dish}.`;
  return { title: "Trending in San Diego", body: clip(body, 110), url: `/m/restaurant/${restaurantId}`, collapseId };
}

// ----------------------------------------------------------------- the run

export type TypeReport = {
  /** Who would receive it were NOTIFY_LIVE on. */
  due: number;
  /** Actually sent. */
  sent: number;
  /** Due but held back by the safety gate (everyone except Calvin when not live). */
  gated: number;
  /** Claimed by someone else, or the send failed. */
  skipped: number;
  note?: string;
  sample?: unknown;
};

export type NotifyReport = {
  live: boolean;
  dry: boolean;
  pacificDate: string;
  weekKey: string;
  pushConfigured: boolean;
  types: Record<"inactivePush" | "inactiveEmail" | "friends" | "trending" | "digest", TypeReport>;
};

const blank = (): TypeReport => ({ due: 0, sent: 0, gated: 0, skipped: 0 });
const SEND_BUDGET_MS = 240_000;

export async function runNotify(opts: { dry: boolean; now?: Date }): Promise<NotifyReport> {
  const now = opts.now ?? new Date();
  const clock = pacificClock(now);
  const live = notifyLive();
  const started = Date.now();
  const canPush = pushConfigured();
  const report: NotifyReport = {
    live,
    dry: opts.dry,
    pacificDate: clock.date,
    weekKey: clock.weekKey,
    pushConfigured: canPush,
    types: { inactivePush: blank(), inactiveEmail: blank(), friends: blank(), trending: blank(), digest: blank() },
  };
  const pushed = await pushedRecently();
  let emailsLeft = EMAIL_DAILY_CAP - (await emailsSentRecently());
  const emailedThisWeek = new Set<string>(
    (
      await sql.query(
        `SELECT DISTINCT user_id FROM marketing_sends
          WHERE provider_id = 'email' AND campaign <> 'welcome'
            AND date_trunc('week', sent_at AT TIME ZONE 'America/Los_Angeles')
              = date_trunc('week', now() AT TIME ZONE 'America/Los_Angeles')`,
      )
    ).map((r: Row) => r.user_id as string),
  );

  /** One push, honouring dry / gate / claim. */
  async function push(t: TypeReport, userId: string, campaign: string, msg: PushMessage) {
    t.due++;
    pushed.add(userId);
    if (!t.sample) t.sample = { title: msg.title, body: msg.body, url: msg.url };
    if (opts.dry) return;
    if (!mayReceive(userId)) {
      t.gated++;
      return;
    }
    if (!canPush) {
      t.skipped++;
      return;
    }
    if (!(await claim(userId, campaign, "apns"))) {
      t.skipped++;
      return;
    }
    await sendPushToUser(userId, msg);
    t.sent++;
  }

  async function mail(
    t: TypeReport,
    userId: string,
    to: string,
    campaign: string,
    build: (f: { postalAddress: string; unsubscribeUrl: string }) => BuiltEmail,
  ) {
    t.due++;
    if (!t.sample) t.sample = { subject: build(PLACEHOLDER_FOOTER).subject };
    // Daily cap: the rest wait for tomorrow's run (they are not claimed, so nobody is lost).
    if (emailsLeft <= 0) {
      t.skipped++;
      t.note = `daily email cap (${EMAIL_DAILY_CAP}) reached; the rest go out on the next run`;
      return;
    }
    emailedThisWeek.add(userId);
    if (mayReceive(userId)) emailsLeft--;
    if (opts.dry) return;
    if (!mayReceive(userId)) {
      t.gated++;
      return;
    }
    if (Date.now() - started > SEND_BUDGET_MS) {
      t.skipped++;
      t.note = "time budget reached; the rest are picked up by the next run";
      emailedThisWeek.delete(userId);
      return;
    }
    if (await sendEmail(userId, to, campaign, build)) t.sent++;
    else t.skipped++;
    await new Promise((r) => setTimeout(r, 550)); // Resend allows ~2 requests a second
  }

  // 1. Inactivity: push when there is a device, else email. Never both.
  {
    const rows = await sql.query(
      `SELECT u.id, u.email, u.marketing_opt_out_at IS NOT NULL AS opted_out,
              lp.at AS last_post,
              EXISTS (SELECT 1 FROM (${REACH}) rc WHERE rc.user_id = u.id) AS has_push,
              (SELECT count(*) FROM marketing_sends m WHERE m.user_id = u.id AND m.campaign LIKE 'inactive-%'
                  AND (lp.at IS NULL OR m.sent_at > lp.at))::int AS unanswered,
              (SELECT max(m.sent_at) FROM marketing_sends m WHERE m.user_id = u.id AND m.campaign LIKE 'inactive-%') AS last_nudge,
              (SELECT now() - max(m.sent_at) < interval '${NUDGE_EVERY}'
                 FROM marketing_sends m WHERE m.user_id = u.id AND m.campaign LIKE 'inactive-%') AS nudged_recently
         FROM users u
         LEFT JOIN (SELECT user_id, max(created_at) AS at FROM posts GROUP BY user_id) lp ON lp.user_id = u.id
        WHERE ${NOT_DEMO}
          AND COALESCE(lp.at, u.created_at, u.agreed_to_terms_at) <= now() - interval '${INACTIVE_AFTER}'`,
    );
    const campaign = `inactive-${clock.date}`;
    for (const r of rows) {
      const id = r.id as string;
      if (Number(r.unanswered) >= MAX_UNANSWERED_NUDGES || r.nudged_recently === true) continue;
      const hasPosted = r.last_post != null;
      if (r.has_push === true) {
        if (pushed.has(id)) continue;
        await push(report.types.inactivePush, id, campaign, inactivePush(hasPosted, campaign));
      } else if (r.email && !r.opted_out && !emailedThisWeek.has(id)) {
        await mail(report.types.inactiveEmail, id, r.email as string, campaign, (f) => buildInactiveEmail({ hasPosted, ...f }));
      }
    }
  }

  // 2. Friends push, every ~3 days per person.
  {
    const rows = await sql.query(
      `SELECT u.id AS user_id, bp.friend, bp.dish_name, bp.rid, bp.rname
         FROM (${REACH}) rc
         JOIN users u ON u.id = rc.user_id
         LEFT JOIN LATERAL (SELECT max(m.sent_at) AS at FROM marketing_sends m
                             WHERE m.user_id = u.id AND m.campaign LIKE 'friends-%') lf ON true
         JOIN LATERAL (
           SELECT COALESCE(fu.display_name, fu.name) AS friend, p.dish_name, r.id AS rid, r.name AS rname
             FROM friendships f
             JOIN users fu ON fu.id = CASE WHEN f.user_a = u.id THEN f.user_b ELSE f.user_a END
             JOIN posts p ON p.user_id = fu.id
             JOIN restaurants r ON r.id = p.restaurant_id
            WHERE (f.user_a = u.id OR f.user_b = u.id)
              AND p.meal_id IS NULL
              AND p.created_at > GREATEST(now() - interval '3 days', COALESCE(lf.at, '-infinity'::timestamptz))
              AND ${SD_RESTAURANT} AND NOT ${HAVASU_POST_SQL}
              AND NOT EXISTS (SELECT 1 FROM blocked_users b
                               WHERE (b.blocker_id = u.id AND b.blocked_id = fu.id)
                                  OR (b.blocker_id = fu.id AND b.blocked_id = u.id))
            ORDER BY (SELECT count(*) FROM post_upvotes pu WHERE pu.post_id = p.id) + p.upvote_boost DESC,
                     p.created_at DESC
            LIMIT 1
         ) bp ON true
        WHERE ${NOT_DEMO}
          AND (lf.at IS NULL OR lf.at <= now() - interval '${FRIENDS_EVERY}')`,
    );
    const campaign = `friends-${clock.date}`;
    for (const r of rows) {
      const id = r.user_id as string;
      if (pushed.has(id)) continue;
      await push(
        report.types.friends,
        id,
        campaign,
        friendsPush(String(r.friend), (r.dish_name as string | null) ?? null, String(r.rname), String(r.rid), campaign),
      );
    }
  }

  // 3. Weekly trending push: Monday, with Tuesday and Wednesday catching anyone
  //    who already had a push on the day (one push a person a day).
  if (clock.dow <= 3) {
    const spot = await getTrendingSpot();
    const campaign = `trending-${clock.weekKey}`;
    if (!spot) {
      report.types.trending.note = "no eligible post in the last 7 days";
    } else {
      const rows = await sql.query(
        `SELECT u.id FROM (${REACH}) rc JOIN users u ON u.id = rc.user_id
          WHERE ${NOT_DEMO}
            AND NOT EXISTS (SELECT 1 FROM marketing_sends m WHERE m.user_id = u.id AND m.campaign = $1)`,
        [campaign],
      );
      for (const r of rows) {
        const id = r.id as string;
        if (pushed.has(id)) continue;
        await push(report.types.trending, id, campaign, trendingPush(spot.restaurant, spot.dish, spot.restaurantId, campaign));
      }
    }
  } else {
    report.types.trending.note = "not a trending day (Mon-Wed Pacific)";
  }

  // 4. Weekly digest email: Monday, Tuesday as catch-up. Inactivity emails above
  //    go first, and one marketing email per person per Pacific week is the cap.
  if (clock.dow <= 2) {
    const data = await getDigestData();
    const campaign = `digest-${clock.weekKey}`;
    if (data.dishes === 0) {
      report.types.digest.note = "nothing posted this week; digest skipped";
    } else {
      const rows = await sql.query(
        `SELECT u.id, u.email FROM users u
          WHERE ${NOT_DEMO} AND COALESCE(u.email, '') <> '' AND u.marketing_opt_out_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM marketing_sends m WHERE m.user_id = u.id AND m.campaign = $1)`,
        [campaign],
      );
      for (const r of rows) {
        const id = r.id as string;
        if (emailedThisWeek.has(id)) continue;
        await mail(report.types.digest, id, r.email as string, campaign, (f) => buildWeeklyEmail({ data, ...f }));
      }
    }
  } else {
    report.types.digest.note = "not a digest day (Mon-Tue Pacific)";
  }

  return report;
}

// ------------------------------------------------------------- test send

/**
 * Sends one of every email and push to Calvin ONLY, with [TEST] subjects, using
 * this week's real data. Claims nothing in marketing_sends, so the real schedule
 * is untouched. Push needs the APNs keys (Vercel only); locally it reports skipped.
 */
export async function sendTestAll(opts: { emails?: boolean } = {}): Promise<{ emails: Record<string, boolean>; pushes: Record<string, boolean | "unconfigured"> }> {
  const rows = await sql`SELECT email, display_name FROM users WHERE id = ${CALVIN_ID}`;
  const me = rows[0] as { email: string | null; display_name: string | null } | undefined;
  const emails: Record<string, boolean> = {};
  const pushes: Record<string, boolean | "unconfigured"> = {};

  const data = await getDigestData();
  const spot = await getTrendingSpot();

  if (me?.email && opts.emails !== false) {
    const real = await footerFor(CALVIN_ID);
    const footer = real ?? { ...PLACEHOLDER_FOOTER, oneClickUrl: PLACEHOLDER_FOOTER.unsubscribeUrl };
    const mails: [string, BuiltEmail][] = [
      ["welcome", buildWelcomeEmail({ name: me.display_name, ...footer })],
      ["weekly", buildWeeklyEmail({ data, ...footer })],
      ["inactive-posted", buildInactiveEmail({ hasPosted: true, ...footer })],
      ["inactive-never-posted", buildInactiveEmail({ hasPosted: false, ...footer })],
    ];
    for (const [key, mail] of mails) {
      const res = await sendHtmlMail({ to: me.email, subject: `[TEST] ${mail.subject}`, html: mail.html, text: mail.text, oneClickUrl: footer.oneClickUrl });
      emails[key] = res.ok;
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  const friend = (await sql.query(
    `SELECT COALESCE(NULLIF(u.display_name, ''), u.name) AS name, p.dish_name, r.name AS restaurant, r.id AS rid
       FROM posts p JOIN users u ON u.id = p.user_id JOIN restaurants r ON r.id = p.restaurant_id
      WHERE p.user_id IN (SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END FROM friendships WHERE $1 IN (user_a, user_b))
        AND ${SD_RESTAURANT}
      ORDER BY p.created_at DESC LIMIT 1`,
    [CALVIN_ID],
  ))[0] as { name: string; dish_name: string | null; restaurant: string; rid: string } | undefined;

  const msgs: [string, PushMessage][] = [
    ["inactive-posted", inactivePush(true, "test-inactive-1")],
    ["inactive-never-posted", inactivePush(false, "test-inactive-2")],
  ];
  if (friend) msgs.push(["friends", friendsPush(friend.name, friend.dish_name, friend.restaurant, friend.rid, "test-friends")]);
  if (spot) msgs.push(["trending", trendingPush(spot.restaurant, spot.dish, spot.restaurantId, "test-trending")]);
  for (const [key, msg] of msgs) {
    if (!pushConfigured()) { pushes[key] = "unconfigured"; continue; }
    try { await sendPushToUser(CALVIN_ID, msg); pushes[key] = true; } catch { pushes[key] = false; }
  }
  return { emails, pushes };
}
