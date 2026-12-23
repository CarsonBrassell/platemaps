"use client";

/**
 * A restaurant's page as a pop-up over whatever is on screen (Calvin, 2026-12-23: tapping one of Plately's pins should
 * show the restaurant without taking you there). It is `PhoneDetailScreen` itself, not a copy, so the two always agree.
 *
 * Closes on the X, a tap on what is behind it, Escape, or a pull down on the handle. The ground is plain cream, not
 * glass: a blur here would trap the dish sheet that opens on top of it (see `.pm-glass-back` in phone.css).
 */
import { useEffect, useRef, useState, type ComponentProps, type PointerEvent } from "react";
import Link from "next/link";
import { PhoneDetailScreen } from "@/components/mobile/PhoneDetailScreen";
import { useExitAnimation } from "@/lib/useExitAnimation";

type Detail = ComponentProps<typeof PhoneDetailScreen>;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function PlaceSheet({ id, name, onClose: onCloseProp }: { id: string; name: string; onClose: () => void }) {
  const { closing, requestClose, exitEndProps } = useExitAnimation(onCloseProp);
  const [data, setData] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const pull = useRef<number | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/restaurants/${encodeURIComponent(id)}/detail`, { signal: ac.signal })
      .then((r) => (r.ok ? (r.json() as Promise<Detail>) : Promise.reject(new Error("detail"))))
      .then(setData)
      .catch(() => { if (!ac.signal.aborted) setFailed(true); });
    return () => ac.abort();
  }, [id]);

  useEffect(() => {
    const el = panel.current; if (!el) return;
    const back = document.activeElement as HTMLElement | null;
    el.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // A dish sheet or the Send menu on top of this one answers its own keys.
      // The dish sheet carries no dialog role, so its scrim is what says it is there.
      if (el.querySelector('.pm-scrim, [role="dialog"]') || document.querySelector('[role="menu"]')) return;
      if (e.key === "Escape") { e.stopPropagation(); requestClose(); return; }
      if (e.key !== "Tab") return;
      const nodes = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); back?.focus?.({ preventScroll: true }); };
  }, [requestClose]);

  const move = (y: number) => { if (panel.current) panel.current.style.transform = y > 0 ? `translateY(${y}px)` : ""; };
  const drag = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => { if ((e.target as HTMLElement).closest("button")) return; pull.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => { if (pull.current !== null) move(e.clientY - pull.current); },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => { if (pull.current === null) return; const y = e.clientY - pull.current; pull.current = null; if (y > 90) requestClose(); else move(0); },
    onPointerCancel: () => { pull.current = null; move(0); },
  };

  return (
    <div className={`pm-scrim ${closing ? "pm-scrim-out" : ""} fixed inset-0 z-30 flex items-end justify-center overflow-hidden`} onClick={(e) => { if (e.target === e.currentTarget) requestClose(); }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label={name} {...exitEndProps}
        className={`${closing ? "animate-sheet-out" : "animate-sheet-in"} flex h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] bg-[#F7F4EC]`}>
        <div {...drag} className="relative flex h-12 shrink-0 cursor-grab touch-none items-center justify-center">
          <span aria-hidden="true" className="h-[5px] w-10 rounded-full bg-[#d8d0bf]" />
          <button type="button" onClick={requestClose} aria-label={`Close ${name}`} className="absolute right-2 top-0.5 flex h-11 w-11 items-center justify-center rounded-full text-zinc-900 focus-visible:outline-2 focus-visible:outline-pm-orange">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {data ? <PhoneDetailScreen {...data} inSheet /> : (
            <div className="px-4 pt-1">
              <h2 className="font-display text-[26px] font-semibold leading-tight text-zinc-900">{name}</h2>
              {failed
                ? <p role="alert" className="mt-3 text-sm text-pm-grey-text">This didn&apos;t load. <Link href={`/m/restaurant/${id}`} className="inline-flex min-h-11 items-center font-semibold text-pm-orange-text">Open the full page</Link></p>
                : <div role="status" aria-label="Loading" className="mt-4 flex animate-pulse flex-col gap-3 motion-reduce:animate-none"><div className="h-40 rounded-2xl bg-white" /><div className="h-24 rounded-2xl bg-white" /></div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
