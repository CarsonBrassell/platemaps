import { after } from "next/server";
import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import {
  clearPasswordHash,
  createPendingSignup,
  createSession,
  deleteAllSessions,
  deleteEmailVerificationsForUser,
  deletePasswordResetsForUser,
  deletePendingSignup,
  evictUntrustedIdentities,
  getIdentity,
  getUserByEmail,
  getUserById,
  linkIdentity,
  markEmailVerified,
  setPendingEmail,
  stampSessionReauth,
  touchIdentity,
  type IdentityInput,
  type OAuthFlow,
  type OAuthProvider,
  type ReauthPurpose,
  type User,
} from "@/lib/db";
import { sendSecurityNotice } from "@/lib/mail";
import { exchangeAppleCode, revokeStoredTokens } from "@/lib/oauth/apple";
import type { OAuthErrorReason } from "@/lib/oauth/errorCodes";
import { PENDING_COOKIE, issueFlowCookie, readFlowCookie } from "@/lib/oauth/flowCookies";
import type { IdTokenClaims } from "@/lib/oauth/idToken";
import { seal } from "@/lib/oauth/secretBox";
import { SESSION_COOKIE, getCurrentUser, setSessionCookie } from "@/lib/session";

/**
 * What happens once a provider token has been verified. Shared by the native
 * route and the website callback so the two entry points cannot drift into
 * different account rules. Server-only; call from a Route Handler.
 *
 * ## The account rule, in full
 *
 * 1. A returning provider sign-in reaches its account through the identity
 *    row with the same `(provider, subject)`.
 * 2. A first sign-in whose address the provider VOUCHES for (verified, not an
 *    Apple relay) and that matches an account is OFFERED that account: the
 *    identity is parked like a new sign-up, the screen asks "link it, or go
 *    back", and only the person's Link connects it and signs them in
 *    (`linkParkedIdentity`). Addresses here are mostly unconfirmed —
 *    signup never made anyone prove theirs — so when the account's address
 *    was never confirmed, the connection is treated as a password reset:
 *    password cleared, sessions and pending links ended. That is what stops
 *    whoever registered under your address first from keeping the account.
 *    (Owner decision, 2026-11-28: a matching sign-in may take the account;
 *    2026-12-01: after asking, not silently.)
 * 3. A match the provider does not vouch for gets nothing made and nothing
 *    linked; they are told to log in to that account and connect from
 *    Settings.
 * 4. Connecting needs a live session, a *confirmed* account email, and a
 *    re-authentication, and the flow row is pinned to that user from start to
 *    finish (`flow.userId`).
 *
 * By the time this runs the flow row has been taken (single use) and the
 * token's signature, audience and nonce have been checked. Nothing here
 * re-reads anything from the request body.
 */

/** The subset of `OAUTH_ERRORS` this function can produce. */
export type OAuthErrorCode = Extract<
  OAuthErrorReason,
  | "email_in_use"
  | "identity_in_use"
  | "provider_already_linked"
  | "session_mismatch"
  | "verify_email_first"
  | "not_linked"
>;

export type OAuthOutcome =
  | { status: "signed_in"; user: User }
  | {
      status: "needs_signup";
      provider: OAuthProvider;
      email: string | null;
      /** Set when the address already has an account: offer to link, not to create. */
      existing: ExistingAccount | null;
    }
  | { status: "linked" }
  | { status: "reauthed"; purpose: ReauthPurpose }
  | { status: "error"; code: OAuthErrorCode };

/** What the link prompt may say about the account the address belongs to. */
export type ExistingAccount = {
  username: string;
  /** Its address was never confirmed, so linking also clears its password. */
  passwordReset: boolean;
};

/**
 * The account a parked identity may be linked to: the one holding its
 * address, and only when the provider vouches for that address (verified,
 * not an Apple relay). Asked again at every step rather than remembered,
 * because the row is up to ten minutes old.
 */
export async function linkTargetFor(p: {
  email: string | null;
  emailVerified: boolean;
  emailIsPrivate: boolean;
}): Promise<User | null> {
  if (!p.email || !p.emailVerified || p.emailIsPrivate) return null;
  return getUserByEmail(p.email);
}

export const describeExisting = (owner: User): ExistingAccount => ({
  username: owner.name,
  passwordReset: !owner.emailVerifiedAt,
});

/**
 * "Link" on the prompt: connect the parked identity to the account that
 * holds its address and sign in. Null when there is no such account any
 * more, or it already has a different identity for this provider.
 */
export async function linkParkedIdentity(identity: IdentityInput): Promise<User | null> {
  const owner = await linkTargetFor(identity);
  return owner ? connectByVerifiedEmail(owner, identity, identity.provider) : null;
}

/**
 * `sam@example.com` → `s•••@example.com`. The finish screen shows which
 * address the account will get; it has no need of the whole thing, and the
 * pending cookie alone should not be enough to read it back out.
 */
export function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  return `${email[0]}•••${email.slice(at)}`;
}

/**
 * A provider sign-in whose verified address matches an existing account:
 * connect it and sign in. Returns null (caller refuses) if the account
 * already has a different identity for this provider.
 *
 * The provider proving the inbox is the same proof a password-reset email
 * gives, so it is treated like one. If the account's address was already
 * confirmed, nothing else changes. If it never was, whoever chose the
 * password may have registered under someone else's address, so the account
 * gets what a reset gives it: password cleared, every session and pending
 * link ended, other untrusted identities removed, address marked confirmed.
 * The owner can add a password again from Settings, and is emailed.
 */
