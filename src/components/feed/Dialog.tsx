"use client";

import { BACK_CLASS, BACK_ON_PHOTO_CLASS, BackMark } from "@/components/BackMark";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloseIcon } from "@/components/icons";
import { useExitAnimation } from "@/lib/useExitAnimation";
import { useOnPhone } from "@/lib/useOnPhone";
import { TopBarGlass } from "@/components/mobile/PhoneTopBar";

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

type Variant =
  /** Centred card on every breakpoint. */
  | "modal"
  /** Centred on desktop, full-width bottom sheet under sm. */
  | "sheet"
  /** Right-hand side panel on desktop, bottom sheet under sm. */
  | "panel"
  /**
   * The whole viewport, at every breakpoint — a destination rather than an
   * overlay on one. Cream ground like a page, not a white card, so the cards
   * inside it read as cards (the same reason the dish sheet is cream).
   */
  | "screen";

const PANEL_CLASS: Record<Variant, string> = {
  modal:
    "w-full max-w-lg rounded-2xl bg-white animate-dialog-in max-h-[90dvh] flex flex-col",
  sheet:
    "w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-white animate-sheet-in sm:animate-dialog-in max-h-[92dvh] flex flex-col",
  panel:
    "w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white animate-sheet-in sm:animate-dialog-in max-h-[85dvh] sm:max-h-[80dvh] flex flex-col",
  screen: "h-dvh w-full bg-[#F7F4EC] animate-sheet-in flex flex-col",
};

/** Exit counterparts of PANEL_CLASS's entry animations (see globals.css). */
const PANEL_EXIT_CLASS: Record<Variant, string> = {
  modal: "animate-dialog-out",
  sheet: "animate-sheet-out",
  panel: "animate-sheet-out",
  screen: "animate-sheet-out",
};

const WRAP_CLASS: Record<Variant, string> = {
  modal: "items-center justify-center p-4",
  sheet: "items-end justify-center sm:items-center sm:p-4",
  panel: "items-end justify-center sm:items-center sm:justify-end sm:p-4",
  screen: "items-stretch justify-center",
};

/**
 * Which way a finger throws each variant away.
 *
 * A thing leaves the way it arrived: a screen is a pushed page, so it goes
 * back to the right the way every other pushed page on a phone does, and the
 * rest came up off the bottom edge, so they go back down. One universal
 * direction would put three of the four at odds with the edge they animated
 * in from.
 */
const SWIPE_AXIS: Record<Variant, "x" | "y"> = {
  modal: "y",
  sheet: "y",
  panel: "y",
  screen: "x",
};

/**
 * Travel before the direction of a gesture can be read at all, in px.
 *
 * Deliberately tiny. The browser decides whether a touch is a scroll on the
 * first `touchmove` it is allowed to keep, and every move after that one is
 * uncancelable — so waiting for a comfortable ten pixels of clean signal
 * means the answer always arrives too late to act on.
 */
const DECIDE_AT = 4;
/** Share of the panel it has to cross to count as thrown away. */
const DISMISS_FRACTION = 0.26;
/** px/ms that dismisses whatever the distance — a flick, not a shove. */
const DISMISS_VELOCITY = 0.5;
/** How often the velocity mark is re-taken, so a flick at the end still reads. */
const VELOCITY_WINDOW = 60;

/**
 * Whether a drag starting on `node` is the dialog's to take, or belongs to
 * something inside it that scrolls the same way.
 *
 * The nearest scroller on that axis decides: a thread scrolled halfway down
 * has to come back to the top before a downward pull means "close", and a
 * media strip keeps its own sideways swipes. Without this the first flick
 * past the end of a photo row closes the plate you were looking at.
 */
function ownsGesture(axis: "x" | "y", node: EventTarget | null, panel: HTMLElement | null) {
  for (let el = node as HTMLElement | null; el && el !== panel; el = el.parentElement) {
    // Overflow first, and not as an optimisation: `truncate` is
    // `overflow: hidden`, and a clipped element reports a scrollWidth past
    // its clientWidth exactly the way a scroller does. Measuring without
    // this check hands every sideways swipe to the dialog's own truncated
    // title, and nothing ever moves.
    const overflow = getComputedStyle(el)[axis === "x" ? "overflowX" : "overflowY"];
    if (overflow !== "auto" && overflow !== "scroll") continue;
    if (axis === "x" && el.scrollWidth > el.clientWidth + 1) return false;
    if (axis === "y" && el.scrollHeight > el.clientHeight + 1) return el.scrollTop <= 0;
  }
  return true;
}

