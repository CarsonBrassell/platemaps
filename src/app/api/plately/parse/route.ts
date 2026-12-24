import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { countHits, limitOrReject, recordHits } from "@/lib/rateLimit";
import { clientIpBucket } from "@/lib/loginThrottle";
import { isCrossSiteRequest } from "@/lib/originCheck";
import { contactsTier } from "@/lib/contactIdentifiers";
import { sendOwnerAlert } from "@/lib/mail";
import { parseWithHaiku, parseWithLocalAgent } from "@/lib/platelyAi";
import { parseMarket } from "@/lib/market";
import { localAgentOn } from "@/lib/platelyLocalAgent";
import { tasteOf } from "@/lib/platelyTaste";
import { DAILY_LIMIT, HOURLY_LIMIT, PARSE_UNITS, STARTER_POOL, dollars } from "@/lib/platelyCaps";

/**
 * Ask Platey: reads a craving with Claude Haiku. **Every call costs money, so this route is built to be impossible
 * to run up.** Nothing here can be turned off by a client, and every limit is server-side, in the database:
 *
 *  - Kill switch: `PLATELY_AI_DISABLED=1` makes it answer `unavailable` with no model call. No key does the same.
 *  - Same-origin browsers only (the proxy refuses cross-site writes too), signed-in people only.
 *  - One decision over all of these, `failClosed` (a counter we cannot read is a 503, never a pass), and nothing is
 *    recorded unless every one has room:
 *      10 per person per day, 30 per network per day, a per-hour and a `PLATELY_DAILY_LIMIT` per-day ceiling for the
 *      whole app, and a small shared daily pool for accounts under a week old or with a `+` address, so mass
 *      signups do not multiply the budget (signup does not verify email).
 *  - Input: at most 120 characters, 1 KB body, must contain a letter or an emoji. Output: tokens capped, and nothing the model
 *    says is used except words that pass our own allow-lists, so a prompt injection can only ever pick a dish we sell.
 *    The exception is Platey's one short plain sentence back (no links, no markup), shown only to the person who typed.
 *  - Failed model calls still count, and there are no retries, so an outage cannot multiply spend.
 *  - A breaker trips by itself on an abnormal spike (an hour running at 60% of the hourly ceiling, or the new-account
 *    pool 80% gone) and stops every model call until the owner re-arms it. It also trips if its own state cannot be
 *    read. The owner is emailed when it trips.
 *  - The owner also gets an email at 50%, 80% and 100% of the daily ceiling.
 * The only hard guarantee is a monthly spend limit on the key itself, set in the Anthropic Console.
 */
const PER_PERSON_DAILY = 10;
const PER_NETWORK_DAILY = 30;
const MAX_BODY = 1024;
const TRIP_HOUR_SHARE = 0.6;     // an hour this full is not a normal hour
const TRIP_STARTER_SHARE = 0.8;  // the new-account pool this full looks like mass signup
const TRIP_SCOPE = "plately:tripped";
const TRIP_WINDOW = 29 * 1440;   // minutes; the limiter sweeps rows at 30 days

/** True while the breaker is tripped. If its state cannot be read it counts as tripped: no spend on a guess. */
async function tripped(): Promise<boolean> {
  try {
    return (await countHits(TRIP_SCOPE, "all", TRIP_WINDOW)) > 0;
  } catch {
    return true;
  }
}

const unavailable = (status: number) => NextResponse.json({ code: "unavailable" }, { status });
const enabled = () => !!process.env.ANTHROPIC_API_KEY && process.env.PLATELY_AI_DISABLED !== "1";

async function remainingFor(userId: string): Promise<number> {
  try {
    return Math.max(0, PER_PERSON_DAILY - (await countHits("plately:user:day", userId, 1440)));
  } catch {
    return 0; // cannot read it: show none left rather than a number we cannot stand behind
  }
}

/** How many prompts the signed-in person has left today (no spend, nothing recorded). */
export async function GET() {
  if (localAgentOn()) {
    const me = await getCurrentUser();
    return me ? NextResponse.json({ taste: await tasteOf(me.id) }) : unavailable(401);
  }
  if (!enabled() || (await tripped())) return unavailable(404);
  const user = await getCurrentUser();
  if (!user) return unavailable(401);
  return NextResponse.json({ remaining: await remainingFor(user.id), taste: await tasteOf(user.id) });
}

