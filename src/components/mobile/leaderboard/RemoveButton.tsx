import { useRef } from "react";
import { ConfirmBubble, firstName } from "@/components/ConfirmBubble";
import type { BoardCtx, Seat } from "./types";

/**
 * Removal, shown on every seat but your own while Manage is on. A tap opens a
 * small confirm bubble pointing at this button ("Remove Sam?"); only the
 * bubble's own Remove acts. It sits beside the profile link, never inside it,
 * so a tap here cannot also navigate.
 */
export function RemoveButton({ seat, ctx, className = "" }: { seat: Seat; ctx: BoardCtx; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const m = ctx.manage;
  if (!m.on || seat.isYou) return null;
  const id = seat.entry.id;
  const open = m.confirmingId === id;
  const busy = m.busyId === id;
  const name = firstName(seat.entry.name);
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => m.onAskRemove(id)}
        disabled={busy}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Remove ${seat.entry.name}`}
        className={`flex min-h-11 shrink-0 items-center justify-center rounded-full bg-pm-grey-tint px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-700 transition-transform active:scale-[0.97] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}
      >
        Remove
      </button>
      <ConfirmBubble
        open={open}
        anchorRef={ref}
        title={`Remove ${name}?`}
        body={`You'd need to send ${name} a new request to add them back.`}
        busy={busy}
        busyLabel="Removing"
        onConfirm={() => m.onConfirmRemove(id)}
        onCancel={() => m.onCancelConfirm(id)}
        bottomInset="var(--phone-nav-space, env(safe-area-inset-bottom, 0px))"
        containWithin=".pm-phone-shell"
        buttonClassName="font-mono text-[11px] font-semibold uppercase tracking-[0.1em]"
      />
    </>
  );
}
