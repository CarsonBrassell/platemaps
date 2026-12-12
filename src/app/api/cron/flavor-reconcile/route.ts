import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/sqlClient";

/**
 * Nightly reconciliation of flavor results (vercel.json cron, 10:00 UTC = 2-3am Pacific).
 *
 * Matching a post to a menu dish runs live on every recompute, so what goes stale is the cached Try next
 * picks when a menu or the dish pool changes without the person posting. Those rows are derived, so they
 * are cleared and every wheel re-matches on its next view.
 *
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; anything else, or no CRON_SECRET set, is refused.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false }, { status: 401 });
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const rows = await sql`DELETE FROM try_next_cache RETURNING 1`;
    return NextResponse.json({ ok: true, cleared: rows.length });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
