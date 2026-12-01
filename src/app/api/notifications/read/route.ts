import { NextResponse } from "next/server";
import { markNotificationsRead } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";

/**
 * Mark notification rows read — the caller clicked them in the center.
 *
 * Body: `{ items: [{ key, at }] }`, where `key` is the center's row key and
 * `at` the newest event time it showed for that row. Author-scoped like the
 * rest of /api/notifications: there is no userId parameter, only the
 * session's own id is written.
 */
const KEY = /^[a-z]+:[A-Za-z0-9:_.-]{1,200}$/;
const MAX_ITEMS = 50;

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const limited = await limitOrReject({
    scope: "notifications-read:user",
    key: user.id,
    max: 600,
    windowMinutes: 60,
  });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const raw = (body as { items?: unknown })?.items;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }

  const byKey = new Map<string, string | null>();
  for (const item of raw) {
    const key = (item as { key?: unknown })?.key;
    const at = (item as { at?: unknown })?.at;
    if (typeof key !== "string" || !KEY.test(key)) {
      return NextResponse.json({ error: "Bad request." }, { status: 400 });
    }
    const ms = typeof at === "string" ? Date.parse(at) : NaN;
    byKey.set(key, Number.isNaN(ms) ? null : new Date(ms).toISOString());
  }

  const ok = await markNotificationsRead(
    user.id,
    [...byKey].map(([key, at]) => ({ key, at })),
  );
  return NextResponse.json({ ok });
}
