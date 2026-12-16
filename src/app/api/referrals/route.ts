import { NextResponse } from "next/server";
import { isReferralUser } from "@/lib/forMeGate";
import { getReferralSummary } from "@/lib/referrals";
import { getCurrentUser } from "@/lib/session";

/** Same origin the app uses for other absolute links (see api/geocode). */
const ORIGIN = process.env.PLATEMAPS_APP_URL ?? "https://platemaps.com";

/**
 * The signed-in user's invite link, the people they invited and the points
 * those invites paid. Gated on the session's own id (lib/forMeGate.ts
 * isReferralUser): signed out is 401, anyone else not on the list is 404.
 * Never cached.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }
  if (!isReferralUser(user.id)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const { invites, pointsEarned } = await getReferralSummary(user.id);
  return NextResponse.json(
    { link: `${ORIGIN}/i/${encodeURIComponent(user.name)}`, invites, pointsEarned },
    { headers: { "Cache-Control": "no-store" } }
  );
}
