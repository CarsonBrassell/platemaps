"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useReferralAccess } from "@/lib/auth";
import { ChevronIcon } from "@/components/icons";
import { initials } from "@/lib/format";

/**
 * "Invite a friend": 15 Plate Points when an invited friend signs up
 * with your link. One component for both trees — the phone Friends screen and the web
 * Friends page — so the function can't drift; `tree` only picks where a
 * person's name links (/m/u/<id> vs /u/<id>) and how the invite itself is drawn:
 * one tappable row on the phone, a card with a button on the web.
 *
 * Shown only to the accounts on lib/forMeGate.ts' referral list
 * (useReferralAccess); GET /api/referrals checks the session itself. Renders
 * nothing until the data lands or if it fails, so a hiccup never leaves a
 * broken card on Friends.
 */

type Invite = { id: string; name: string; avatarUrl?: string; rewarded: boolean };
type Data = { link: string; invites: Invite[]; pointsEarned: number };

const SHARE_TEXT = "I'm rating dishes on PlateMaps — join me:";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

export function ReferralCard({ tree, className = "" }: { tree: "phone" | "web"; className?: string }) {
  const allowed = useReferralAccess();
  const [data, setData] = useState<Data | null>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    fetch("/api/referrals", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Data>) : null))
      .then((d) => {
        if (live && d) setData(d);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [allowed]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const invite = useCallback(async () => {
    if (!data) return;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ text: SHARE_TEXT, url: data.link });
        return;
      } catch (error) {
        // Dismissing the share sheet is not a failure and must not fall through to a copy.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(data.link);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: nothing more to try */
    }
  }, [data]);

  if (!allowed || !data) return null;

  const profile = (id: string) => (tree === "phone" ? `/m/u/${id}` : `/u/${id}`);

  return (
    <div className={`rounded-2xl bg-white ${tree === "phone" ? "px-4" : "p-4"} ${className}`}>
      {tree === "phone" ? (
        <button
          type="button"
          onClick={invite}
          className={`flex min-h-14 w-full items-center gap-3 rounded-xl text-left ${FOCUS}`}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-pm-orange-text"
            aria-hidden="true"
          >
            <circle cx="9.5" cy="8" r="4" />
            <path d="M2.5 21c0-4 3-6.5 7-6.5 1.6 0 3 .4 4.1 1.1M18.5 14v7M15 17.5h7" />
          </svg>
          <span className="min-w-0 flex-1 text-[15px] font-semibold text-zinc-900">Invite a friend</span>
          {copied ? (
            <span aria-hidden="true" className="text-[13px] font-semibold text-pm-orange-text">
              Link copied
            </span>
          ) : (
            <span className="font-mono text-[13px] font-semibold text-pm-orange-text">+15 pts</span>
          )}
          <ChevronIcon className="h-4 w-4 shrink-0 text-pm-grey-text" />
        </button>
      ) : (
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-pm-orange-tint font-mono text-sm font-semibold text-pm-orange-text"
        >
          +15
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-900">Invite a friend</p>
          <p className="text-xs text-zinc-500">15 points for each friend who signs up</p>
        </div>
        <button
          type="button"
          onClick={invite}
          className={`inline-flex min-h-11 shrink-0 items-center rounded-full bg-pm-orange px-4 text-sm font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] ${FOCUS}`}
        >
          {copied ? "Link copied" : "Invite"}
        </button>
      </div>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? "Link copied" : ""}
      </span>

      {data.invites.length > 0 && (
        <div className={`border-t border-zinc-100 pt-3 ${tree === "phone" ? "pb-3" : "mt-3"}`}>
          <ul>
            {data.invites.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-1.5">
                <Link href={profile(p.id)} className={`flex min-w-0 flex-1 items-center gap-3 ${FOCUS}`}>
                  {p.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.avatarUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-pm-orange-tint text-[10px] font-semibold text-pm-orange-text"
                    >
                      {initials(p.name)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm text-zinc-800">{p.name}</span>
                </Link>
                {p.rewarded ? (
                  <span className="font-mono text-xs font-semibold text-pm-orange-text">+15 earned</span>
                ) : (
                  <span className="text-xs text-zinc-500">Joined</span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-zinc-500">
            <span className="font-mono">{data.pointsEarned}</span> of your points came from invites
          </p>
        </div>
      )}
    </div>
  );
}
