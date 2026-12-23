"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { BrandMark, WordMark } from "@/components/BrandMark";
import { useAuth } from "@/lib/auth";
import { useQueryParams } from "@/lib/queryString";
import { SocialButtons, useSocialSignIn } from "@/components/account/SocialButtons";
import { FinishSignUp } from "@/components/account/FinishSignUp";
import { PhoneSignUpSteps } from "@/components/mobile/PhoneSignUpSteps";
import { useSurfaceHref } from "@/lib/surfaceHref";

/**
 * Signed-out profile: the welcome screen, the stepped sign-up, and log in.
 *
 * Welcome (Create account / Log in / Apple + Google / Not now) leads either
 * into `PhoneSignUpSteps` (one question per screen, approved mockup in
 * probe/signup-steps) or into a single simple login screen (email + password).
 * `/account` on the website renders this same component, so both surfaces get
 * the same flow.
 *
 * The first-open sheet (`PhoneSignUpSheet`) hosts it with `variant="sheet"` and
 * supplies `onNotNow`; on the Profile tab there is nothing to dismiss, so the
 * welcome screen has no "Not now".
 */

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/** 16px, or iOS zooms. The card around both fields carries the focus ring. */
const LOGIN_INPUT =
  "min-h-[54px] min-w-0 flex-1 bg-transparent pr-3 text-base text-[#17140f] outline-none placeholder:text-zinc-500";

