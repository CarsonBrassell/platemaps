import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { claimPendingShootPushes, getTeamToAsk, markTeamPushed } from "@/lib/db";
import { sendPushToUser } from "@/lib/push";
import { SHOOT_TZ } from "@/lib/shootSlots";

/**
 * The content-shoot scheduler's only automatic part: pushes. It never books.
 *
 *   ?run=ask     morning (vercel.json): ask everyone on a shoot booked for
 *                today to confirm it, once a day. Nobody is asked about the
 *                week: Calvin's call (2026-12-19) is that the week is planned
 *                from everyone's general schedules, and the day-of check-in
 *                confirms it and takes changes.
 *   ?run=remind  evening (vercel.json): one reminder to whoever was asked
 *                today and has not answered.
 *   ?run=notify  no asking; only send what scripts/shoots.mjs queued (booked,
 *                needs a new time, cancelled). Every run also does this, so a
 *                queued push goes out by the next cron at the latest.
 *
 * Who gets pushed comes only from the database, and every query behind it
 * joins on `users.is_team` — a push can never reach anyone off the team.
 *
 * Authorized by `Authorization: Bearer $CRON_SECRET`, which Vercel Cron sends
 * on its own once the variable is set. No secret configured means the route
 * refuses everything, rather than running for anyone who finds the URL. It is
 * on the public-path list in signInGate.ts because neither caller has a
 * session; this check is what stands in for one.
 */

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

/** "Tamale reel", "Tamale reel and Taco crawl", "Tamale reel and 2 more". */
function titleList(titles: string[]): string {
  if (titles.length === 1) return titles[0];
  if (titles.length === 2) return `${titles[0]} and ${titles[1]}`;
  return `${titles[0]} and ${titles.length - 1} more`;
}

/** "3:00pm", Los Angeles time. */
function startTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: SHOOT_TZ, hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
}

const QUEUED_WORDS: Record<string, (title: string, detail: string | null) => { title: string; body: string }> = {
  booked: (t, d) => ({ title: `${t} is booked`, body: d ?? "Open PlateMaps for the time." }),
  reopened: (t) => ({ title: `${t} needs a new time`, body: "You'll get a notification when it's set." }),
  cancelled: (t) => ({ title: `${t} is off`, body: "This shoot was cancelled." }),
};

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const run = new URL(req.url).searchParams.get("run") ?? "notify";
  let asked = 0;
  let reminded = 0;

  if (run === "ask" || run === "remind") {
    for (const person of await getTeamToAsk()) {
      if (person.answeredToday) continue;
      if (run === "ask" && !person.askedToday) {
        await sendPushToUser(person.userId, {
          title: `Shoot today at ${startTime(person.firstStart)}`,
          body: `${titleList(person.titles)}. Still good? Tap to confirm or text a change.`,
          url: "/m/shoots",
          threadId: "shoots",
          collapseId: "shoots-ask",
        });
        await markTeamPushed(person.userId, "asked");
        asked++;
      } else if (run === "remind" && person.askedToday && !person.remindedToday) {
        await sendPushToUser(person.userId, {
          title: "Still good for today's shoot?",
          body: `${titleList(person.titles)}. Tap to confirm.`,
          url: "/m/shoots",
          threadId: "shoots",
          collapseId: "shoots-ask",
        });
        await markTeamPushed(person.userId, "reminded");
        reminded++;
      }
    }
  }

  let queued = 0;
  for (const event of await claimPendingShootPushes()) {
    const words = QUEUED_WORDS[event.kind];
    if (!words) continue;
    const message = words(event.title, event.detail);
    for (const userId of event.userIds) {
      await sendPushToUser(userId, { ...message, url: "/m/shoots", threadId: "shoots" });
    }
    queued++;
  }

  return NextResponse.json({ ok: true, run, asked, reminded, queued });
}
