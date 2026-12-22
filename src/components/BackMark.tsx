/**
 * The one look every Back control in the phone app wears: a chevron and a word
 * in ink, straight on the page. No fill, no circle, no pill (Calvin,
 * 2026-12-21). The word stays because a bare chevron read as decoration and
 * people did not know they could tap it.
 *
 * `BACK_CLASS` goes on the caller's own link or button, since each one leaves
 * its screen differently; `BackMark` is what goes inside it.
 */
export const BACK_CLASS =
  "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-sm pr-2 text-sm font-medium text-zinc-900 transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/** The same control sitting on a photo: white, with a shadow to hold on a light one. */
export const BACK_ON_PHOTO_CLASS =
  "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-sm pr-2 text-sm font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)] transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function BackMark({ label = "Back" }: { label?: string }) {
  return (
    <>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="-ml-1"
      >
        <path d="M15 18l-6-6 6-6" />
      </svg>
      {label}
    </>
  );
}
