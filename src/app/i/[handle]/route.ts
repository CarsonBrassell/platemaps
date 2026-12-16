import { NextRequest, NextResponse } from "next/server";
import { getUserByName } from "@/lib/db";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE } from "@/lib/referrals";
import { SESSION_COOKIE } from "@/lib/session";

/**
 * A referral link, /i/<username>. One route for phone and web: it remembers who
 * invited you (httpOnly `pm_ref`, 30 days) and sends you on to sign-up.
 * /account is the sign-in/sign-up page; the proxy sends a phone's browser on to
 * its /m twin. Someone already signed in goes to the feed instead — the cookie
 * is still set, but captureReferral only ever runs for a newly created account.
 * An unknown handle just redirects, with no cookie.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ handle: string }> }
) {
  const { handle } = await params;
  const signedIn = req.cookies.has(SESSION_COOKIE);
  const res = NextResponse.redirect(new URL(signedIn ? "/feed" : "/account", req.url), 307);
  res.headers.set("Cache-Control", "no-store");

  let inviter = null;
  try {
    inviter = await getUserByName(decodeURIComponent(handle).slice(0, 60));
  } catch {
    /* unknown or malformed handle: fall through with no cookie */
  }
  if (inviter) {
    res.cookies.set(REFERRAL_COOKIE, inviter.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: REFERRAL_COOKIE_MAX_AGE,
    });
  }
  return res;
}
