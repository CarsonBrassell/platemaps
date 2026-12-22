import { spendOk } from "@/lib/spendGuard";
/**
 * Outbound mail — currently one letter, the address verification link.
 *
 * Server-only, in the same sense `lib/db.ts` is: it reads secrets off
 * `process.env` and must never be pulled into a client component.
 *
 * There is no mail provider in `package.json` and no key in `.env.local`, and
 * this file is deliberately shaped so that stays a one-line problem rather than
 * a reason not to build the feature. Set `RESEND_API_KEY` and `MAIL_FROM` and
 * mail goes out; leave them unset and `send` reports `"unconfigured"` instead
 * of pretending.
 *
 * The distinction matters more than it looks. A mailer that swallows its own
 * failure produces the worst possible version of this feature: an app that says
 * "check your inbox" to somebody whose inbox will never receive anything, about
 * the one address they need in order to get their account back.
 */

export type SendResult =
  | { ok: true }
  /** No provider configured. In development this is normal — see `deliver`. */
  | { ok: false; reason: "unconfigured" }
  | { ok: false; reason: "failed"; detail: string };

/**
 * Where this deployment lives, for building links that arrive in mail.
 *
 * **Never derived from the request's `Host` header**, which the caller
 * controls: a forged host turns a verification mail into a link that posts the
 * token to somebody else's server, and the mail is genuine, so it looks right.
 * An env var can be wrong, but it can't be wrong on demand.
 */
export function appUrl(): string {
  const configured = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/$/, "");

  // Vercel supplies the production domain to the build and the runtime.
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;

  return "http://localhost:3000";
}