async function connectByVerifiedEmail(
  owner: User,
  identity: IdentityInput,
  provider: OAuthProvider
): Promise<User | null> {
  if (!(await linkIdentity(owner.id, identity))) return null;
  if (!owner.emailVerifiedAt) {
    await clearPasswordHash(owner.id);
    await deletePasswordResetsForUser(owner.id);
    await deleteAllSessions(owner.id);
    await deleteEmailVerificationsForUser(owner.id);
    await setPendingEmail(owner.id, null);
    await markEmailVerified(owner.id);
    const evicted = await evictUntrustedIdentities(owner.id, owner.email);
    if (evicted.length) after(() => revokeStoredTokens(evicted));
  }
  await issueSession(owner.id);
  after(() => sendSecurityNotice(owner.email, owner.name, "linked", provider));
  return (await getUserById(owner.id)) ?? owner;
}

/** The same three calls the password login ends in — see auth/login. */
async function issueSession(userId: string): Promise<void> {
  const token = randomUUID();
  await createSession(token, userId);
  await setSessionCookie(token);
}

export async function completeOAuth(input: {
  flow: OAuthFlow;
  claims: IdTokenClaims;
  /** Apple's one-time authorization code, native flow only. */
  appleCode?: string | null;
}): Promise<OAuthOutcome> {
  const { flow, claims } = input;

  /* Apple first, before any decision: the code lives five minutes and is the
     only way to ever get a refresh token, which is the only way to revoke.
     The client id is the audience just verified, never a guess. A failed
     exchange is not a failed sign-in — see lib/oauth/apple.ts. */
  let refreshTokenEnc: string | null = null;
  if (flow.provider === "apple" && input.appleCode) {
    const refreshToken = await exchangeAppleCode(input.appleCode, claims.aud);
    if (refreshToken) refreshTokenEnc = seal(refreshToken);
  }

  const identity: IdentityInput = {
    provider: flow.provider,
    subject: claims.sub,
    email: claims.email,
    emailVerified: claims.emailVerified,
    emailIsPrivate: claims.isPrivateEmail,
    clientId: claims.aud,
    refreshTokenEnc,
  };

  /* An attempt that ends without an account (refused, abandoned, replaced)
     used to revoke the Apple authorization it had just been handed. That
     broke the person's NEXT try: Apple's servers forget the consent at once
     while the phone still treats the app as authorized, and the token that
     comes back then carries no email at all, so nothing can match and they
     are asked to make a second account (seen 2026-11-28). Revocation is for
     identities that were actually connected: account deletion, disconnect
     and reset eviction. An unused token is simply never stored. */
  const revokeFresh = () => {};

  const existing = await getIdentity(flow.provider, claims.sub);

  if (flow.intent === "signin") {
    if (existing) {
      await touchIdentity(identity);
      await issueSession(existing.user.id);
      return { status: "signed_in", user: existing.user };
    }

    const owner = claims.email ? await getUserByEmail(claims.email) : null;
    let holder: ExistingAccount | null = null;
    if (owner) {
      /* Only an address the provider vouches for may select an account, and
         never an Apple relay. Anything else is refused, as before. A vouched
         match is parked below like a new sign-up and the person is asked. */
      if (!(await linkTargetFor(identity))) {
        revokeFresh();
        return { status: "error", code: "email_in_use" };
      }
      holder = describeExisting(owner);
    }

    // One pending sign-up per browser. Whatever was waiting is replaced.
    const previous = await readFlowCookie(PENDING_COOKIE);
    if (previous) {
      const dropped = await deletePendingSignup(previous);
      void dropped; // not revoked: see revokeFresh above
    }
    const tokenHash = await issueFlowCookie(PENDING_COOKIE);
    await createPendingSignup(tokenHash, { ...identity, nextPath: flow.nextPath });
    return { status: "needs_signup", provider: flow.provider, email: claims.email, existing: holder };
  }

  /* link and reauth both act on an account, so both need the person at the
     keyboard to still be the one the flow row was created for. Without the
     pin, a flow started by A could be finished in a browser signed in as B
     and attach A's chosen identity to B. */
  const current = await getCurrentUser();
  if (!current || !flow.userId || current.id !== flow.userId) {
    if (!existing) revokeFresh();
    return { status: "error", code: "session_mismatch" };
  }

  if (flow.intent === "link") {
    // Re-checked here, not only at begin: the flow row is ten minutes old.
    if (!current.emailVerifiedAt) {
      if (!existing) revokeFresh();
      return { status: "error", code: "verify_email_first" };
    }
    if (existing) {
      if (existing.user.id !== current.id) return { status: "error", code: "identity_in_use" };
      // Already theirs: connecting it again is a no-op that succeeds.
      await touchIdentity(identity);
      return { status: "linked" };
    }
    if (!(await linkIdentity(current.id, identity))) {
      // Lost to a unique index: the account already has another identity for
      // this provider (one per provider in v1).
      revokeFresh();
      return { status: "error", code: "provider_already_linked" };
    }
    after(async () => {
      const send = await sendSecurityNotice(current.email, current.name, "linked", flow.provider);
      if (!send.ok && send.reason === "failed") {
        console.error(`sign-in method notice failed for ${current.id}: ${send.detail}`);
      }
    });
    return { status: "linked" };
  }

  /* reauth. The identity must ALREADY be this account's own — confirming with
     some other Google account proves nothing about this one. */
  if (!existing || existing.user.id !== current.id) {
    if (!existing) revokeFresh();
    return { status: "error", code: "not_linked" };
  }
  if (!flow.purpose) return { status: "error", code: "session_mismatch" };

  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (!sessionToken) return { status: "error", code: "session_mismatch" };

  await stampSessionReauth(sessionToken, current.id, flow.purpose);
  // Also the moment a missing or stale Apple refresh token gets repaired.
  await touchIdentity(identity);
  return { status: "reauthed", purpose: flow.purpose };
}
