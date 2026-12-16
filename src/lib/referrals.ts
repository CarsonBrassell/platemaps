import { cookies } from "next/headers";
import { awardPoints } from "@/lib/db";
import { sql } from "@/lib/sqlClient";

/**
 * Refer a friend: an inviter shares /i/<handle>, which parks the inviter's id
 * in the httpOnly `pm_ref` cookie for 30 days. A NEW account created in that
 * browser gets a `referrals` row (captureReferral, called right after each
 * account-creation path), and that signup pays the inviter 15 points on the
 * spot. Calvin's rule (2026-12-15): points at signup, not at first post.
 *
 * The cookie and the rows work for every account. Only the Invite card that
 * shows them is gated (lib/forMeGate.ts isReferralUser).
 */

export const REFERRAL_COOKIE = "pm_ref";
export const REFERRAL_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
/** Plate Points an inviter earns when an invited friend signs up. */
export const REFERRAL_POINTS = 15;

/**
 * Attaches a brand-new account to the inviter named in the pm_ref cookie, pays
 * the inviter 15 points, then clears the cookie. Pay-once: the
 * "referral:<invitee>" reason is unique in awardPoints. Call ONLY from a path that just created the account — never
 * on login. Never throws: a failure here must not break signup.
 */
export async function captureReferral(newUserId: string): Promise<void> {
  try {
    const store = await cookies();
    const inviterId = store.get(REFERRAL_COOKIE)?.value;
    if (!inviterId) return;
    store.delete(REFERRAL_COOKIE);
    if (inviterId === newUserId) return;
    const rows = (await sql`
      INSERT INTO referrals (invitee_id, inviter_id, rewarded_at)
      SELECT ${newUserId}, u.id, now() FROM users u
      WHERE u.id = ${inviterId} AND u.id <> ${newUserId}
      ON CONFLICT (invitee_id) DO NOTHING
      RETURNING inviter_id
    `) as { inviter_id: string }[];
    if (rows.length === 0) return;
    await awardPoints(rows[0].inviter_id, REFERRAL_POINTS, `referral:${newUserId}`);
  } catch (error) {
    console.error("captureReferral failed", error);
  }
}

export type ReferralInvite = {
  id: string;
  name: string;
  avatarUrl?: string;
  rewarded: boolean;
};

/** Everyone this user invited (newest first) and the points those invites paid. */
export async function getReferralSummary(
  inviterId: string
): Promise<{ invites: ReferralInvite[]; pointsEarned: number }> {
  const rows = (await sql`
    SELECT u.id, COALESCE(u.display_name, u.name) AS name, u.avatar_url,
           r.rewarded_at IS NOT NULL AS rewarded
    FROM referrals r
    JOIN users u ON u.id = r.invitee_id
    WHERE r.inviter_id = ${inviterId}
    ORDER BY r.created_at DESC
  `) as { id: string; name: string; avatar_url: string | null; rewarded: boolean }[];
  const earned = (await sql`
    SELECT COALESCE(SUM(amount), 0)::int AS total FROM point_events
    WHERE user_id = ${inviterId} AND reason LIKE 'referral:%'
  `) as { total: number }[];
  return {
    invites: rows.map((r) => ({
      id: r.id,
      name: r.name,
      avatarUrl: r.avatar_url ?? undefined,
      rewarded: r.rewarded,
    })),
    pointsEarned: earned[0]?.total ?? 0,
  };
}