/**
 * Shared shell for every overlay in the feed. Owns the behaviour that is easy
 * to get wrong per-component: Escape to close, focus moved in on open and
 * restored on close, Tab cycling kept inside, and background scroll locked.
 */
export function Dialog({
  title,
  onClose: onCloseProp,
  variant = "modal",
  footer,
  children,
  labelledBy,
  headerAside,
  headerBelow,
  background,
  look,
  headerFloat,
}: {
  title: string;
  onClose: () => void;
  variant?: Variant;
  footer?: ReactNode;
  children: ReactNode;
  labelledBy?: string;
  /** Sits between the title and the close control — a sort switch, a count. */
  headerAside?: ReactNode;
  /** A second header row under the title, inside the same sticky band. */
  headerBelow?: ReactNode;
  /**
   * Paints the whole panel — header, body and footer — one colour instead of
   * white, with the band dividers faded to match. A words plate in
   * PlateDetailSheet is its tone block, and a tone block inside a white sheet
   * read as a block outlined in white; the sheet has to *be* the block.
   */
  background?: string;
  /**
   * Phone app only; the web dialog ignores it (phone.css, "Glass sheets").
   * `glass`: the sheet floats as see-through glass, off every edge. A `screen`
   * stays cream instead: its header becomes the floating bar and its footer the
   * floating field, with the content passing under both.
   * `photo`: the content starts with a photo, so there is no header band. The
   * close button floats on it in glass (a `screen`'s Back sits on it in white and
   * scrolls away with it) and the footer floats over the content as a glass pill.
   * The title stays for screen readers; the content must show it itself.
   */
  look?: "glass" | "photo";
  /** Phone app only: a switch that floats under the header, content passing beneath it. */
  headerFloat?: ReactNode;
}) {
  const onPhone = useOnPhone();
  const glass = onPhone && look === "glass" && variant !== "screen";
  const bar = onPhone && look === "glass" && variant === "screen";
  const photo = onPhone && look === "photo";
  const float = onPhone ? headerFloat : undefined;
  const dock = photo || bar;
  const panelRef = useRef<HTMLDivElement>(null);
  const { closing, requestClose: onClose, exitEndProps } = useExitAnimation(onCloseProp);
  /** Set when a swipe threw the panel away: it keeps sliding from where the
      finger left it instead of restarting an exit keyframe from the top. */
  const [thrown, setThrown] = useState(false);
  const restoreRef = useRef<HTMLElement | null>(null);

  const axis = SWIPE_AXIS[variant];
  /**
   * `null` until something is dragged, so an untouched dialog leaves its
   * entry keyframes alone rather than being pinned at `translate(0)` by an
   * inline style that outranks them.
   */
  const [drag, setDrag] = useState<{ offset: number; live: boolean } | null>(null);

  useEffect(() => {
    restoreRef.current = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    const panel = panelRef.current;
    panel?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panel) return;

      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null
      );
      if (items.length === 0) return;

      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
      restoreRef.current?.focus?.();
    };
  }, [onClose]);

  /**
   * Swipe to dismiss.
   *
   * Native listeners rather than JSX props, and that is the whole of the fix:
   * React registers `touchmove` on its root as a *passive* listener, so a
   * handler written as a prop cannot call `preventDefault`. Without that call
   * the WebView stays free to start scrolling the moment a finger drifts
   * off-axis, and the first thing it does on claiming the gesture is fire a
   * cancel at us — so a thumb that arcs downward mid-swipe, which is what a
   * real thumb does, killed the swipe every time.
   *
   * Touch only. A mouse has the back arrow, the backdrop and Escape, and a
   * click-drag across a thread is a text selection.
   */
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    let g: {
      id: number;
      x: number;
      y: number;
      /** Timestamp and travel of the current velocity sample. */
      markAt: number;
      markTravel: number;
      settled: boolean;
      owned: boolean;
    } | null = null;

    /** Hands the panel back without dismissing it. */
    function release() {
      const dragging = g?.owned;
      g = null;
      if (dragging) setDrag({ offset: 0, live: false });
    }

    function onStart(e: TouchEvent) {
      // A second finger is a pinch or a two-handed scroll; neither is ours.
      if (e.touches.length !== 1) {
        release();
        return;
      }
      // A field keeps its own caret and selection handles.
      if ((e.target as HTMLElement).closest?.("input,textarea,select,[contenteditable='true']"))
        return;
      const t = e.touches[0];
      g = {
        id: t.identifier,
        x: t.clientX,
        y: t.clientY,
        markAt: e.timeStamp,
        markTravel: 0,
        settled: false,
        owned: false,
      };
    }

    function onMove(e: TouchEvent) {
      if (!g) return;
      const t = e.touches[0];
      if (e.touches.length !== 1 || !t || t.identifier !== g.id) {
        release();
        return;
      }

      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      const along = axis === "x" ? dx : dy;
      const across = axis === "x" ? dy : dx;

      if (!g.settled) {
        if (Math.abs(dx) < DECIDE_AT && Math.abs(dy) < DECIDE_AT) return;
        g.settled = true;
        g.owned =
          along > 0 &&
          Math.abs(along) >= Math.abs(across) &&
          ownsGesture(axis, e.target, panel) &&
          // Already scrolling: this move cannot be cancelled, so taking the
          // gesture now would slide the panel and the thread at once, which
          // is worse than not taking it.
          e.cancelable;
      }
      if (!g.owned) return;

      // Every move, not only the first. This is what stops the WebView
      // claiming the gesture partway through and cancelling it, and it is why
      // the drag survives a finger that wanders off-axis once it is under way.
      e.preventDefault();

      const offset = Math.max(0, along);
      if (e.timeStamp - g.markAt > VELOCITY_WINDOW) {
        g.markAt = e.timeStamp;
        g.markTravel = offset;
      }
      setDrag({ offset, live: true });
    }

    function onEnd(e: TouchEvent) {
      const t = e.changedTouches[0];
      if (!g || !g.owned || !t || t.identifier !== g.id) {
        release();
        return;
      }
      const offset = Math.max(0, axis === "x" ? t.clientX - g.x : t.clientY - g.y);
      const span = (axis === "x" ? panel?.offsetWidth : panel?.offsetHeight) || 1;
      const speed = (offset - g.markTravel) / Math.max(1, e.timeStamp - g.markAt);
      g = null;

      if (offset > span * DISMISS_FRACTION || speed > DISMISS_VELOCITY) {
        setThrown(true);
        setDrag({ offset: span, live: false });
        onClose();
        return;
      }
      setDrag({ offset: 0, live: false });
    }

    panel.addEventListener("touchstart", onStart, { passive: true });
    panel.addEventListener("touchmove", onMove, { passive: false });
    panel.addEventListener("touchend", onEnd);
    // A cancel is never a dismissal — it means something else took the finger,
    // and a panel that closes on it closes at random.
    panel.addEventListener("touchcancel", release);

    return () => {
      panel.removeEventListener("touchstart", onStart);
      panel.removeEventListener("touchmove", onMove);
      panel.removeEventListener("touchend", onEnd);
      panel.removeEventListener("touchcancel", release);
    };
  }, [axis, onClose]);

  const headingId = labelledBy ?? `dialog-${title.replace(/\W+/g, "-").toLowerCase()}`;

  return (
    <div
      className={`fixed inset-0 z-50 flex ${
        glass
          ? `pm-scrim ${closing ? "pm-scrim-out" : ""}`
          : `bg-pm-charcoal/45 backdrop-blur-[2px] ${closing ? "animate-fade-out" : "animate-fade-in"}`
      } ${WRAP_CLASS[variant]}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className={`${
          closing && !thrown
            ? PANEL_CLASS[variant].replace(/\S*animate-(sheet|dialog)-in/g, "").trim() +
              " " +
              PANEL_EXIT_CLASS[variant]
            : PANEL_CLASS[variant]
        } ${glass ? "pm-glass pm-glass-sheet" : ""} ${photo ? `relative overflow-hidden ${variant === "screen" ? "" : "pm-photo-sheet"}` : ""} ${bar ? "relative overflow-hidden" : ""}`}
        {...exitEndProps}
        style={{
          background,
          /* A screen claims sideways panning; the browser keeps the vertical
             so the thread still scrolls under the gesture. */
          touchAction: axis === "x" ? "pan-y" : undefined,
          ...(drag && {
            transform:
              axis === "x" ? `translateX(${drag.offset}px)` : `translateY(${drag.offset}px)`,
            transition: drag.live ? "none" : "transform 220ms cubic-bezier(0.2,0,0,1)",
          }),
        }}
      >
        {/* A screen is left with a back arrow, the way a pushed page is; an
            overlay is dismissed with an X on the right. Same button, opposite
            ends, because they mean different things — one goes back to where
            you were, the other closes something on top of it. */}
        {photo ? (
          <>
            <h2 id={headingId} className="sr-only">
              {title}
            </h2>
            {/* Above the flavors panel (z-30), which covers the photo it sits on. */}
            {variant !== "screen" && (
              <button
                type="button"
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="pm-glass absolute right-3 top-3 z-[35] flex h-11 w-11 items-center justify-center rounded-full text-[#2b261d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            )}
          </>
        ) : bar ? (
          <div className="pm-dialog-bar">
            <span aria-hidden="true" className="pm-top-bar-fade" />
            <TopBarGlass
              back={
                <button type="button" onClick={onClose} aria-label={`Back from ${title}`} className={BACK_CLASS}>
                  <BackMark />
                </button>
              }
              title={<h2 id={headingId} className="truncate">{title}</h2>}
              right={headerAside}
            />
          </div>
        ) : (
          <div
            className={`shrink-0 px-5 pb-3 ${float || glass ? "" : "border-b"} ${
              variant === "screen"
                ? /* The panel is `fixed inset-0`, and the native shell draws under
                     the status bar, so without this the back arrow, the title and
                     the comment count all sit behind the clock and the Dynamic
                     Island. `.pm-phone-content` pads the /m scroller for the same
                     reason, but an overlay is not inside that scroller and has to
                     ask for the inset itself. `max()` leaves the plain 12px on
                     anything without a notch — every browser, and the desktop
                     phone frame. */
                  "border-zinc-200/70 bg-[#F7F4EC]/95 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm"
                : background
                  ? "border-zinc-900/10 pt-3"
                  : "border-zinc-100 pt-3"
            }`}
          >
            <div className="mx-auto flex w-full max-w-2xl items-center gap-3">
              {variant === "screen" && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={`Back from ${title}`}
                  /* The word as well as the chevron. A bare chevron read as
                     decoration here and people left the comments by swiping. */
                  className={BACK_CLASS}
                >
                  <BackMark />
                </button>
              )}

              <h2
                id={headingId}
                className="min-w-0 flex-1 truncate font-display text-base font-semibold text-zinc-900"
              >
                {title}
              </h2>

              {headerAside}

              {variant !== "screen" && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={`Close ${title}`}
                  className={`-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
                    glass ? "text-[#2b261d]" : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                  }`}
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              )}
            </div>

            {headerBelow && <div className="mx-auto w-full max-w-2xl">{headerBelow}</div>}
          </div>
        )}

        {float && (
          <div className="relative z-10 h-0 shrink-0">
            <div className="pm-float-fade pointer-events-none absolute inset-x-0 top-0 flex justify-center px-3">
              <div className="pointer-events-auto max-w-full">{float}</div>
            </div>
          </div>
        )}

        <div
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${photo ? "relative" : ""} ${bar ? "pm-dialog-bar-room" : ""} ${float ? "pt-12" : ""}`}
        >
          {photo && variant === "screen" && (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Back from ${title}`}
              className={`${BACK_ON_PHOTO_CLASS} absolute left-4 top-[max(0.25rem,env(safe-area-inset-top))] z-20`}
            >
              <BackMark />
            </button>
          )}
          {children}
          {/* Room for the footer floating over the end of the content. */}
          {dock && footer && <div aria-hidden="true" className="h-28" />}
        </div>

        {dock && footer && (
          <div className="pm-glass pm-glass-dock absolute inset-x-3 bottom-[max(0.75rem,calc(env(safe-area-inset-bottom)-0.5rem))] z-[35] rounded-[29px] p-1.5">
            {footer}
          </div>
        )}

        {!dock && footer && (
          <div
            className={`shrink-0 border-t px-5 py-3 ${
              variant === "screen"
                ? "border-zinc-200/70 bg-[#F7F4EC] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
                : background
                  ? "border-zinc-900/10"
                  : glass
                    ? "border-zinc-900/10"
                    : "border-zinc-100 bg-white"
            }`}
          >
            <div className="mx-auto w-full max-w-2xl">{footer}</div>
          </div>
        )}
      </div>
    </div>
  );
}
