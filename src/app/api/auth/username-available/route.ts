import { NextRequest, NextResponse } from "next/server";
import { getUserByName } from "@/lib/db";
import { clientIpBucket } from "@/lib/loginThrottle";
import { limitOrReject } from "@/lib/rateLimit";
import { checkNewUsername } from "@/lib/username";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Live "is this @username free?" for the stepped sign-up. Answers only
 * `{ available: boolean }` - no reason, no account details - so it tells a
 * stranger no more than the signup form's own "already taken" would. A name
 * that fails the new-username rule (shape, moderation, reserved) is simply
 * `available: false`. Rate limited per IP bucket because it is a lookup anyone
 * can run signed out.
 */
export async function GET(req: NextRequest) {
  const limited = await limitOrReject({
    scope: "username-available:ip",
    key: clientIpBucket(req),
    max: 90,
    windowMinutes: 10,
  });
  if (limited) return limited;

  const name = req.nextUrl.searchParams.get("u") ?? "";
  if (checkNewUsername(name)) {
    return NextResponse.json({ available: false }, { headers: NO_STORE });
  }
  const taken = await getUserByName(name);
  return NextResponse.json({ available: !taken }, { headers: NO_STORE });
}
