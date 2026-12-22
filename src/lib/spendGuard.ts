import { sql } from "@/lib/sqlClient";

/**
 * The cost guard: a counter and a breaker in front of every call that costs
 * money, so a bug, a loop or an attacker can only ever spend a bounded amount.
 *
 * Per-person limits (`limitOrReject`) stop one account. This stops the *whole
 * app*: every paid call goes through `spendOk(service)`, which counts it in
 * `spend_events`. When the last hour or the last day holds more than the
 * service's ceiling in `LIMITS`, the breaker for that service trips: `spendOk`
 * answers false for `COOLDOWN_HOURS`, whatever the caller, and an alert email
 * goes out once. After the cooldown the counters are read again, so a service
 * that is still over its ceiling trips again instead of quietly resuming.
 *
 * Insert first, then count (same reasoning as `rateLimit.ts`): a burst can't
 * all read the same total and pass. A refused call is not recorded, so a
 * tripped breaker costs nothing and the window drains by itself.
 *
 * **Fails closed.** If the counter can't be read the answer is false. Every
 * guarded feature already has a "not available right now" path (photo check
 * unavailable, email/SMS not sent), and a counter that can't be read must not
 * be a way to spend without limit. (The database being down takes the app down
 * anyway.)
 *
 * The ceilings are several times current real traffic (about 190 accounts,
 * 259 posts in total) so normal use never meets them. Raise one here, in the
 * open, when real usage grows, never by removing the call.
 *
 * What this cannot see: Neon compute, Vercel function time and bandwidth are
 * billed by the platform, not by a call we make. Those are capped on the
 * provider's side, see probe/COST-GUARD.md.
 */

export type GuardedService = "anthropic" | "email" | "sms" | "blob" | "blob-bytes";

interface Limit {
  perHour: number;
  perDay: number;
}

/** Units are calls, except "blob-bytes", which counts bytes stored. */
const LIMITS: Record<GuardedService, Limit> = {
  /** Haiku calls: photo checks and Ask Plately. Roughly $0.001 each. */
  anthropic: { perHour: 400, perDay: 2500 },
  /** Resend emails (verification, reset, notification letters). */
  email: { perHour: 400, perDay: 1500 },
  /** Twilio Verify texts. The expensive one, about $0.05 each. */
  sms: { perHour: 25, perDay: 80 },
  /** Photo uploads to the blob store. */
  blob: { perHour: 400, perDay: 2000 },
  /** Bytes stored in the blob store. */
  "blob-bytes": { perHour: 300 * 1024 * 1024, perDay: 1024 * 1024 * 1024 },
};

const COOLDOWN_HOURS = 12;

/** Whether this call may spend. Records it when it may. Never throws. */
export async function spendOk(service: GuardedService, units = 1): Promise<boolean> {
  const limit = LIMITS[service];
  try {
    const open = await sql`SELECT 1 FROM spend_breakers WHERE service = ${service} AND resets_at > now()`;
    if (open.length > 0) return false;

    await sql`INSERT INTO spend_events (service, units) VALUES (${service}, ${units})`;
    const rows = await sql`
      SELECT
        COALESCE(sum(units) FILTER (WHERE at > now() - interval '1 hour'), 0)::float8 AS hour,
        COALESCE(sum(units), 0)::float8 AS day
      FROM spend_events
      WHERE service = ${service} AND at > now() - interval '24 hours'
    `;
    const hour = Number(rows[0]?.hour ?? 0);
    const day = Number(rows[0]?.day ?? 0);
    pruneOccasionally();
    if (hour <= limit.perHour && day <= limit.perDay) return true;

    const reason =
      hour > limit.perHour
        ? `${service}: ${Math.round(hour)} in the last hour (limit ${limit.perHour})`
        : `${service}: ${Math.round(day)} in the last 24 hours (limit ${limit.perDay})`;
    await trip(service, reason);
    return false;
  } catch (error) {
    console.error("[spendGuard] counter unreadable, refusing", service, error);
    return false;
  }
}

async function trip(service: GuardedService, reason: string): Promise<void> {
  // Only a row that was absent or already expired counts as "newly tripped",
  // so the alert goes out once per trip and not once per refused request.
  const rows = await sql`
    INSERT INTO spend_breakers (service, tripped_at, resets_at, reason)
    VALUES (${service}, now(), now() + (${COOLDOWN_HOURS} || ' hours')::interval, ${reason})
    ON CONFLICT (service) DO UPDATE
      SET tripped_at = now(), resets_at = now() + (${COOLDOWN_HOURS} || ' hours')::interval, reason = ${reason}
      WHERE spend_breakers.resets_at <= now()
    RETURNING service
  `;
  if (rows.length === 0) return;
  console.error(`[spendGuard] TRIPPED ${reason}`);
  void alert(service, reason);
}

/** One plain email to the operator. Goes straight to Resend, not through the
    mailer, because the mailer is itself guarded and may be what just tripped. */
async function alert(service: string, reason: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  const to = process.env.MODERATION_EMAIL || from;
  if (!key || !from || !to) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to,
        subject: `PlateMaps cost guard: ${service} switched off`,
        text: [
          `The cost guard switched ${service} off for ${COOLDOWN_HOURS} hours.`,
          "",
          reason,
          "",
          "That is several times normal traffic, so something may be abusing it or looping.",
          "Check usage, then to turn it back on early run: npm run spend:reset " + service,
        ].join("\n"),
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    /* The breaker is already tripped; the alert is a courtesy. */
  }
}

/** Housekeeping: nothing here matters past two days. Roughly 1 call in 50. */
function pruneOccasionally(): void {
  if (Math.random() < 0.02) {
    sql`DELETE FROM spend_events WHERE at < now() - interval '2 days'`.catch(() => {});
    sql`DELETE FROM spend_breakers WHERE resets_at < now() - interval '7 days'`.catch(() => {});
  }
}
