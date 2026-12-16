"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { GroupListItem } from "@/lib/groupChallenges";
import { BubbleStack } from "./GroupBubbles";
import { getJson, postJson } from "./groupsClient";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const W = 272;

/**
 * "Send to a group": a small share-style button that drops a list of the viewer's groups down from itself
 * (a dropdown, never a bottom sheet: Calvin, 2026-12-15). Picking one posts a spot card to that group's chat,
 * with the dish on it when `dishId` / `dishName` is given, and the menu says "Sent to <Group>" before it closes.
 *
 * Gated like every group surface: the list comes from GET /api/groups, which answers `{ enabled: false }` to
 * anyone off the gate. No gate, no groups, or no restaurant id means it renders nothing. One shared request
 * serves every button on a screen.
 */

let cache: { at: number; p: Promise<GroupListItem[] | null> } | null = null;
function loadGroups(): Promise<GroupListItem[] | null> {
  if (!cache || Date.now() - cache.at > 60_000) {
    const p = getJson<{ groups?: GroupListItem[] }>("/api/groups").then((j) =>
      j && j.enabled !== false && Array.isArray(j.groups) ? j.groups.filter((g) => g.state !== "over") : null,
    );
    cache = { at: Date.now(), p };
  }
  return cache.p;
}

type Pos = { left: number; top?: number; bottom?: number };

export function SendToGroupButton({
  restaurantId,
  dishId,
  dishName,
  label = false,
  className = "",
}: {
  restaurantId?: string | null;
  dishId?: string | null;
  dishName?: string | null;
  /** Show the words "Send to group" beside the icon. */
  label?: boolean;
  className?: string;
}) {
  const [groups, setGroups] = useState<GroupListItem[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!restaurantId) return;
    let live = true;
    void loadGroups().then((g) => live && setGroups(g));
    return () => {
      live = false;
    };
  }, [restaurantId]);

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const close = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(false);
    setSent(null);
    setError(null);
    setBusyId(null);
  }, []);

  // Anchor under the button (above it when there is no room), kept inside the phone column.
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    let col: { left: number; right: number } = { left: 0, right: window.innerWidth };
    for (let el = btn.current.parentElement; el; el = el.parentElement) {
      const b = el.getBoundingClientRect();
      if (b.width >= 320) {
        col = { left: b.left, right: b.right };
        break;
      }
    }
    const left = Math.max(col.left + 8, Math.min(r.right - W, col.right - W - 8));
    const rows = Math.min(groups?.length ?? 1, 5);
    const need = 56 + rows * 56;
    const below = window.innerHeight - r.bottom > need + 12;
    setPos(below ? { left, top: r.bottom + 6 } : { left, bottom: window.innerHeight - r.top + 6 });
  }, [open, groups]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!restaurantId || !groups || groups.length === 0) return null;

  async function send(g: GroupListItem) {
    if (busyId || sent) return;
    setBusyId(g.id);
    setError(null);
    const r = await postJson(`/api/groups/${g.id}/messages`, {
      restaurantId,
      ...(dishId ? { dishId } : dishName ? { dishName } : {}),
    });
    setBusyId(null);
    if (!r.ok) {
      setError(r.error ?? "That didn't send. Try again.");
      return;
    }
    setSent(g.name);
    closeTimer.current = setTimeout(close, 1600);
  }

  const what = dishId || dishName ? "dish" : "restaurant";

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label="Send to a group"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-pm-grey-text transition-colors hover:text-zinc-900 ${label ? "px-3" : "w-11"} ${FOCUS} ${className}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 2 11 13" />
          <path d="M22 2 15 22l-4-9-9-4 20-7z" />
        </svg>
        {label && <span className="text-[13px] font-medium">Send to group</span>}
      </button>
      {open &&
        pos &&
        createPortal(
          <>
            {/* Invisible catcher: a tap anywhere else closes the menu. No dimming. */}
            <button type="button" aria-label="Close menu" onClick={close} tabIndex={-1} className="fixed inset-0 z-[60] cursor-default" />
            <div
              ref={panel}
              role="menu"
              aria-label="Send to a group"
              tabIndex={-1}
              style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: W }}
              className="fixed z-[61] rounded-2xl bg-zinc-900 p-1.5 text-white outline-none"
            >
              {sent ? (
                <p role="status" className="flex min-h-11 items-center px-3 text-[15px] font-semibold">
                  Sent to {sent} ✓
                </p>
              ) : (
                <>
                  <p className="px-3 pb-1 pt-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    Send this {what} to
                  </p>
                  {groups.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      role="menuitem"
                      disabled={!!busyId}
                      onClick={() => void send(g)}
                      className={`flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-left disabled:opacity-60 ${FOCUS}`}
                    >
                      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{busyId === g.id ? "Sending..." : g.name}</span>
                      <BubbleStack people={g.members} size={20} max={3} />
                    </button>
                  ))}
                  {error && (
                    <p role="alert" className="px-3 pb-1.5 pt-1 text-[13px] font-semibold text-[#ff9b8a]">
                      {error}
                    </p>
                  )}
                </>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
