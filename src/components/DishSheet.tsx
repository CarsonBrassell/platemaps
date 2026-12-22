"use client";

import { DishPosts } from "@/components/DishPosts";
import { SendToGroupButton } from "@/components/mobile/groups/SendToGroupButton";
import { formatPrice } from "@/lib/format";
import { useExitAnimation } from "@/lib/useExitAnimation";
import { useOnPhone } from "@/lib/useOnPhone";

type SheetDish = {
  id: string;
  name: string;
  description?: string;
  price: string;
  pct: number | null;
  total: number;
};

export function DishSheet({
  dish,
  restaurantId,
  restaurantName,
  onClose: onCloseProp,
  onSeeAll,
}: {
  dish: SheetDish;
  /** Which restaurant's plate this is — the other half of the posts lookup. */
  restaurantId: string;
  /** For the mono byline under the dish name — "$3.25 · TACOS EL GORDO". */
  restaurantName: string;
  onClose: () => void;
  onSeeAll: () => void;
}) {
  const { closing, requestClose: onClose, exitEndProps } = useExitAnimation(onCloseProp);
  const onPhone = useOnPhone();

  const body = (
    <>
      <div className="relative flex justify-center pt-2.5">
        <div className={`h-1 w-10 rounded-full ${onPhone ? "bg-[#4f4839]/30" : "bg-zinc-300"}`} />
        <button
          onClick={onClose}
          aria-label="Close"
          className={`absolute flex items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
            onPhone
              ? "right-3 top-2.5 h-11 w-11 bg-white/70 text-[#2b261d]"
              : "right-4 top-2 h-8 w-8 bg-white text-zinc-500 hover:text-zinc-900"
          }`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      <div className={onPhone ? "px-3.5 pb-6 pt-4" : "px-4 pb-6 pt-3"}>
        <div className={`flex items-start justify-between gap-2 ${onPhone ? "pr-11" : ""}`}>
          <h2 className="font-display min-w-0 text-2xl font-semibold text-zinc-900">{dish.name}</h2>
          <SendToGroupButton restaurantId={restaurantId} dishId={dish.id} className="-mr-2 -mt-2" />
        </div>
        <p
          className={`mt-1 font-mono text-xs uppercase tracking-[0.14em] ${onPhone ? "text-[#4f4839]" : "text-zinc-500"}`}
        >
          {[formatPrice(dish.price), restaurantName].filter(Boolean).join(" · ")}
        </p>
        {dish.description && (
          <p className="mt-2 text-sm leading-snug text-zinc-700">{dish.description}</p>
        )}

        {/* The score card: oversized orange mono percentage, denominator in
            small mono beside it. */}
        <div className="mt-4 flex items-center gap-4 rounded-2xl bg-white px-5 py-4">
          {dish.pct !== null ? (
            <>
              <span className="font-mono text-5xl font-bold tabular-nums leading-none text-pm-orange">
                {dish.pct}%
              </span>
              <span className="font-mono text-xs leading-relaxed text-zinc-500">
                average score
                <br />
                from {dish.total.toLocaleString()} {dish.total === 1 ? "diner" : "diners"}
              </span>
            </>
          ) : (
            /* States the gap and stops there. It used to read "be the first",
               which was an invitation to press the verdict buttons directly
               below it — those are gone, and the card has nothing to press.
               The invitation now lives once, in the posts card underneath,
               where there is something to do about it. */
            <span className="font-mono text-xs text-zinc-500">No ratings yet</span>
          )}
        </div>

        {/* There is no "your verdict" here any more. The two buttons that
            stood between the score card and the posts cast the older yes/no
            tally — "would you order this again" — which is a different
            question from the 0-100 rating everything on this page is built
            from, and it was the only place in the product still asking it.
            The tally itself is untouched: `dishStats` still reads the stored
            yes/no counts as the fallback percent for a plate nobody has
            rated. Nothing writes to it from the UI now. */}

        {/* What people said about this dish, in the sheet itself. Those
            opinions already existed, but only at the very bottom of the page
            mixed in with every other comment about the restaurant — so the
            ones most relevant to the dish you just tapped were the ones you
            had to scroll furthest to find. The card renders unconditionally
            now: it fetches its own posts, so "nobody has posted about this
            plate yet" is an answer it has to be present to give. */}
        <DishPosts
          restaurantId={restaurantId}
          dishName={dish.name}
          onSeeAll={onSeeAll}
        />
      </div>
    </>
  );

  /* The phone's sheet floats as glass (phone.css, "Glass sheets"), so whatever
     dims the page behind it must not blur or fade it. */
  if (onPhone) {
    return (
      <div
        className={`pm-scrim ${closing ? "pm-scrim-out" : ""} fixed inset-0 z-50 flex items-end justify-center`}
        onClick={onClose}
      >
        <div
          className={`${closing ? "animate-sheet-out" : "animate-sheet-in"} pm-float-sheet relative mx-2 mb-2 flex max-h-[92dvh] w-full max-w-md flex-col`}
          {...exitEndProps}
          onClick={(e) => e.stopPropagation()}
        >
          <div aria-hidden="true" className="pm-glass pm-glass-sheet pm-glass-back" />
          <div className="relative min-h-0 overflow-y-auto overscroll-contain rounded-[34px] pb-[max(0px,calc(env(safe-area-inset-bottom)-0.75rem))]">
            {body}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${closing ? "animate-fade-out" : "animate-fade-in"} fixed inset-0 z-50 flex items-end justify-center bg-pm-charcoal/45 backdrop-blur-[2px]`}
      onClick={onClose}
    >
      {/* The sheet itself is a slice of the cream page, so the score card and
          the comments card inside it read as white cards on cream — the same
          grammar as everywhere else. */}
      <div
        className={`${closing ? "animate-sheet-out" : "animate-sheet-in"} max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[#F7F4EC] pb-[env(safe-area-inset-bottom)]`}
        {...exitEndProps}
        onClick={(e) => e.stopPropagation()}
      >
        {body}
      </div>
    </div>
  );
}
