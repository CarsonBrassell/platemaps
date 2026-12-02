import { NextResponse } from "next/server";
import { claimMarketingSend, getPostNudgeAudience } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { isAdminUser } from "@/lib/adminGate";
import { limitOrReject } from "@/lib/rateLimit";
import { pushConfigured, sendPushToUser, type PushMessage } from "@/lib/push";

/**
 * One-off "go post" nudge to people with notifications on who have gone
 * quiet. Admins (lib/adminGate.ts) and the named sender only. GET is a dry run that only counts;
 * POST sends. A user is claimed in marketing_sends before their push goes
 * out, so running it twice never pages anyone twice.
 */
export const maxDuration = 60;

const CAMPAIGN = "push-post-nudge-2026-12";
const QUIET_DAYS = 7;

/** Calvin may run this one send; it grants nothing else an admin can do. */
const SENDER_IDS: ReadonlySet<string> = new Set(["940561ca-05c8-4010-b8a9-f397235378b9"]);
const maySend = (id: string) => isAdminUser(id) || SENDER_IDS.has(id);

const RETURNING: PushMessage = {
  title: "It's been a minute",
  body: "Eaten anything good lately? Post it on PlateMaps.",
  url: "/m/feed",
  collapseId: CAMPAIGN,
};
const FIRST_PLATE: PushMessage = {
  title: "Your first plate is waiting",
  body: "Next time you eat out, snap it and post it on PlateMaps.",
  url: "/m/feed",
  collapseId: CAMPAIGN,
};

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  if (!maySend(user.id)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  return null;
}

function counts(audience: { hasPosted: boolean }[]) {
  const returning = audience.filter((a) => a.hasPosted).length;
  return { total: audience.length, returning, neverPosted: audience.length - returning };
}

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  const audience = await getPostNudgeAudience(CAMPAIGN, QUIET_DAYS);
  return NextResponse.json({ dryRun: true, campaign: CAMPAIGN, pushConfigured: pushConfigured(), ...counts(audience) });
}

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  if (!maySend(user.id)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const limited = await limitOrReject({
    scope: "push-nudge:user",
    key: user.id,
    max: 5,
    windowMinutes: 60,
  });
  if (limited) return limited;
  if (!pushConfigured()) {
    return NextResponse.json({ error: "Push is not configured on this deployment." }, { status: 503 });
  }

  const audience = await getPostNudgeAudience(CAMPAIGN, QUIET_DAYS);
  let sent = 0;
  let skipped = 0;
  // Small batches: each send opens its own APNs connection.
  for (let i = 0; i < audience.length; i += 6) {
    await Promise.all(
      audience.slice(i, i + 6).map(async (a) => {
        if (!(await claimMarketingSend(a.userId, CAMPAIGN))) {
          skipped++;
          return;
        }
        await sendPushToUser(a.userId, a.hasPosted ? RETURNING : FIRST_PLATE);
        sent++;
      })
    );
  }
  return NextResponse.json({ campaign: CAMPAIGN, ...counts(audience), sent, skipped });
}
