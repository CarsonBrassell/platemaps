import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { isAdminUser } from "@/lib/adminGate";
import { getCurrentUser } from "@/lib/session";
import { CALVIN_ID, runNotify, sendTestAll } from "@/lib/notifySchedule";

/**
 * Daily notification run (vercel.json cron, 17:00 UTC = 9-10am Pacific).
 *
 * Works out who is due for the inactivity nudge, the friends push, the weekly
 * trending push and the weekly digest (see lib/notifySchedule.ts), and sends. Nothing
 * reaches anyone but Calvin unless NOTIFY_LIVE=1.
 *
 * `?dry=1` computes everything and returns counts and sample copy without
 * sending or claiming. Allowed for the cron bearer secret, an admin, or Calvin.
 * `?test=1` sends one of every email and push to Calvin only (same access).
 * A real run needs the cron bearer secret.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function hasCronSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const dry = params.get("dry") === "1";
  const test = params.get("test") === "1";
  let allowed = hasCronSecret(req);
  if (!allowed && (dry || test)) {
    const user = await getCurrentUser().catch(() => null);
    allowed = !!user && (isAdminUser(user.id) || user.id === CALVIN_ID);
  }
  if (!allowed) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    // ?test=1: one of every email and push, to Calvin only, nothing claimed.
    if (test) return NextResponse.json({ ok: true, test: await sendTestAll() });
    const report = await runNotify({ dry });
    return NextResponse.json({ ok: true, ...report });
  } catch (error) {
    console.error("notify cron failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
