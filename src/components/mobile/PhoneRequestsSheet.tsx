"use client";

import { useEffect, useId, useRef } from "react";
import Link from "next/link";
import { relativeTime } from "@/lib/format";
import { Avatar } from "@/components/mobile/leaderboard/parts";
import { useExitAnimation } from "@/lib/useExitAnimation";

/** Mirrors lib/db.ts's FriendRequestSummary — that module is server-only. */
export type FriendRequest = {
  id: string;
  userId: string;
  name: string;
  avatarUrl?: string;
  createdAt: string;
};

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])';
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/** Usernames are derived from the display name everywhere else in the app. */
function handleFor(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "");
}

/**
 * The Requests bottom sheet: who is waiting on you and who you are waiting on.
 *
 * Same shell as `PhoneSignUpSheet`'s sheet — a modal dialog that moves focus in,
 * traps Tab, closes on Escape or a tap on the backdrop, and puts focus back on
 * whatever opened it. The slide-in and fade classes are covered by the global
 * reduced-motion rule in globals.css.
 *
 * "Sent" rows say Pending and nothing else: there is no endpoint that lets the
 * sender withdraw a request, and this sheet does not invent one.
 *
 * No counts are printed here. The pill that opens this sheet shows how many
 * requests are waiting on *you*; that is the one number the product allows.
 */
export function PhoneRequestsSheet({
  incoming,
  outgoing,
  busyId,
  onRespond,
  onClose: onCloseProp,
  profileHref,
}: {
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  busyId: string | null;
  onRespond: (requestId: string, action: "accept" | "decline") => void;
  onClose: () => void;
  profileHref: (userId: string) => string;
}) {
  const { closing, requestClose: onClose, exitEndProps } = useExitAnimation(onCloseProp);
  const headingId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const restore = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.querySelector<HTMLElement>("button")?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (n) => n.offsetParent !== null,
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      restore?.focus?.();
    };
  }, []);

  const empty = incoming.length === 0 && outgoing.length === 0;

  return (
    <div
      className={`${closing ? "animate-fade-out" : "animate-fade-in"} fixed inset-0 z-[60] flex items-end justify-center overflow-hidden bg-pm-charcoal/45`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className={`${closing ? "animate-sheet-out" : "animate-sheet-in"} flex max-h-[92dvh] w-full max-w-[34rem] flex-col rounded-t-2xl bg-[#F7F4EC] pb-[max(1rem,env(safe-area-inset-bottom))]`}
        {...exitEndProps}
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-pm-grey-tint" aria-hidden="true" />
        <div className="flex items-center justify-between px-5 pt-2">
          <h2 id={headingId} className="font-display text-[22px] font-semibold leading-tight text-zinc-900">
            Requests
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`-mr-3 flex h-11 w-11 items-center justify-center rounded-full text-pm-grey-text ${FOCUS}`}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto px-4 pb-2 pt-1">
          {empty && (
            <p className="rounded-2xl bg-white px-4 py-8 text-center text-sm text-zinc-500">
              No requests right now.
            </p>
          )}

          {incoming.length > 0 && (
            <section aria-label="Waiting on you">
              <p className="mono-label mb-2 mt-2 pl-1 text-pm-grey-text">Waiting on you</p>
              <ul className="flex flex-col gap-2">
                {incoming.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 rounded-2xl bg-white py-2 pl-3 pr-2">
                    <Avatar entry={r} size={40} />
                    <Link
                      href={profileHref(r.userId)}
                      className={`flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-lg ${FOCUS}`}
                    >
                      <span className="font-display truncate text-[15px] font-semibold leading-tight text-zinc-900">
                        {r.name}
                      </span>
                      <span className="mt-0.5 truncate font-mono text-[11px] leading-tight text-zinc-500">
                        @{handleFor(r.name)} · {relativeTime(r.createdAt)}
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => onRespond(r.id, "accept")}
                      disabled={busyId === r.id}
                      className={`min-h-11 shrink-0 rounded-full bg-pm-orange px-4 text-sm font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] disabled:opacity-50 ${FOCUS}`}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => onRespond(r.id, "decline")}
                      disabled={busyId === r.id}
                      aria-label={`Decline ${r.name}`}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pm-grey-tint text-pm-grey-text transition-transform active:scale-[0.97] disabled:opacity-50 ${FOCUS}`}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M18 6L6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {outgoing.length > 0 && (
            <section aria-label="Sent">
              <p className="mono-label mb-2 mt-4 pl-1 text-pm-grey-text">Sent</p>
              <ul className="flex flex-col gap-2">
                {outgoing.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-2xl bg-white py-2 pl-3 pr-4">
                    <Avatar entry={r} size={40} />
                    <Link
                      href={profileHref(r.userId)}
                      className={`flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-lg ${FOCUS}`}
                    >
                      <span className="font-display truncate text-[15px] font-semibold leading-tight text-zinc-900">
                        {r.name}
                      </span>
                      <span className="mt-0.5 truncate font-mono text-[11px] leading-tight text-zinc-500">
                        @{handleFor(r.name)} · {relativeTime(r.createdAt)}
                      </span>
                    </Link>
                    <span className="mono-label shrink-0 text-zinc-500">Pending</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
