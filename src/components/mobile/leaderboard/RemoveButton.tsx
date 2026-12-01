import type { BoardCtx, Seat } from "./types";

/**
 * Two-tap removal, shown on every seat but your own while Manage is on. The
 * first tap arms it ("Confirm"), the second removes; leaving it disarms. It
 * sits beside the profile link, never inside it, so a tap here cannot also
 * navigate.
 */
export function RemoveButton({ seat, ctx, className = "" }: { seat: Seat; ctx: BoardCtx; className?: string }) {
  const m = ctx.manage;
  if (!m.on || seat.isYou) return null;
  const id = seat.entry.id;
  const confirming = m.confirmingId === id;
  return (
    <button
      type="button"
      onClick={() => m.onRemove(id)}
      onBlur={() => m.onCancelConfirm(id)}
      disabled={m.busyId === id}
      aria-label={confirming ? `Confirm removing ${seat.entry.name}` : `Remove ${seat.entry.name}`}
      className={`flex min-h-11 shrink-0 items-center justify-center rounded-full px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] transition-transform active:scale-[0.97] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
        confirming ? "bg-pm-orange text-[#F7F4EC]" : "bg-pm-grey-tint text-zinc-700"
      } ${className}`}
    >
      {confirming ? "Confirm" : "Remove"}
    </button>
  );
}
