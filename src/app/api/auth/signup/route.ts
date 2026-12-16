import { NextRequest, NextResponse, after } from "next/server";
import { accountJson } from "@/lib/account";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { getUserByEmail, getUserByName, createUser, createSession } from "@/lib/db";
import { setSessionCookie } from "@/lib/session";
import { checkPassword } from "@/lib/password";
import { checkEmail, normalizeEmail } from "@/lib/emailAddress";
import { checkDisplayName, checkNewUsername } from "@/lib/username";
import { userConflictMessage } from "@/lib/uniqueViolation";
import { clientIpBucket } from "@/lib/loginThrottle";
import { issueEmailVerification } from "@/lib/emailVerification";
import { contactsMatchEnabled } from "@/lib/contactsConfig";
import { limitOrReject } from "@/lib/rateLimit";
import { isSameOriginRequest } from "@/lib/originCheck";
import { captureReferral } from "@/lib/referrals";
import { sendWelcomeEmail } from "@/lib/notifySchedule";

export async function POST(req: NextRequest) {
  // Signup ends in setSessionCookie just like login does, so it needs the same
  // guard: a cross-site <form enctype="text/plain"> can otherwise sign a
  // visitor into an account the attacker made and holds the password to
  // (login CSRF) — see lib/originCheck.ts.
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: "Bad request." }, { status: 403 });
  }

  // Keyed on the IPv6 /64 rather than the full address (IPv4 is unchanged):
  // one IPv6 subscriber holds a whole block and could otherwise mint five
  // accounts an hour from each of its addresses. See clientIpBucket.
  const limited = await limitOrReject({
    scope: "signup:ip",
    key: clientIpBucket(req),
    max: 5,
    windowMinutes: 60,
  });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const { name, displayName, email, password, agreedToTerms } = body as Record<string, unknown>;

  if (!name || !email || !password) {
    return NextResponse.json({ error: "Fill in every field." }, { status: 400 });
  }

  /* Shape-checked before anything else touches it. An address that cannot
     receive mail produces an account that can never verify, reset or recover —
     every route out of that state mails a link. Normalised at the same time so
     the uniqueness check below and every later lookup compare the same
     string. */
  const badEmail = checkEmail(String(email));
  if (badEmail) {
    return NextResponse.json({ error: badEmail }, { status: 400 });
  }
  const address = normalizeEmail(String(email));

  /* The @username: lowercase 3-30 of a-z 0-9 . _, then the stricter
     moderation tier and the reserved list - all in lib/username.ts. */
  const badName = checkNewUsername(name);
  if (badName) return NextResponse.json({ error: badName.error }, { status: badName.status });

  const shownName = checkDisplayName(displayName);
  if (!shownName.ok) {
    return NextResponse.json({ error: shownName.error }, { status: shownName.status });
  }

  // Checked against the username and address being created, so a password
  // can't be the very thing it is protecting. See lib/password.ts for why
  // there are no digit/symbol requirements.
  const weak = checkPassword(String(password), { name: String(name), email: address });
  if (weak) {
    return NextResponse.json({ error: weak }, { status: 400 });
  }

  if (agreedToTerms !== true) {
    return NextResponse.json(
      { error: "You must confirm you are 13 or older and agree to the Terms of Service and Privacy Policy to create an account." },
      { status: 400 }
    );
  }

  if (await getUserByEmail(address)) {
    return NextResponse.json(
      { error: "An account with that email already exists." },
      { status: 409 }
    );
  }

  if (await getUserByName(String(name))) {
    return NextResponse.json(
      { error: "That username is already taken." },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(String(password), 10);

  /* The checks above answer the common case; this answers the race. Two people
     can pass the same `getUserByName` before either writes, and the unique
     index — not the check — is what actually keeps the name single. Measured:
     four concurrent signups on one new username produced three 500s and one
     success before this existed. See lib/uniqueViolation.ts. */
  let user;
  try {
    user = await createUser({
      id: randomUUID(),
      name: String(name),
      displayName: shownName.value,
      email: address,
      passwordHash,
    });
  } catch (error) {
    const conflict = userConflictMessage(error);
    // Not a constraint we know how to explain — let it be a 500 rather than
    // dressing an unknown failure up as "already taken".
    if (!conflict) throw error;
    return NextResponse.json({ error: conflict }, { status: 409 });
  }

  const token = randomUUID();
  await createSession(token, user.id);

  await setSessionCookie(token);

  // A pm_ref cookie from a /i/<handle> link ties this new account to its inviter.
  await captureReferral(user.id);

  // Welcome email, after the response; sign-up never depends on it (lib/notifySchedule.ts).
  after(() => sendWelcomeEmail({ id: user.id, email: address, name: user.displayName ?? user.name }));

  /* The confirmation link, sent once, after the response. Until this existed
     almost no account had a confirmed address, because nothing ever mailed
     one unasked. Best effort in the strict sense: the account and the session
     already exist, so a mailer that is down, unconfigured or slow must not
     turn a successful signup into an error, or hold the answer back for the
     seconds its timeout allows — a person who gives up and taps Create
     account again would be told the name is taken, by their own new account.
     `after`, not a dropped `await`: an un-awaited promise can be frozen when
     the response is sent, and `after` keeps the function alive until it
     settles. The person can ask for the link again from Settings.

     Only while find-from-contacts is switched on. A confirmed address is what
     that feature needs from every new account; with it off, signup mails
     nothing, exactly as it did before the feature existed. */
  if (contactsMatchEnabled()) {
    after(async () => {
      try {
        await issueEmailVerification(user, address);
      } catch {
        /* see above */
      }
    });
  }

  return NextResponse.json(accountJson(user));
}