async function deliver(to: string, subject: string, text: string): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;

  if (!key || !from) {
    // Development gets the letter on the server console, which makes the whole
    // flow testable with no account anywhere. Production gets nothing and says
    // so — the caller turns this into a visible error.
    if (process.env.NODE_ENV !== "production") {
      console.log(`\n--- mail to ${to} ---\n${subject}\n\n${text}\n---\n`);
    }
    return { ok: false, reason: "unconfigured" };
  }

  // Resend is a third-party network call on the critical path of "the user is
  // staring at a button that says Sending…" — an unbounded fetch here means a
  // slow or unreachable provider hangs the caller indefinitely. Bounded to a
  // handful of seconds and turned into an ordinary failed-send result rather
  // than left to hang or to throw an uncaught abort error.
  if (!(await spendOk("email"))) return { ok: false, reason: "failed", detail: "cost guard" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, text }),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, reason: "failed", detail: `${res.status}` };
    return { ok: true };
  } catch (error) {
    const detail = controller.signal.aborted ? "timed out" : String(error);
    return { ok: false, reason: "failed", detail };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * The verification letter.
 *
 * Plain text, not HTML: it is two sentences and a URL, and a text part is the
 * one thing every client renders identically. It names the address being
 * confirmed, because the whole point of this mail is that it may have arrived
 * somewhere unintended — someone reading a confirmation for an address they
 * didn't ask about needs to be able to tell that at a glance.
 */
export function sendVerificationEmail(to: string, token: string): Promise<SendResult> {
  const link = `${appUrl()}/verify-email?token=${encodeURIComponent(token)}`;

  return deliver(
    to,
    "Confirm your PlateMaps email",
    [
      `Confirm ${to} as the address on your PlateMaps account:`,
      "",
      link,
      "",
      "The link works once and expires in 24 hours.",
      "If you didn't ask for this, ignore it — nothing changes until the link is opened.",
    ].join("\n")
  );
}

/**
 * The reset letter.
 *
 * It names the account, because this is the one mail here that gets sent to
 * people who did not ask for it — anybody can type an address into the forgot
 * form. Someone who receives this uninvited should be able to see at a glance
 * whose account it concerns, and be told plainly that ignoring it is enough.
 */
export function sendPasswordResetEmail(
  to: string,
  username: string,
  token: string
): Promise<SendResult> {
  const link = `${appUrl()}/reset-password?token=${encodeURIComponent(token)}`;

  return deliver(
    to,
    "Reset your PlateMaps password",
    [
      `Set a new password for the PlateMaps account @${username}:`,
      "",
      link,
      "",
      "The link works once and expires in one hour.",
      "If you didn't ask for this, ignore it. Your password stays as it is, and",
      "whoever asked cannot see this message.",
    ].join("\n")
  );
}

/**
 * A notice that something about how the account is signed in to has changed.
 *
 * These exist for the person who did NOT do it. Connecting a sign-in method,
 * adding a password to an account that had none, asking to move the address
 * and removing a sign-in method are each how somebody holding a borrowed
 * session would dig in — and on an account with no password, the confirmation
 * in front of the first three is only "Google is still signed in on this
 * browser". The letter is what lets the real owner find out.
 *
 * Always to the address on file at the time, never to a new or pending one.
 * Plain text, and the only link is to Settings on `appUrl()`: a notice that
 * carried an action link would be a template for phishing its own readers.
 * `provider` is one of two fixed words, never text from a token.
 */
export function sendSecurityNotice(
  to: string,
  username: string,
  kind: "linked" | "password_added" | "email_change_requested" | "signin_removed",
  provider?: "google" | "apple"
): Promise<SendResult> {
  const service = provider === "apple" ? "Apple" : provider === "google" ? "Google" : "A sign-in method";
  const settings = `${appUrl()}/account/settings`;

  const [subject, what] = {
    linked: [
      "A new sign-in method was connected to your PlateMaps account",
      `${service} sign-in was connected to the PlateMaps account @${username}.`,
    ],
    password_added: [
      "A password was added to your PlateMaps account",
      `A password was added to the PlateMaps account @${username}.`,
    ],
    email_change_requested: [
      "A change of email was requested on your PlateMaps account",
      `Someone asked to move the PlateMaps account @${username} to a different email address. Nothing changes unless the link sent to the new address is opened.`,
    ],
    signin_removed: [
      "A sign-in method was disconnected from your PlateMaps account",
      `${service} sign-in was disconnected from the PlateMaps account @${username}.`,
    ],
  }[kind];

  return deliver(
    to,
    subject,
    [
      what,
      "",
      "If this was you, there is nothing to do.",
      "If it wasn't, reset your password from the log-in screen (Forgot password),",
      "which signs out every device, then review your sign-in methods here:",
      "",
      settings,
    ].join("\n")
  );
}

/**
 * A note to whoever runs the site that something needs a human look.
 *
 * Same recipient rule as `sendReportNotice` below: `MODERATION_EMAIL`, falling
 * back to `MAIL_FROM`. Used when contact matching hands out unusually many
 * matches in a day — the limits slow someone testing a list of addresses, and
 * this is how a person finds out it is happening.
 *
 * The caller passes fixed sentences and counts. Nothing a user typed or
 * uploaded belongs in either argument.
 */
export function sendOwnerAlert(subject: string, text: string): Promise<SendResult> {
  const to = process.env.MODERATION_EMAIL || process.env.MAIL_FROM;
  if (!to) return Promise.resolve({ ok: false, reason: "unconfigured" });
  return deliver(to, subject, text);
}

/**
 * Tells someone their phone number left their account because another
 * account confirmed it.
 *
 * Usually that is the same person with a second account, or a number the
 * carrier has given to somebody new. Either way the previous holder should
 * hear about it rather than quietly stop being findable. The letter does not
 * contain the number — it goes to an inbox, and the number is the one thing
 * this app has taken care never to write down.
 */
export function sendPhoneMovedEmail(to: string): Promise<SendResult> {
  return deliver(
    to,
    "Your phone number was removed from your PlateMaps account",
    [
      "The phone number on your PlateMaps account was confirmed by another account,",
      "so it has been removed from yours. If you still use that number, add it again",
      "in Settings. Nothing else about your account changed.",
    ].join("\n")
  );
}

/**
 * Tells the moderator a plate was reported.
 *
 * Goes to `MODERATION_EMAIL`, falling back to `MAIL_FROM` so a deployment that
 * configured mail at all has somewhere to send this rather than silently
 * dropping it. A report nobody sees is the same as the button that did nothing.
 *
 * Deliberately not sent to the reporter: they already got the confirmation in
 * the app, and mailing them would tell an abusive reporter exactly how much
 * attention their reports get.
 */
export function sendReportNotice(input: {
  /** What was reported. A comment's `postId` is the plate it sits under. */
  kind: "post" | "comment" | "user";
  postId?: string | null;
  commentId?: string | null;
  reportedUserId?: string | null;
  reason: string;
  note: string | null;
  reporterName: string;
  openCount: number;
}): Promise<SendResult> {
  const to = process.env.MODERATION_EMAIL || process.env.MAIL_FROM;
  if (!to) return Promise.resolve({ ok: false, reason: "unconfigured" });

  const noun = input.kind === "post" ? "plate" : input.kind === "comment" ? "comment" : "user";
  const where =
    input.kind === "user"
      ? `User: ${appUrl()}/u/${input.reportedUserId}`
      : input.kind === "comment"
        ? `Comment ${input.commentId} on: ${appUrl()}/feed?post=${input.postId}`
        : `Post: ${appUrl()}/feed?post=${input.postId}`;

  const lines = [
    `Reported by: ${input.reporterName}`,
    `Reason: ${input.reason}`,
    input.note ? `Note: ${input.note}` : null,
    "",
    `Open reports on this ${noun}: ${input.openCount}`,
    where,
  ].filter(Boolean);

  return deliver(
    to,
    `PlateMaps report (${noun}) — ${input.reason} (${input.openCount} open)`,
    lines.join("\n"),
  );
}

/**
 * A promotional / welcome HTML letter with RFC 8058 one-click unsubscribe headers.
 * Used by the notification cron (lib/notifySchedule.ts). Never throws.
 */
export async function sendHtmlMail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Absolute URL a bare POST to which unsubscribes (List-Unsubscribe). */
  oneClickUrl: string;
}): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return { ok: false, reason: "unconfigured" };
  if (!(await spendOk("email"))) return { ok: false, reason: "failed", detail: "cost guard" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
        headers: {
          "List-Unsubscribe": `<${opts.oneClickUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, reason: "failed", detail: `${res.status}` };
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: "failed", detail: controller.signal.aborted ? "timed out" : String(error) };
  } finally {
    clearTimeout(timeout);
  }
}