/* Deliberately loose; see the signup steps. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Mode = "welcome" | "signup" | "login";

export function PhoneProfileAuth({
  prompt = null,
  variant = "page",
  initialMode = "welcome",
  onNotNow,
}: {
  /** Why the visitor is here ("Sign up to post a plate"), from a gated tap. */
  prompt?: string | null;
  /** "sheet": no page chrome - sits inside the sign-up sheet. */
  variant?: "page" | "sheet";
  initialMode?: Mode;
  /** The sheet's dismiss. Present, the welcome screen offers "Not now". */
  onNotNow?: () => void;
}) {
  const { signIn } = useAuth();
  const sh = useSurfaceHref();
  const [mode, setMode] = useState<Mode>(initialMode);
  const inSheet = variant === "sheet";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [badFields, setBadFields] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  /* Apple / Google sign-in. Inert unless the server says a provider is
     configured: SocialButtons then renders nothing. */
  const social = useSocialSignIn();
  const rawNext = useQueryParams().get("next");
  const oldBuild = social.availability?.mode === "none" && social.availability.oldBuild;

  const clear = (field: string) => {
    setBadFields((f) => (f.includes(field) ? f.filter((x) => x !== field) : f));
    if (error) setError("");
  };

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError("");
    const fields: string[] = [];
    let message = "";
    if (!email) {
      fields.push("email");
      message = "Enter your email.";
    } else if (!EMAIL_RE.test(email)) {
      fields.push("email");
      message = "That email doesn't look right - check it for a typo.";
    }
    if (!password) {
      fields.push("password");
      message ||= "Enter your password.";
    }
    if (fields.length > 0) {
      setBadFields(fields);
      setError(message);
      return;
    }
    setSubmitting(true);
    const result = await signIn(email, password);
    setSubmitting(false);
    if (result) {
      setError(result);
      const lower = result.toLowerCase();
      const hit: string[] = [];
      if (lower.includes("email")) hit.push("email");
      if (lower.includes("password") || lower.includes("credential")) hit.push("password");
      setBadFields(hit);
    }
  }

  /* Back from Google with `?oauth=finish`, before the server has said whether
     sign-in is live: a beat of cream rather than a form that is then swapped. */
  if (social.settling) return <div className={inSheet ? "min-h-40" : "min-h-dvh"} />;

  const brandHeader = !inSheet && (
    <div className="mb-5 flex items-center justify-center gap-2">
      <BrandMark className="h-7 w-7" />
      <WordMark tone="dark" />
    </div>
  );

  /* A new Apple / Google person: no account exists yet. */
  if (social.finish) {
    return (
      <div className={inSheet ? "px-4 pb-4 pt-2" : "min-h-dvh px-4 pt-6"}>
        {brandHeader}
        <FinishSignUp
          pending={social.finish}
          variant="phone"
          onClose={social.closeFinish}
          className={inSheet ? "" : "rounded-2xl bg-white p-5"}
        />
      </div>
    );
  }

  if (mode === "signup") {
    return <PhoneSignUpSteps inSheet={inSheet} onExit={() => setMode("welcome")} />;
  }

  if (mode === "login") {
    return (
      <form
        onSubmit={handleLogin}
        noValidate
        className={`flex flex-1 flex-col px-6 ${inSheet ? "min-h-full pt-2" : "min-h-dvh pt-4"}`}
      >
        <div className="-ml-3">
          <button
            type="button"
            onClick={() => {
              setMode("welcome");
              setError("");
              setBadFields([]);
            }}
            aria-label="Back"
            className={`flex h-11 w-11 items-center justify-center rounded-full text-pm-charcoal ${FOCUS}`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" />
            </svg>
          </button>
        </div>
        <h1 className="font-display mb-1 mt-5 text-[31px] font-semibold leading-[1.12] tracking-tight text-pm-charcoal">
          Welcome back
        </h1>
        <p className="mb-6 text-[15px] text-pm-grey-text">
          Sign in to see your saved spots and Plate Points.
        </p>

        {/* Both fields in one card, so the pair reads as one thing to fill in. */}
        <div className="mb-3 overflow-hidden rounded-[22px] bg-white has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-pm-orange">
          <div className={`flex min-h-[54px] items-center pl-[18px] pr-1 ${badFields.includes("email") ? "bg-red-50" : ""}`}>
            <label htmlFor="phone-auth-email" className={`w-[84px] shrink-0 text-[15px] ${badFields.includes("email") ? "text-red-700" : "text-[#17140f]"}`}>
              Email
            </label>
            <input
              id="phone-auth-email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clear("email");
              }}
              placeholder="name@email.com"
              autoComplete="email"
              aria-invalid={badFields.includes("email")}
              className={LOGIN_INPUT}
            />
          </div>
          <div aria-hidden="true" className="mx-[18px] h-px bg-[#eee8dc]" />
          <div className={`flex min-h-[54px] items-center pl-[18px] pr-1 ${badFields.includes("password") ? "bg-red-50" : ""}`}>
            <label htmlFor="phone-auth-password" className={`w-[84px] shrink-0 text-[15px] ${badFields.includes("password") ? "text-red-700" : "text-[#17140f]"}`}>
              Password
            </label>
            <input
              id="phone-auth-password"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clear("password");
              }}
              placeholder="Your password"
              autoComplete="current-password"
              aria-invalid={badFields.includes("password")}
              className={LOGIN_INPUT}
            />
          </div>
        </div>

        <p className="mb-4 pl-1">
          <Link
            href={sh("/m/forgot-password")}
            className="inline-flex min-h-11 items-center text-xs text-pm-grey-text underline underline-offset-2"
          >
            Forgot your password?
          </Link>
        </p>

        {oldBuild && (
          <p className="mb-4 text-xs leading-relaxed text-pm-grey-text">
            Signed up with Google or Apple? Update PlateMaps, or use Forgot password to set a
            password.
          </p>
        )}

        {error && (
          <p role="alert" className="mb-4 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className={`mt-auto pt-4 ${inSheet ? "pb-[max(1.5rem,env(safe-area-inset-bottom))]" : "pb-28"}`}>
          <button
            type="submit"
            disabled={submitting}
            className={`min-h-[54px] w-full rounded-full bg-pm-orange px-4 text-base font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] disabled:opacity-60 ${FOCUS}`}
          >
            {submitting ? "One moment…" : "Log in"}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError("");
              setBadFields([]);
            }}
            className={`mt-2 min-h-11 w-full rounded-full px-4 text-sm text-pm-grey-text ${FOCUS}`}
          >
            New here? <span className="font-semibold text-pm-charcoal">Create account</span>
          </button>
        </div>
      </form>
    );
  }

  /* Welcome */
  return (
    <div className={`flex flex-1 flex-col ${inSheet ? "min-h-full" : "min-h-dvh"}`}>
      <div className="relative flex min-h-[260px] flex-1 flex-col justify-end px-6 pb-3 pt-10">
        {/* Decoration only: three plates in the orange family. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <i className="absolute left-[11%] top-[14%] h-32 w-32 rounded-full bg-pm-orange/60" />
          <i className="absolute right-[10%] top-[8%] h-24 w-24 rounded-full bg-pm-orange-border" />
          <i className="absolute left-[50%] top-[40%] h-[76px] w-[76px] rounded-full bg-pm-orange-tint" />
        </div>
        {prompt && (
          <p role="status" className="font-display relative mb-3 text-base font-semibold text-pm-charcoal">
            {prompt}
          </p>
        )}
        <p className="font-display relative mb-3.5 text-[15px] font-semibold text-pm-orange-text">PlateMaps</p>
        <h1 className="font-display relative text-[40px] font-semibold leading-[1.1] tracking-tight text-pm-charcoal">
          Every great plate in San Diego.
        </h1>
        <p className="relative mt-2.5 text-[15px] leading-snug text-pm-grey-text">
          Post what you eat, follow friends, find your next favorite dish.
        </p>
      </div>

      <div className={`px-6 pt-4 ${inSheet ? "pb-[max(1.5rem,env(safe-area-inset-bottom))]" : "pb-28"}`}>
        <button
          type="button"
          onClick={() => setMode("signup")}
          className={`min-h-[54px] w-full rounded-full bg-pm-orange px-4 text-base font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] ${FOCUS}`}
        >
          Create account
        </button>
        <button
          type="button"
          onClick={() => setMode("login")}
          className={`mt-2.5 min-h-[54px] w-full rounded-full bg-pm-grey-tint px-4 text-base font-semibold text-pm-charcoal transition-transform active:scale-[0.97] ${FOCUS}`}
        >
          Log in
        </button>

        {/* Apple / Google, when the server has them on. The trailing "or" the
            component prints belongs above a form, not here. */}
        <div className="mt-3 [&_.mono-label]:hidden [&>div]:mb-0">
          <SocialButtons
            availability={social.availability}
            variant={variant}
            returnTo={sh("/m/account") === "/account" ? "/account" : "/m/account"}
            next={inSheet ? currentPath() : rawNext}
            onNeedsSignup={social.openFinish}
            initialError={social.notice}
          />
        </div>

        {onNotNow && (
          <button
            type="button"
            onClick={onNotNow}
            className={`mt-1 min-h-11 w-full rounded-full px-4 text-sm text-pm-grey-text ${FOCUS}`}
          >
            Not now
          </button>
        )}
      </div>
    </div>
  );
}

/** This screen's own address, for "come back here" - the sheet opens over any /m page. */
function currentPath(): string | null {
  if (typeof window === "undefined") return null;
  return `${window.location.pathname}${window.location.search}`;
}
