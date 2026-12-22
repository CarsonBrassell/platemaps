"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog } from "./Dialog";

type Bar = { key: string; label: string; v: number };
type Flavors = { bars: Bar[]; unknown: boolean; source: string; canEdit: boolean; canRecalc?: boolean };

/**
 * "Flavors?" on a post card: a pill on the photo that opens a dark scrim over it
 * with the dish's flavor bars, and for the author a "Doesn't look right?" path
 * that takes a description of the dish and recalculates. One component for both
 * feed cards; the look follows the approved mockup (probe/for-me/precision/mockups).
 *
 * Nothing is fetched until the pill is tapped — `GET /api/posts/[id]/flavors`
 * decides who may see it (same rule as the post itself) and who may edit.
 *
 * `mode="photo"` sits absolutely inside the card's hero (the parent must be
 * `relative`). `mode="block"` is for a post with no photo: a pill in the flow
 * that opens into a warm tone block.
 */
export function PostFlavors({
  postId,
  mode,
  lift = false,
  top = false,
  glass = false,
}: {
  postId: string;
  mode: "photo" | "block";
  /** Photo mode: pin the pill top-left instead (the plate sheet's bottom-left holds the options menu). */
  top?: boolean;
  /** Photo mode: sit above the name/price footer a meal collage prints along its foot. */
  lift?: boolean;
  /** Photo mode: glass, for the phone's plate sheet, where it sits with the glass X. */
  glass?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Flavors | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [sheet, setSheet] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  async function load() {
    setState("loading");
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/flavors`);
      if (!res.ok) throw new Error("bad");
      setData((await res.json()) as Flavors);
      setState("idle");
    } catch {
      setState("error");
    }
  }

  function openOverlay(e: React.MouseEvent) {
    e.stopPropagation();
    setOpen(true);
    if (!data) void load();
  }

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  async function recalc() {
    if (busy || text.trim().length < 3) return;
    setBusy(true);
    setSheetError(null);
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/flavors`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: text }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSheetError(body.error ?? "Couldn't recalculate. Try again.");
        setBusy(false);
        return;
      }
      setData(body as Flavors);
      setUpdated(true);
      setSheet(false);
      setBusy(false);
    } catch {
      setSheetError("Couldn't reach PlateMaps. Try again.");
      setBusy(false);
    }
  }

  const pill = (
    <button
      type="button"
      onClick={openOverlay}
      className={
        mode === "photo"
          ? `absolute ${top ? "top-3" : lift ? "bottom-16" : "bottom-3"} left-3 z-20 min-h-9 rounded-full ${glass ? "pm-glass" : "bg-[#F7F4EC]"} px-4 font-mono text-[11px] font-medium uppercase tracking-[.14em] text-zinc-900 after:absolute after:-inset-x-1.5 after:-inset-y-1 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange`
          : "relative min-h-9 rounded-full bg-pm-grey-tint px-4 font-mono text-[11px] font-medium uppercase tracking-[.14em] text-zinc-900 after:absolute after:-inset-x-1.5 after:-inset-y-1 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
      }
    >
      Flavors?
    </button>
  );

  const panel = (
    <div
      role="region"
      aria-label="Flavors"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
      className={
        mode === "photo"
          ? "absolute inset-0 z-30 flex items-end overflow-y-auto bg-[rgba(36,26,16,.58)] p-4 pt-10 backdrop-blur-[3px]"
          : "relative flex min-h-[220px] items-end overflow-hidden rounded-xl bg-[#eee5d2] p-4 pt-10"
      }
    >
      {mode === "block" && <div className="absolute inset-0 bg-[rgba(36,26,16,.66)]" />}
      <div className="relative w-full text-white">
        <p className="mono-label mb-3.5 text-white/70">Flavors &middot; out of 10</p>
        {state === "loading" && <p className="text-[13px] text-white/75">Loading&hellip;</p>}
        {state === "error" && (
          <p className="text-[13px] text-white/75">
            Couldn&rsquo;t load flavors.{" "}
            <button type="button" onClick={load} className="min-h-11 underline">
              Try again
            </button>
          </p>
        )}
        {data && state === "idle" && (
          <>
            {data.bars.length === 0 && (
              <p className="mb-3 text-[13px] text-white/75">Not enough known about this dish yet.</p>
            )}
            {data.bars.map((b) => (
              <div key={b.key} className="mb-[11px] grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 text-[13px]">
                <span>{b.label}</span>
                <b className="font-mono text-[12px] font-medium tabular-nums">{Math.round(b.v)}</b>
                <i className="col-span-2 block h-[3px] rounded-full bg-white/[.22]">
                  <u
                    className="block h-full rounded-full bg-[#F7F4EC] no-underline"
                    style={{ width: `${Math.max(0, Math.min(10, b.v)) * 10}%` }}
                  />
                </i>
              </div>
            ))}
            {updated ? (
              <p className="-mt-1.5 mb-3 text-[12px] text-[#f3c9a9]">Updated from your description</p>
            ) : (
              data.unknown && <p className="mb-3.5 mt-1 text-[12.5px] text-white/[.72]">Rest of the dish unknown</p>
            )}
          </>
        )}
        {/* Clear on the left closes the scrim; the author's rewrite link sits
            to its right as plain text, not a pill (Calvin, 2026-12-14). */}
        <div className="mt-1 flex items-center justify-between gap-3">
          <button
            ref={closeRef}
            type="button"
            onClick={() => setOpen(false)}
            className="min-h-11 rounded-full bg-white/[.16] px-[18px] text-[13.5px] font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Clear
          </button>
          {data && state === "idle" && data.canEdit && (
            <button
              type="button"
              onClick={() => {
                setSheetError(null);
                setSheet(true);
              }}
              className="min-h-11 text-right text-[13px] font-medium text-white/85 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {data.bars.length === 0 ? "Type what was in it" : "Not right? Type what was in it"}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {mode === "photo" ? (open ? panel : pill) : <div className="px-4 pt-3">{open ? panel : pill}</div>}
      {sheet && (
        <Dialog title="Describe the dish" variant="sheet" onClose={() => setSheet(false)}>
          <div className="px-5 py-4" onClick={(e) => e.stopPropagation()}>
            <p className="mb-3 text-[13px] text-zinc-500">What was in it? We&rsquo;ll recalculate its flavors.</p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              maxLength={400}
              aria-label="Describe the dish"
              autoFocus
              className="h-[92px] w-full resize-none rounded-xl bg-[#F7F4EC] p-3 text-base leading-[1.4] text-zinc-900 outline-2 outline-pm-orange"
            />
            {sheetError && (
              <p role="alert" className="mt-2 text-sm text-red-700">
                {sheetError}
              </p>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSheet(false)}
                className="min-h-11 rounded-full px-[18px] text-sm font-medium text-pm-grey-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={recalc}
                disabled={busy || text.trim().length < 3}
                className="min-h-11 rounded-full bg-pm-orange px-[22px] text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Recalculating…" : "Recalculate"}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
