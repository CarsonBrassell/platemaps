import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";
import { parseWithHaiku } from "@/lib/platelyAi";

/**
 * Ask Plately: reads a craving with Claude Haiku. Costs money per call, so: signed-in only, a per-person limit, and a
 * rolling daily ceiling for the whole app (`PLATELY_DAILY_LIMIT`, default 1500 questions, about $1). No key, or any
 * failure, answers `unavailable` and the client falls back to its built-in parser, so the feature never breaks.
 */
const DAILY_LIMIT = Math.max(1, Number(process.env.PLATELY_DAILY_LIMIT) || 1500);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ code: "unavailable" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ code: "unavailable" }, { status: 404 });

  const limited = await limitOrReject({ scope: "plately:user", key: user.id, max: 30, windowMinutes: 60 });
  if (limited) return limited;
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

  const out = await parseWithHaiku(text);
  if (!out) return NextResponse.json({ code: "unavailable" }, { status: 503 });
  return NextResponse.json(out);
}