export async function POST(req: Request) {
  const local = localAgentOn(); // a Haiku agent on this computer: nothing is billed, so the spending limits do not apply
  if (!local && (!enabled() || (await tripped()))) return unavailable(404);
  if (isCrossSiteRequest(req)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return unavailable(401);

  // Read the person's own allowance first, so the client can tell "you are out" from "try later".
  if (!local && (await remainingFor(user.id)) <= 0) return NextResponse.json({ code: "limit", remaining: 0 }, { status: 429 });

  const starter = contactsTier(user) === "starter";
  const limited = local ? null : await limitOrReject(
    [
      { scope: "plately:user:day", key: user.id, max: PER_PERSON_DAILY, windowMinutes: 1440 },
      { scope: "plately:ip:day", key: clientIpBucket(req), max: PER_NETWORK_DAILY, windowMinutes: 1440 },
      { scope: "plately:global:hour", key: "all", max: HOURLY_LIMIT, windowMinutes: 60 },
      { scope: "plately:global:day", key: "all", max: DAILY_LIMIT, windowMinutes: 1440 },
      ...(starter ? [{ scope: "plately:starter:day", key: "all", max: STARTER_POOL, windowMinutes: 1440 }] : []),
    ],
    { failClosed: true },
  );
  if (limited) return limited;
  try { // a parse weighs PARSE_UNITS on the shared counters (one was recorded above)
    await recordHits("plately:global:hour", "all", PARSE_UNITS - 1);
    await recordHits("plately:global:day", "all", PARSE_UNITS - 1);
    if (starter) await recordHits("plately:starter:day", "all", PARSE_UNITS - 1);
  } catch { return unavailable(503); }

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) return NextResponse.json({ error: "Bad request." }, { status: 413 });
  let raw = "";
  try {
    raw = await req.text();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Bad request." }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const t = (body as { text?: unknown })?.text;
  const text = typeof t === "string" ? t.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (text.length < 2 || text.length > 120 || !/\p{L}|\p{Extended_Pictographic}/u.test(text)) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  const market = parseMarket(new URL(req.url).searchParams.get("market"));
  if (local) {
    const taste = await tasteOf(user.id);
    const heard = await parseWithLocalAgent(text, taste, market);
    return heard ? NextResponse.json({ ...heard, taste }) : unavailable(503);
  }

  if (await checkBreaker(starter)) return unavailable(503);
  void alertIfNearCap();
  const taste = await tasteOf(user.id); // their own wheel only; null until they have one
  const out = await parseWithHaiku(text, taste, market);
  if (!out) return unavailable(503);
  return NextResponse.json({ ...out, taste, remaining: await remainingFor(user.id) });
}

/**
 * Looks at the counters this request just fed. On an abnormal spike it trips the breaker (one row in the limiter
 * table, so it survives restarts and covers every instance), emails the owner once, and refuses this request.
 * Re-arm: delete the `plately:tripped` rows from `rate_limit_hits`.
 */
async function checkBreaker(starter: boolean): Promise<boolean> {
  try {
    const hour = await countHits("plately:global:hour", "all", 60);
    const pool = starter ? await countHits("plately:starter:day", "all", 1440) : 0;
    const why = hour >= Math.ceil(HOURLY_LIMIT * TRIP_HOUR_SHARE) ? `${hour} questions in the last hour (normal is a handful)`
      : starter && pool >= Math.ceil(STARTER_POOL * TRIP_STARTER_SHARE) ? `${pool} questions from brand-new accounts today (looks like mass signups)` : null;
    if (!why) return false;
    const already = await tripped();
    await recordHits(TRIP_SCOPE, "all", 1);
    if (!already) {
      await sendOwnerAlert(
        "PlateMaps: Ask Platey switched itself OFF",
        `Ask Platey stopped taking questions automatically: ${why}. No model calls are being made. Nothing else on PlateMaps is affected (the chat falls back to the built-in search). To turn it back on, tell Claude "re-arm Ask Platey", or delete the plately:tripped rows from rate_limit_hits. If you think this is an attack, also revoke the key in the Anthropic Console.`,
      );
    }
    return true;
  } catch {
    return true; // cannot read the counters: do not spend
  }
}

/** Emails the owner once per threshold per day as the app-wide ceiling fills. Never blocks or fails the request. */
async function alertIfNearCap() {
  try {
    const used = await countHits("plately:global:day", "all", 1440);
    for (const pct of [100, 80, 50]) {
      if (used < Math.ceil((DAILY_LIMIT * pct) / 100)) continue;
      const first = await limitOrReject({ scope: "plately:alert", key: String(pct), max: 1, windowMinutes: 1440 });
      if (!first) {
        await sendOwnerAlert(
          `PlateMaps: Ask Platey is at ${pct}% of today's limit`,
          `Ask Platey has used ${used} of its ${DAILY_LIMIT} daily units (about $${dollars(used).toFixed(3)} of Haiku). It stops by itself at ${DAILY_LIMIT}. If this is not real use, set PLATELY_AI_DISABLED=1 in Vercel and redeploy, or revoke the key in the Anthropic Console.`,
        );
      }
      break;
    }
  } catch {
    /* an alert must never affect the request */
  }
}
