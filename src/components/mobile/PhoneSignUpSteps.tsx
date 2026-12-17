"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAuth, type Account } from "@/lib/auth";
import { MIN_PASSWORD_LENGTH, checkPassword } from "@/lib/password";
import {
  DISPLAY_NAME_MAX,
  USERNAME_MAX,
  USERNAME_PATTERN,
  slugUsername,
  suggestUsernames,
} from "@/lib/usernameShape";
import { useSurfaceHref } from "@/lib/surfaceHref";

/**
 * The stepped sign-up (design: probe/signup-steps/mockup.html, approved).
 *
 * Welcome -> Name -> Username -> Email -> Password -> 13+/Terms -> "You're in".
 * One question per screen, a five-segment progress bar, a back arrow, and one
 * big Continue pill pinned to the bottom. Each screen is a `<form>`, so Enter
 * advances exactly like the pill does (and a disabled pill blocks it).
 *
 * Nothing is created until the consent step's "Create account". The server
 * checks every field again; when it refuses one (email already used, username
 * taken in the race), `routeError` sends the person back to the screen that
 * owns that field with the sentence the server gave.
 *
 * The account is made through `createAccount`, which hands it back instead of
 * adopting it: adopting flips the app to signed-in, which unmounts this very
 * flow before the "You're in" card could be seen. "Start exploring" adopts it.
 *
 * Same fields, same limits, same consent sentence as the old one-page form;
 * only the clothes changed.
 */

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

const STEPS = ["name", "user", "email", "pw", "agree", "done"] as const;
type Step = (typeof STEPS)[number];
const FORM_STEPS = 5;

/* Deliberately loose; the only real validation is a mail that arrives. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PW_HINT = `At least ${MIN_PASSWORD_LENGTH} characters and one number.`;

type Avail = { for: string; state: "ok" | "taken" | "unknown" } | null;

/** Which screen owns the problem a server sentence describes. Password first:
    "Don't put your username in your password" mentions both. */
function stepForError(message: string, fallback: Step): Step {
  const m = message.toLowerCase();
  if (m.includes("password")) return "pw";
  if (m.includes("email")) return "email";
  if (m.includes("username") || m.includes("language")) return "user";
  if (m.includes("name")) return "name";
  return fallback;
}

/** The mono "Step N of 5" label, the Fraunces question and the sub line. */
function Heading({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <>
      <p className="mono-label mb-3 text-pm-orange-text">
        Step {n} of {FORM_STEPS}
      </p>
      <h1 className="font-display text-[31px] font-semibold leading-[1.12] tracking-tight text-pm-charcoal">
        {title}
      </h1>
      {sub && <p className="mt-2.5 text-[15px] leading-snug text-pm-grey-text">{sub}</p>}
    </>
  );
}

