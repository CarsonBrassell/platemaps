import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { countHits, limitOrReject } from "@/lib/rateLimit";
import { clientIpBucket } from "@/lib/loginThrottle";
import { isCrossSiteRequest } from "@/lib/originCheck";
import { contactsTier } from "@/lib/contactIdentifiers";
import { sendOwnerAlert } from "@/lib/mail";
import { parseWithHaiku } from "@/lib/platelyAi";

/**
 * Ask Plately: reads a craving with Claude Haiku. **Every call costs money, so this route is built to be impossible
 * to run up.** Nothing here can be turned off by a client, and every limit is server-side, in the database:
 *
 *  - Kill switch: `PLATELY_AI_DISABLED=1` makes it answer `unavailable` with no model call. No key does the same.
 *  - Same-origin browsers only (the proxy refuses cross-site writes too), signed-in people only.
 *  - One decision over all of these, `failClosed` (a counter we cannot read is a 503, never a pass), and nothing is
 *    recorded unless every one has room:
 *      10 per person per day, 30 per network per day, a per-hour and a `PLATELY_DAILY_LIMIT` per-day ceiling for the
 *      whole app, and a small shared daily pool for accounts under a week old or with a `+` address, so mass
 *      signups do not multiply the budget (signup does not verify email).
 *  - Input: at most 120 characters, 1 KB body, must contain a letter. Output: tokens capped, and nothing the model
 *    says is used except words that pass our own allow-lists, so a prompt injection can only ever pick a dish we sell.
 *  - Failed model calls still count, and there are no retries, so an outage cannot multiply spend.
 *  - The owner gets an email at 50%, 80% and 100% of the daily ceiling.
 * The only hard guarantee is a monthly spend limit on the key itself, set in the Anthropic Console.
 */
const PER_PERSON_DAILY = 10;
const DAILY_LIMIT = Math.max(1, Math.min(5000, Number(process.env.PLATELY_DAILY_LIMIT) || 1000));
const HOURLY_LIMIT = Math.max(1, Math.ceil(DAILY_LIMIT / 6));
const STARTER_POOL = Math.max(1, Math.round(DAILY_LIMIT / 10));
const PER_NETWORK_DAILY = 30;
const MAX_BODY = 1024;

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
  if (!enabled()) return unavailable(404);
  const user = await getCurrentUser();
  if (!user) return unavailable(401);
  return NextResponse.json({ remaining: await remainingFor(user.id) });
}

export async function POST(req: Request) {
  if (!enabled()) return unavailable(404);
  if (isCrossSiteRequest(req)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return unavailable(401);

  // Read the person's own allowance first, so the client can tell "you are out" from "try later".
  if ((await remainingFor(user.id)) <= 0) return NextResponse.json({ code: "limit", remaining: 0 }, { status: 429 });

  const starter = contactsTier(user) === "starter";
  const limited = await limitOrReject(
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
  if (text.length < 2 || text.length > 120 || !/\p{L}/u.test(text)) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  void alertIfNearCap();
  const out = await parseWithHaiku(text);
  if (!out) return unavailable(503);
  return NextResponse.json({ alts: out.alts, reply: "", remaining: await remainingFor(user.id) });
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
          `PlateMaps: Ask Plately is at ${pct}% of today's limit`,
          `Ask Plately has used ${used} of its ${DAILY_LIMIT} daily questions (about $${(used * 0.0005).toFixed(2)} of Haiku). It stops by itself at ${DAILY_LIMIT}. If this is not real use, set PLATELY_AI_DISABLED=1 in Vercel and redeploy, or revoke the key in the Anthropic Console.`,
        );
      }
      break;
    }
  } catch {
    /* an alert must never affect the request */
  }
}
