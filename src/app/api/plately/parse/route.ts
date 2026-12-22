import { spendOk } from "@/lib/spendGuard";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";
import { sql } from "@/lib/sqlClient";
import { parseWithHaiku } from "@/lib/platelyAi";

/**
 * Ask Plately: reads a craving with Claude Haiku. Costs money per call, so: signed-in only, 10 prompts per person per day, and a
 * rolling daily ceiling for the whole app (`PLATELY_DAILY_LIMIT`, default 1500 questions, about $1). No key, or any
 * failure, answers `unavailable` and the client falls back to its built-in parser, so the feature never breaks.
 */
/** Prompts one person gets per day. */
const PER_PERSON_DAILY = 10;
const DAILY_LIMIT = Math.max(1, Number(process.env.PLATELY_DAILY_LIMIT) || 1500);

async function remainingFor(userId: string): Promise<number> {
  try {
    const rows = await sql`SELECT count(*)::int AS n FROM rate_limit_hits WHERE scope = 'plately:user:day' AND key = ${userId} AND at > now() - interval '1440 minutes'`;
    return Math.max(0, PER_PERSON_DAILY - Number((rows as { n: number }[])[0]?.n ?? 0));
  } catch { return PER_PERSON_DAILY; }
}

/** How many prompts the signed-in person has left today (no spend, nothing recorded). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ code: "unavailable" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ code: "unavailable" }, { status: 404 });
  return NextResponse.json({ remaining: await remainingFor(user.id) });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ code: "unavailable" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ code: "unavailable" }, { status: 404 });

  const mine = await limitOrReject({ scope: "plately:user:day", key: user.id, max: PER_PERSON_DAILY, windowMinutes: 1440 });
  if (mine) return NextResponse.json({ code: "limit", remaining: 0 }, { status: 429, headers: mine.headers });
  const capped = await limitOrReject({ scope: "plately:day", key: "all", max: DAILY_LIMIT, windowMinutes: 1440 });
  if (capped) return capped;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const text = typeof (body as { text?: unknown })?.text === "string" ? (body as { text: string }).text.replace(/\s+/g, " ").trim() : "";
  if (text.length < 2 || text.length > 120) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  // The spend guard counts every paid call and trips a breaker when the count is abnormal; the app then falls back to the local parser.
  if (!(await spendOk("anthropic"))) return NextResponse.json({ code: "unavailable" }, { status: 503 });
  const out = await parseWithHaiku(text);
  if (!out) return NextResponse.json({ code: "unavailable" }, { status: 503 });
  return NextResponse.json({ ...out, remaining: await remainingFor(user.id) });
}