export function PhoneSignUpSteps({
  inSheet,
  onExit,
}: {
  inSheet: boolean;
  /** Back from the first step: return to the welcome screen. */
  onExit: () => void;
}) {
  const { createAccount, completeOAuth } = useAuth();
  const sh = useSurfaceHref();
  const [step, setStep] = useState<Step>("name");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Account | null>(null);
  const [avail, setAvail] = useState<Avail>(null);
  const [chips, setChips] = useState<{ for: string; list: string[] } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const index = STEPS.indexOf(step);
  const shapeOk = USERNAME_PATTERN.test(username);

  /* Each screen opens with its field focused, like the mockup. */
  useEffect(() => {
    inputRef.current?.focus();
  }, [step]);

  /* Live availability: a lightweight GET that answers only true/false, after a
     short pause so typing does not spend the rate limit. Stale answers are
     dropped (`dead`) and the verdict is only trusted for the exact text it was
     asked about (`avail.for`). */
  useEffect(() => {
    if (step !== "user" || !shapeOk) return;
    let dead = false;
    const asked = username;
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/username-available?u=${encodeURIComponent(asked)}`, {
          cache: "no-store",
        });
        if (dead) return;
        if (!res.ok) {
          setAvail({ for: asked, state: "unknown" });
          return;
        }
        const data = (await res.json()) as { available?: unknown };
        if (!dead) setAvail({ for: asked, state: data.available === true ? "ok" : "taken" });
      } catch {
        if (!dead) setAvail({ for: asked, state: "unknown" });
      }
    }, 350);
    return () => {
      dead = true;
      window.clearTimeout(t);
    };
  }, [step, username, shapeOk]);

  /* Ideas drawn from the Name, each one checked so a chip is never a promise
     that bounces. Once per Name, when the username screen opens. */
  useEffect(() => {
    if (step !== "user") return;
    const asked = name.trim();
    const candidates = suggestUsernames(asked);
    if (candidates.length === 0) return;
    let dead = false;
    void (async () => {
      const checked = await Promise.all(
        candidates.map(async (c) => {
          try {
            const res = await fetch(`/api/auth/username-available?u=${encodeURIComponent(c)}`, {
              cache: "no-store",
            });
            if (!res.ok) return null;
            const data = (await res.json()) as { available?: unknown };
            return data.available === true ? c : null;
          } catch {
            return null;
          }
        })
      );
      if (!dead) setChips({ for: asked, list: checked.filter((c): c is string => c !== null) });
    })();
    return () => {
      dead = true;
    };
  }, [step, name]);

  const userState: "empty" | "invalid" | "checking" | "ok" | "taken" | "unknown" = !username
    ? "empty"
    : !shapeOk
      ? "invalid"
      : avail && avail.for === username
        ? avail.state
        : "checking";

  const weak = password ? checkPassword(password, { name: username, email }) : null;

  /** Whether this screen's answer is good enough to move on. */
  const canContinue =
    step === "name"
      ? name.trim().length > 0
      : step === "user"
        ? userState === "ok" || userState === "unknown"
        : step === "email"
          ? EMAIL_RE.test(email.trim())
          : step === "pw"
            ? password.length > 0 && weak === null
            : step === "agree"
              ? agreed
              : true;

  function go(to: Step) {
    setError("");
    setStep(to);
  }

  function back() {
    if (step === "name") onExit();
    else go(STEPS[Math.max(0, index - 1)]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !canContinue) return;
    if (step !== "agree") {
      go(STEPS[index + 1]);
      return;
    }
    setBusy(true);
    setError("");
    /* A request that throws (connection dropped) or never answers used to leave
       the button on "One moment…" for good: nothing caught it and nothing timed
       it out. The server may still have made the account before the answer was
       lost, so ask who we are before calling it a failure; a second Create
       account would otherwise be told the email is taken by its own account. */
    let result: Awaited<ReturnType<typeof createAccount>>;
    try {
      result = await Promise.race([
        createAccount(username, email.trim(), password, true, name.trim()),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 20000)),
      ]);
    } catch {
      result = { error: "Couldn't reach PlateMaps. Check your connection and try again." };
      try {
        const me = await fetch("/api/auth/me", { cache: "no-store" });
        const data = (await me.json()) as { user?: Account | null };
        if (data.user && data.user.name.toLowerCase() === username.toLowerCase()) {
          result = { error: null, account: data.user };
        }
      } catch {
        /* still offline: the message above stands */
      }
    }
    setBusy(false);
    if (result.error || !result.account) {
      const message = result.error ?? "Something went wrong. Try again.";
      setError(message);
      setStep(stepForError(message, "agree"));
      return;
    }
    setCreated(result.account);
    setStep("done");
  }

  const pad = inSheet ? "px-6" : "px-6";
  const first = name.trim().split(/\s+/)[0] || "there";
  const shownName = created?.displayName ?? (name.trim() || username);
  const shownUser = created?.name ?? username;

  const note = (text: ReactNode, tone: "plain" | "ok" | "bad" = "plain") => (
    <p
      role={tone === "bad" ? "alert" : undefined}
      aria-live={tone === "bad" ? undefined : "polite"}
      className={`mt-2.5 min-h-[18px] text-[13px] ${
        tone === "ok" ? "font-medium text-emerald-700" : tone === "bad" ? "text-red-700" : "text-pm-grey-text"
      }`}
    >
      {text}
    </p>
  );

  /* The shared field: a big bare input on a charcoal underline that turns
     orange while it has focus. */
  const field = (props: {
    id: string;
    label: string;
    value: string;
    onChange: (v: string) => void;
    type?: string;
    placeholder?: string;
    autoComplete?: string;
    inputMode?: "email" | "text";
    maxLength?: number;
    mono?: boolean;
    prefix?: string;
  }) => (
    <div className="mt-8 flex items-center border-b-2 border-pm-charcoal pb-2 focus-within:border-pm-orange">
      {props.prefix && (
        <span aria-hidden="true" className="mr-0.5 font-mono text-2xl font-medium text-pm-grey-text">
          {props.prefix}
        </span>
      )}
      <label htmlFor={props.id} className="sr-only">
        {props.label}
      </label>
      <input
        ref={inputRef}
        id={props.id}
        type={props.type ?? "text"}
        value={props.value}
        onChange={(e) => {
          if (error) setError("");
          props.onChange(e.target.value);
        }}
        placeholder={props.placeholder}
        autoComplete={props.autoComplete}
        inputMode={props.inputMode}
        maxLength={props.maxLength}
        autoCapitalize={props.type === "email" || props.mono ? "none" : "words"}
        autoCorrect="off"
        spellCheck={false}
        className={`min-h-11 min-w-0 flex-1 bg-transparent text-[26px] text-pm-charcoal outline-none placeholder:text-pm-grey-text/60 ${
          props.mono ? "font-mono font-medium" : "font-medium"
        }`}
      />
    </div>
  );

  const showChips =
    step === "user" &&
    userState !== "ok" &&
    userState !== "checking" &&
    chips !== null &&
    chips.for === name.trim() &&
    chips.list.some((c) => c !== username);

  let body: ReactNode = null;
  if (step === "name") {
    body = (
      <>
        <Heading
          n={1}
          title="What's your name?"
          sub="This is how friends find you. It can be anything: your real name or a nickname."
        />
        {field({
          id: "signup-name",
          label: "Your name",
          value: name,
          onChange: (v) => {
            setName(v);
          },
          placeholder: "Maya Ellis",
          autoComplete: "name",
          maxLength: DISPLAY_NAME_MAX,
        })}
        {error ? note(error, "bad") : note("Shown on your profile.")}
      </>
    );
  } else if (step === "user") {
    const msg =
      userState === "empty"
        ? "No spaces, @ or emoji."
        : userState === "invalid"
          ? username.length < 3
            ? "At least 3 characters."
            : "No spaces, @ or emoji."
          : userState === "checking"
            ? "Checking…"
            : userState === "taken"
              ? "That username isn't available."
              : userState === "unknown"
                ? "Couldn't check right now. We'll confirm when you finish."
                : `✓ @${username} is available`;
    body = (
      <>
        <Heading n={2} title="Pick a username" sub="Your unique @handle. You can change it later." />
        {field({
          id: "signup-username",
          label: "Username",
          value: username,
          onChange: (v) => {
            setUsername(slugUsername(v));
          },
          autoComplete: "username",
          maxLength: USERNAME_MAX,
          mono: true,
          prefix: "@",
        })}
        {error
          ? note(error, "bad")
          : note(msg, userState === "ok" ? "ok" : userState === "taken" ? "bad" : "plain")}
        {showChips && (
          <div className="mt-3.5 flex flex-wrap gap-2" aria-label="Suggested usernames">
            {chips.list
              .filter((c) => c !== username)
              .slice(0, 3)
              .map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setUsername(c);
                    setError("");
                    inputRef.current?.focus();
                  }}
                  className={`min-h-11 rounded-full bg-white px-3.5 font-mono text-[13px] text-pm-charcoal transition-transform active:scale-[0.97] ${FOCUS}`}
                >
                  @{c}
                </button>
              ))}
          </div>
        )}
      </>
    );
  } else if (step === "email") {
    body = (
      <>
        <Heading
          n={3}
          title="What's your email?"
          sub="For logging in and resetting your password. Never shown to anyone."
        />
        {field({
          id: "signup-email",
          label: "Email",
          value: email,
          onChange: setEmail,
          type: "email",
          placeholder: "name@email.com",
          autoComplete: "email",
          inputMode: "email",
        })}
        {error ? note(error, "bad") : note("")}
      </>
    );
  } else if (step === "pw") {
    body = (
      <>
        <Heading n={4} title="Create a password" sub={PW_HINT} />
        {field({
          id: "signup-password",
          label: "Password",
          value: password,
          onChange: setPassword,
          type: "password",
          placeholder: "••••••••",
          autoComplete: "new-password",
        })}
        {error
          ? note(error, "bad")
          : password
            ? weak
              ? note(weak, "bad")
              : note("✓ Looks good", "ok")
            : note("")}
      </>
    );
  } else if (step === "agree") {
    body = (
      <>
        <Heading n={5} title="One last thing" sub="PlateMaps is for people 13 and older." />
        <label className="mt-7 flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-relaxed text-pm-charcoal">
          <input
            ref={inputRef}
            type="checkbox"
            checked={agreed}
            onChange={(e) => {
              setAgreed(e.target.checked);
              if (error) setError("");
            }}
            className={`mt-0.5 h-6 w-6 shrink-0 accent-pm-orange ${FOCUS}`}
          />
          <span>
            I am 13 or older and I agree to the{" "}
            <a
              href={sh("/m/terms")}
              target="_blank"
              rel="noopener noreferrer"
              className="text-pm-orange-text underline underline-offset-2"
            >
              Terms of Service
            </a>{" "}
            and{" "}
            <a
              href={sh("/m/privacy")}
              target="_blank"
              rel="noopener noreferrer"
              className="text-pm-orange-text underline underline-offset-2"
            >
              Privacy Policy
            </a>
            .
          </span>
        </label>
        {error && note(error, "bad")}
      </>
    );
  } else {
    body = (
      <div className="pt-16">
        <h1 className="font-display text-[31px] font-semibold leading-[1.12] tracking-tight text-pm-charcoal">
          You&rsquo;re in, {first}.
        </h1>
        <p className="mt-2.5 text-[15px] leading-snug text-pm-grey-text">
          Here&rsquo;s how you&rsquo;ll show up on PlateMaps.
        </p>
        <div className="mt-7 rounded-[22px] bg-white p-5 text-center">
          <div
            aria-hidden="true"
            className="mx-auto flex h-[84px] w-[84px] items-center justify-center rounded-full bg-pm-orange-tint font-display text-[32px] font-semibold text-pm-orange-text"
          >
            {(shownName[0] ?? "?").toUpperCase()}
          </div>
          <p className="font-display mt-3 text-[21px] font-semibold text-pm-charcoal">{shownName}</p>
          <p className="mt-0.5 font-mono text-sm font-medium text-pm-grey-text">@{shownUser}</p>
          <div className="mt-4 flex items-center gap-2.5 rounded-2xl bg-pm-grey-tint/60 p-3 text-left">
            <div
              aria-hidden="true"
              className="font-display flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-pm-orange-tint text-sm font-semibold text-pm-orange-text"
            >
              {(shownName[0] ?? "?").toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate font-mono text-sm font-medium text-pm-charcoal">{shownUser}</p>
              <p className="text-xs text-pm-grey-text">How you&rsquo;ll show up on your plates</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={step === "done" ? (e) => e.preventDefault() : submit}
      noValidate
      className={`flex flex-1 flex-col ${inSheet ? "min-h-full" : "min-h-dvh"}`}
    >
      {step !== "done" && (
        <div className={`flex items-center gap-2.5 pr-6 ${inSheet ? "pt-2" : "pt-4"} pl-3`}>
          <button
            type="button"
            onClick={back}
            aria-label="Back"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-pm-charcoal ${FOCUS}`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
          </button>
          <div
            role="progressbar"
            aria-label="Sign-up progress"
            aria-valuemin={1}
            aria-valuemax={FORM_STEPS}
            aria-valuenow={index + 1}
            className="flex flex-1 gap-[5px]"
          >
            {Array.from({ length: FORM_STEPS }, (_, k) => (
              <i
                key={k}
                className={`h-1 flex-1 rounded-full transition-colors motion-reduce:transition-none ${
                  k <= index ? "bg-pm-orange" : "bg-pm-grey-tint"
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* key: each screen fades in fresh; the animation class is already
          switched off under prefers-reduced-motion. */}
      <div key={step} className={`animate-fade-in flex-1 ${pad} ${step === "done" ? "" : "pt-8"}`}>
        {body}
      </div>

      <div className={`${pad} pt-4 ${inSheet ? "pb-[max(1.5rem,env(safe-area-inset-bottom))]" : "pb-28"}`}>
        {step === "done" ? (
          <button
            type="button"
            onClick={() => created && completeOAuth(created)}
            className={`min-h-[54px] w-full rounded-full bg-pm-orange px-4 text-base font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] ${FOCUS}`}
          >
            Start exploring
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canContinue || busy}
            className={`min-h-[54px] w-full rounded-full bg-pm-orange px-4 text-base font-semibold text-[#F7F4EC] transition-[opacity,transform] active:scale-[0.97] disabled:opacity-35 ${FOCUS}`}
          >
            {step === "agree" ? (busy ? "One moment…" : "Create account") : "Continue"}
          </button>
        )}
      </div>
    </form>
  );
}
