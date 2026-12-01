"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

/**
 * A small confirmation bubble anchored to the button that opened it — used for
 * "Remove {name}?" on both Friends screens. Not a modal and not a sheet: it
 * points at the row it is about, so you can see what you are confirming.
 *
 * Placement. The bubble is portalled to `document.body` and positioned
 * `fixed` from the anchor's viewport rect, so neither the scrolling list nor a
 * transformed/overflow-clipped ancestor can cut it off. It prefers to sit
 * below the anchor and flips above when the space below — the viewport minus
 * `bottomInset` (the tab bar and home indicator) — can't hold it. Horizontally
 * it centres on the anchor and is then clamped 16px inside the screen edges;
 * the tail is moved separately so it still points at the anchor. Position is
 * recomputed on any scroll (capture phase, so inner scrollers count) and on
 * resize.
 *
 * `bottomInset` is a CSS length, measured through an in-tree probe element so
 * that custom properties like `--phone-nav-space` (defined on the phone shell,
 * not on `:root`) and `env()` resolve exactly as the page sees them.
 *
 * Dismissal: Cancel, Escape, a pointer-down anywhere outside the bubble and
 * its anchor (the anchor toggles itself), or the owner closing it — e.g. when
 * another row's Remove opens a bubble of its own. Focus moves to Cancel on
 * open (the safe default for a destructive question) and back to the anchor
 * on close, unless the user has already put it somewhere else.
 */
export function ConfirmBubble({
  open,
  anchorRef,
  title,
  body,
  confirmLabel = "Remove",
  cancelLabel = "Cancel",
  busyLabel,
  busy = false,
  onConfirm,
  onCancel,
  bottomInset = "env(safe-area-inset-bottom, 0px)",
  buttonClassName = "text-sm font-medium",
  containWithin,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Shown on the confirm button while `busy`. */
  busyLabel?: string;
  /** A request is in flight: both buttons are disabled and the bubble stays put. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** CSS length kept clear at the bottom of the viewport (tab bar, safe area). */
  bottomInset?: string;
  /** Per-surface type for the two buttons (phone uses mono caps). */
  buttonClassName?: string;
  /** Selector for an ancestor of the anchor whose left/right edges also bound
      the bubble — the phone shell, which is a 390px column on a desktop. */
  containWithin?: string;
}) {
  const titleId = useId();
  const bodyId = useId();
  const bubbleRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const tailRef = useRef<SVGSVGElement>(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const bubble = bubbleRef.current;
    if (!anchor || !bubble || !anchor.isConnected) return;
    const EDGE = 16;
    const GAP = 10; // anchor edge to bubble edge; the 8px tail sits inside this
    const r = anchor.getBoundingClientRect();
    const w = bubble.offsetWidth;
    const h = bubble.offsetHeight;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const box = containWithin ? anchor.closest(containWithin)?.getBoundingClientRect() : undefined;
    const minX = Math.max(0, box?.left ?? 0) + EDGE;
    const maxX = Math.min(vw, box?.right ?? vw) - EDGE;
    const vh = window.innerHeight;
    const inset = probeRef.current?.offsetHeight ?? 0;
    const bottomLimit = vh - inset - 8;
    const topLimit = 8;

    const roomBelow = bottomLimit - (r.bottom + GAP);
    const roomAbove = r.top - GAP - topLimit;
    const above = roomBelow < h && roomAbove > roomBelow;
    const top = above ? r.top - GAP - h : r.bottom + GAP;

    const centre = r.left + r.width / 2;
    const left = Math.min(Math.max(centre - w / 2, minX), Math.max(minX, maxX - w));
    const tailX = Math.min(Math.max(centre - left, 18), w - 18);

    /* Written straight to the DOM: this runs on every scroll frame, and
       none of it is React state anything else reads. */
    bubble.style.top = `${top}px`;
    bubble.style.left = `${left}px`;
    bubble.style.transformOrigin = `${tailX}px ${above ? "100%" : "0%"}`;
    bubble.style.visibility = "visible";
    const tail = tailRef.current;
    if (tail) {
      tail.style.left = `${tailX - 8}px`;
      tail.style.top = above ? "auto" : "-8px";
      tail.style.bottom = above ? "-8px" : "auto";
      tail.style.transform = above ? "rotate(180deg)" : "none";
    }
  }, [anchorRef, containWithin]);

  /* Measure before paint so the bubble never flashes at 0,0. */
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place, title, body, busy]);

  useEffect(() => {
    if (!open) return;
    const onMove = () => place();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, place]);

  /* Outside pointer-down and Escape close it; Tab cycles between the two
     buttons so keyboard focus can't wander off behind it. */
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (bubbleRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onCancel();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key === "Tab" && bubbleRef.current) {
        const buttons = Array.from(
          bubbleRef.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        );
        if (buttons.length === 0) {
          e.preventDefault();
          return;
        }
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : i === buttons.length - 1 ? 0 : i + 1;
        e.preventDefault();
        buttons[next].focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, onCancel, anchorRef]);

  /* Focus in on open, back to the anchor on close. */
  useEffect(() => {
    if (!open) return;
    const anchor = anchorRef.current;
    cancelRef.current?.focus({ preventScroll: true });
    const bubble = bubbleRef.current;
    return () => {
      const active = document.activeElement;
      const focusLost = !active || active === document.body || (bubble?.contains(active) ?? false);
      if (anchor && anchor.isConnected && focusLost) anchor.focus({ preventScroll: true });
    };
  }, [open, anchorRef]);

  if (!open) return null;

  const bubble = (
    <div
      ref={bubbleRef}
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={body ? bodyId : undefined}
      className="animate-dialog-in invisible fixed left-0 top-0 z-[70] w-[min(16.5rem,calc(100vw-32px))] rounded-2xl bg-white p-3 ring-1 ring-zinc-200"
    >
      {/* Tail: a white wedge whose two outer edges carry the ring colour and
          whose base covers the ring line, so it reads as one shape. */}
      <svg
        ref={tailRef}
        aria-hidden="true"
        width="16"
        height="9"
        viewBox="0 0 16 9"
        className="pointer-events-none absolute -top-2 left-0 text-zinc-200"
      >
        <polygon points="0,9 8,1 16,9" fill="#FFFFFF" />
        <path d="M0.5 8.5 L8 1 L15.5 8.5" fill="none" stroke="currentColor" strokeWidth="1" />
      </svg>
      <p id={titleId} className="px-1 text-sm font-semibold text-zinc-900">
        {title}
      </p>
      {body && (
        <p id={bodyId} className="mt-1 px-1 text-xs leading-relaxed text-zinc-500">
          {body}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={busy}
          className={`flex min-h-11 flex-1 items-center justify-center rounded-full bg-pm-grey-tint px-3 text-zinc-900 transition-transform active:scale-[0.97] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${buttonClassName}`}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          aria-busy={busy || undefined}
          className={`flex min-h-11 flex-1 items-center justify-center rounded-full bg-red-700 px-3 text-[#F7F4EC] transition-transform active:scale-[0.97] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${buttonClassName}`}
        >
          {busy && busyLabel ? busyLabel : confirmLabel}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* In-tree so `bottomInset` resolves against this subtree's custom properties. */}
      <span
        ref={probeRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed left-0 top-0 w-0"
        style={{ height: bottomInset }}
      />
      {createPortal(bubble, document.body)}
    </>
  );
}

/** "Sam Lee" → "Sam"; falls back to the whole name. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
