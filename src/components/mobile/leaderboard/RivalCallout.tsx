import type { ReactNode } from "react";
import Link from "next/link";
import { formatPoints } from "@/lib/points";
import { platesToPass, who } from "./parts";
import type { Seat } from "./types";

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
function ordinal(n: number) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/**
 * The chase strip, attached under the podium: who is directly above you, how
 * many points it takes to pass them, and roughly how many plates that is —
 * with the composer one tap away. When you lead, the same strip says by how
 * much.
 *
 * Numbers: `gap` is the nearest friend *strictly* ahead minus you, and the
 * plate estimate is `platesToPass(gap)` = max(1, ceil((gap + 1) / 5)) where 5 is
 * `POINT_RULES.createPost`. The +1 is because a tie is a catch, not a pass.
 * It is "about" because upvotes and comments add points too, and it is the
 * same arithmetic `computeFriendRivals` (lib/friendRivals.ts) uses for the
 * toast after posting.
 */
export function RivalCallout({ seats, youSeat }: { seats: Seat[]; youSeat: Seat }) {
  const you = youSeat.entry.points;
  const ahead = seats.filter((s) => !s.isYou && s.entry.points > you);
  const rival = ahead.length ? ahead[ahead.length - 1] : null;
  const chaser = seats.find((s) => !s.isYou && s.entry.points <= you && s.rank > youSeat.rank) ?? null;

  const gap = rival ? rival.entry.points - you : 0;
  const n = rival ? platesToPass(gap) : 0;

  let headline: ReactNode;
  let sub: string;
  let cta: string;
  if (rival) {
    headline = (
      <>
        <span className="lb-big-num inline-block font-mono text-[22px] font-semibold text-pm-orange">
          {formatPoints(gap)}
        </span>{" "}
        pts to pass {who(rival)}
      </>
    );
    sub = `About ${n} ${n === 1 ? "plate" : "plates"} takes ${ordinal(rival.rank)}`;
    cta = "Post";
  } else if (chaser && chaser.entry.points < you) {
    headline = (
      <>
        <span className="lb-big-num inline-block font-mono text-[22px] font-semibold text-pm-orange">
          {formatPoints(you - chaser.entry.points)}
        </span>{" "}
        pts ahead of {who(chaser)}
      </>
    );
    sub = "Post to stay ahead";
    cta = "Post";
  } else if (chaser) {
    headline = <>Level with {who(chaser)}</>;
    sub = "One plate breaks the tie";
    cta = "Post";
  } else {
    headline = <>You&rsquo;re in front</>;
    sub = "Post to stay ahead";
    cta = "Post";
  }

  return (
    <div className="lb-callout flex items-center gap-3 rounded-b-2xl rounded-t-md bg-pm-charcoal py-3 pl-4 pr-3 text-[#F7F4EC]">
      <div className="min-w-0 flex-1">
        <p className="font-display text-[17px] font-semibold leading-tight">{headline}</p>
        <p className="mt-1 font-mono text-[11px] leading-snug tabular-nums text-[#bdb3a4]">{sub}</p>
      </div>
      <Link
        href="/m/post"
        className="flex min-h-11 shrink-0 items-center justify-center rounded-full bg-pm-orange px-5 text-sm font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
      >
        {cta}
      </Link>
    </div>
  );
}
