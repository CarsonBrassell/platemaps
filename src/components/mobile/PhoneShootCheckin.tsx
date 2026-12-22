"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { MAX_SHOOT_REPLY } from "@/lib/shootSlots";

/* Mirror of ShootCheckin in lib/db.ts (db.ts is server-only; see CLAUDE.md). */
type Checkin = {
  due: boolean;
  shoots: { title: string; time: string; lengthMin: number; crew: string[] }[];
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const PRIMARY = `min-h-11 w-full rounded-full bg-pm-orange px-4 text-sm font-medium text-[#F7F4EC] transition-transform active:scale-[0.98] disabled:opacity-50 ${FOCUS}`;
const CONFIRMED = "I'm good for today";
const CANT_MAKE_IT = "I can't make it today";

function Bubble({ from, children }: { from: "them" | "me"; children: React.ReactNode }) {
  return (
    <div className={`flex ${from === "me" ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] whitespace-pre-wrap rounded-[20px] px-3.5 py-2.5 text-[15px] leading-snug ${
          from === "me" ? "rounded-br-md bg-pm-orange text-[#F7F4EC]" : "rounded-bl-md bg-white text-zinc-800"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

/** Null when offline or refused; the next foreground tries again. */
async function fetchCheckin(): Promise<Checkin | null> {
  try {
    const res = await fetch("/api/shoots/checkin", { cache: "no-store" });
    return res.ok ? ((await res.json()) as Checkin) : null;
  } catch {
    return null;
  }
}

/** Undo whatever iOS scrolled to keep the keyboard's field in view. */
function resetPageScroll() {
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

/** "@calvin and @carson", "@calvin, @carson and @teddy". */
function crewList(crew: string[]): string {
  const at = crew.map((c) => `@${c.toLowerCase()}`);
  if (at.length <= 1) return at.join("");
  return `${at.slice(0, -1).join(", ")} and ${at[at.length - 1]}`;
}

/**
 * The day-of shoot check-in, team only: it takes over the app until answered.
 *
 * Calvin's call (2026-12-18, narrowed 2026-12-19): the week is planned from
 * everyone's general schedules, so this never asks about the week. A team
 * member on a shoot booked for today who has not answered today sees a pop-up
 * over whatever screen they are on: one tap confirms, or they open a chat and
 * say what changed in their own words. There is no close button and no way
 * past it, but "I can't make it today" is always there, so nobody is locked
 * out of the app for being busy.
 *
 * It asks `/api/shoots/checkin` on mount and whenever the app comes back to
 * the foreground (tapping the daily push does that). For everyone who is not
 * on the team the answer is `{ due: false }` and this renders nothing. The
 * reply is stored as written; Claude reads it on Calvin's laptop and books.
 */
export function PhoneShootCheckin() {
  const { isSignedIn, loading } = useAuth();
  const [checkin, setCheckin] = useState<Checkin | null>(null);
  const [step, setStep] = useState<"pop" | "chat" | "sent">("pop");
  const [text, setText] = useState("");
  const [sent, setSent] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const open = checkin?.due === true || step === "sent";

  useEffect(() => {
    if (loading || !isSignedIn) return;
    let cancelled = false;
    const check = () =>
      fetchCheckin().then((next) => {
        if (cancelled || !next) return;
        setCheckin((prev) => {
          /* A new day while the app sat open: start the takeover from the top. */
          if (next.due && !prev?.due) setStep("pop");
          return next;
        });
      });
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isSignedIn, loading]);

  /* While it is up, the page behind cannot be reached at all: everything that
     is not the takeover is made `inert`, walking up from it to <body>, so
     touch, VoiceOver and a keyboard cannot get past it. Covering the screen is
     not the same as blocking it.

     It deliberately does not touch <body>'s overflow. In the installed app
     phone.css lays the root out at exactly 100vh with `overflow: visible`;
     an inline `overflow: hidden` overrode that, made <body> a scroll box iOS
     could scroll to reveal the keyboard's field, and the app stayed shifted
     after the check-in closed. Closing also puts the page back at the top,
     for the same keyboard reason. */
  useEffect(() => {
    if (!open) return;
    const madeInert: HTMLElement[] = [];
    for (let node: HTMLElement | null = rootRef.current; node && node !== document.body; node = node.parentElement) {
      for (const sibling of node.parentElement?.children ?? []) {
        if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert) {
          sibling.inert = true;
          madeInert.push(sibling);
        }
      }
    }
    return () => {
      for (const el of madeInert) el.inert = false;
      resetPageScroll();
    };
  }, [open]);

  /* iOS does not shrink a `fixed inset-0` box for the keyboard: it slides the
     whole layout viewport up to keep the field in view, which threw the header
     off the top and left a gap under the keyboard. Sizing the takeover to the
     visual viewport (what is actually visible above the keyboard) keeps the
     header pinned and the reply box sitting on the keyboard. */
  const [frame, setFrame] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!open || !vv) return;
    const sync = () => {
      setFrame({ top: vv.offsetTop, height: vv.height });
      /* The layout viewport may already have been scrolled; put it back. */
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, [open]);

  /* The reply box grows with what is typed, up to its max height. */
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [text, step]);

  useEffect(() => {
    if (!open) return;
    /* preventScroll: focusing must not make iOS scroll the page under us. */
    if (step === "pop") answerRef.current?.focus({ preventScroll: true });
    if (step === "chat") boxRef.current?.focus({ preventScroll: true });
  }, [open, step]);

  async function send(message: string) {
    const body = message.trim().slice(0, MAX_SHOOT_REPLY);
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/shoots/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (!res.ok) throw new Error(String(res.status));
      /* Put the keyboard away before the field unmounts; removing a focused
         field leaves iOS's keyboard scroll offset stuck on the page. */
      boxRef.current?.blur();
      resetPageScroll();
      setSent(body);
      setText("");
      setStep("sent");
      setCheckin((c) => (c ? { ...c, due: false } : c));
    } catch {
      setError("Didn't send. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  if (!open || !checkin) return null;

  const first = checkin.shoots[0];
  const many = checkin.shoots.length > 1;
  const titles = checkin.shoots.map((s) => s.title);

  return (
    <div
      ref={rootRef}
      className={`fixed inset-x-0 top-0 z-[200] h-dvh overscroll-none ${step === "pop" ? "" : "bg-[#F7F4EC]"}`}
      style={frame ? { top: frame.top, height: frame.height } : undefined}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shoot-checkin-title"
    >
      {step === "pop" ? (
        <div className="pm-checkin-fade flex h-full touch-none items-center bg-black/45 px-5 backdrop-blur-[2px]">
          <div className="pm-checkin-rise mx-auto w-full max-w-[400px] rounded-[28px] bg-white px-5 pb-5 pt-4">
            <p className="mono-label text-pm-orange-text">Shoot today</p>
            <h2 id="shoot-checkin-title" className="font-display mt-1 text-[24px] font-semibold leading-tight text-zinc-900">
              Still good for today?
            </h2>
            <ul className="mt-2 space-y-1 text-[15px] leading-snug text-zinc-600">
              {checkin.shoots.map((s) => (
                <li key={s.title + s.time}>
                  <span className="font-medium text-zinc-800">{s.title}</span> at{" "}
                  <span className="font-mono text-zinc-800">{s.time}</span>
                  {s.crew.length ? (
                    <>
                      , with <span className="font-mono">{crewList(s.crew)}</span>
                    </>
                  ) : null}
                  .
                </li>
              ))}
            </ul>
            {error && (
              <p role="alert" className="mt-3 text-[13px] text-red-700">
                {error}
              </p>
            )}
            <button
              ref={answerRef}
              type="button"
              disabled={sending}
              onClick={() => void send(CONFIRMED)}
              className={`${PRIMARY} mt-5`}
            >
              I&apos;m good
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => {
                setError(null);
                setStep("chat");
              }}
              className={`mt-1.5 min-h-11 w-full rounded-full text-[14px] font-medium text-zinc-600 ${FOCUS}`}
            >
              Something changed
            </button>
          </div>
        </div>
      ) : (
        <div className="pm-checkin-fade mx-auto flex h-full w-full max-w-[480px] flex-col">
          <div className="bg-white px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
            <p className="mono-label text-pm-orange-text">Shoot today</p>
            <p id="shoot-checkin-title" className="font-display text-[20px] font-semibold leading-tight text-zinc-900">
              {many ? `${checkin.shoots.length} shoots today` : first.title}
            </p>
            {!many && (
              <p className="mt-0.5 text-[12px] text-zinc-500">
                <span className="font-mono">{first.time}</span>
                {first.crew.length > 0 && (
                  <>
                    {" · "}
                    <span className="font-mono">{crewList(first.crew)}</span>
                  </>
                )}
              </p>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-3 py-3" aria-live="polite">
            <Bubble from="them">
              {step === "sent" && sent === CONFIRMED ? (
                many ? (
                  <>Still good for {titles.join(", ")} today?</>
                ) : (
                  <>
                    Still good for the {first.title} at <span className="font-mono">{first.time}</span>?
                  </>
                )
              ) : many ? (
                <>What changed for {titles.join(", ")}? Say what works for you today.</>
              ) : (
                <>
                  What changed for the {first.title} at <span className="font-mono">{first.time}</span>? Say what works
                  for you today.
                </>
              )}
            </Bubble>
            {step === "sent" && (
              <div className="pm-checkin-rise flex flex-col gap-2">
                <Bubble from="me">{sent}</Bubble>
                <Bubble from="them">
                  {sent === CONFIRMED
                    ? "Great, see you then."
                    : sent === CANT_MAKE_IT
                      ? "No problem. We'll move it and let you know."
                      : "Got it, thanks. You'll get a notification if the time moves."}
                </Bubble>
              </div>
            )}
          </div>

          {step === "chat" ? (
            <div className="bg-white px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
              {error && (
                <p role="alert" className="mb-1.5 px-1 text-[13px] text-red-700">
                  {error}
                </p>
              )}
              <div className="flex items-end gap-2">
                <label className="sr-only" htmlFor="shoot-checkin-reply">
                  What changed
                </label>
                <textarea
                  ref={boxRef}
                  id="shoot-checkin-reply"
                  rows={1}
                  value={text}
                  maxLength={MAX_SHOOT_REPLY}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Running late, can do 4 instead…"
                  className={`max-h-32 min-h-11 flex-1 resize-none rounded-[22px] bg-[#F7F4EC] px-4 py-2.5 text-[16px] leading-snug text-zinc-900 placeholder:text-zinc-500 ${FOCUS}`}
                />
                <button
                  type="button"
                  aria-label="Send"
                  disabled={sending || !text.trim()}
                  onClick={() => void send(text)}
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pm-orange text-[#F7F4EC] transition-transform active:scale-95 disabled:opacity-40 ${FOCUS}`}
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 19V5M5 12l7-7 7 7" />
                  </svg>
                </button>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={() => void send(CANT_MAKE_IT)}
                className={`mt-1.5 min-h-11 w-full text-[13px] font-medium text-zinc-500 ${FOCUS}`}
              >
                I can&apos;t make it today
              </button>
            </div>
          ) : (
            <div className="bg-white px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              {/* `due` is already false, so leaving "sent" closes the takeover. */}
              <button type="button" onClick={() => setStep("pop")} className={PRIMARY}>
                Back to PlateMaps
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
