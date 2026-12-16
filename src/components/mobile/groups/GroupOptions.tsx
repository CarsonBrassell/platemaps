"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "./groupsClient";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/**
 * The "..." button at the right of a group's header. It drops a small menu down
 * from the button (never a bottom sheet: Calvin, 2026-12-15) with "Leave group",
 * which asks for one more tap in the same menu before anything happens. Leaving goes to the Friends tab.
 */
export function GroupOptions({
  groupId,
  groupName,
  isLeader,
  nextLeaderName,
}: {
  groupId: string;
  groupName: string;
  isLeader: boolean;
  nextLeaderName: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setConfirm(false);
    setError(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  async function leave() {
    setBusy(true);
    setError(null);
    const r = await postJson(`/api/groups/${groupId}`, { action: "leave" });
    if (!r.ok) {
      setBusy(false);
      setError(r.error ?? "That didn't work. Try again.");
      return;
    }
    router.replace("/m/friends");
  }

  const consequence = isLeader ? (nextLeaderName ? ` ${nextLeaderName} becomes the leader.` : " This deletes the group.") : "";

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label="Group options"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex h-11 min-h-11 w-11 items-center justify-center rounded-full bg-pm-grey-tint text-pm-charcoal ${FOCUS}`}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="9" r="1.7" />
          <circle cx="9" cy="9" r="1.7" />
          <circle cx="15" cy="9" r="1.7" />
        </svg>
      </button>
      {open && (
        <>
          {/* Invisible catcher: a tap anywhere else closes the menu. No dimming, no sheet. */}
          <button type="button" aria-label="Close menu" onClick={close} className="fixed inset-0 z-40 cursor-default" tabIndex={-1} />
          <div
            ref={panel}
            role="menu"
            aria-label="Group options"
            tabIndex={-1}
            className="absolute right-0 top-12 z-50 w-64 rounded-2xl bg-zinc-900 p-1.5 text-white outline-none"
          >
            {!confirm ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => setConfirm(true)}
                className={`flex min-h-11 w-full items-center rounded-xl px-3 text-left text-[15px] font-semibold ${FOCUS}`}
              >
                Leave group
              </button>
            ) : (
              <div className="px-2 py-1.5">
                <p className="text-[14px] font-semibold leading-snug">Leave {groupName}?</p>
                <p className="mt-1 text-[13px] leading-snug text-zinc-300">
                  Your points in this round go away.{consequence}
                </p>
                {error && <p role="alert" className="mt-1.5 text-[13px] font-semibold text-[#ff9b8a]">{error}</p>}
                <div className="mt-2.5 flex gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={leave}
                    className={`min-h-11 flex-1 rounded-full bg-pm-red px-3 text-[14px] font-bold text-white disabled:opacity-60 ${FOCUS}`}
                  >
                    {busy ? "Leaving..." : "Leave"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={close}
                    className={`min-h-11 flex-1 rounded-full bg-white/15 px-3 text-[14px] font-bold text-white disabled:opacity-60 ${FOCUS}`}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
