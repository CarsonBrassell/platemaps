"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { POINT_RULES, formatPoints } from "@/lib/points";
import { PhoneSectionLabel } from "@/components/mobile/PhoneSectionLabel";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { ChangeMark } from "@/components/mobile/leaderboard/ChangeMark";
import { RemoveButton } from "@/components/mobile/leaderboard/RemoveButton";
import { Podium } from "@/components/mobile/leaderboard/Podium";
import { RivalCallout } from "@/components/mobile/leaderboard/RivalCallout";
import { deriveMovement, readSnapshot, writeSnapshot } from "@/components/mobile/leaderboard/memory";
import { CountUp, layoutCenter, usePrefersReducedMotion } from "@/components/mobile/leaderboard/motion";
import { Avatar, Sparks } from "@/components/mobile/leaderboard/parts";
import { PeriodToggle, type Period } from "@/components/mobile/leaderboard/PeriodToggle";
import type { BoardCtx, Entry, Seat } from "@/components/mobile/leaderboard/types";
import "@/components/mobile/leaderboard/leaderboard.css";

export type { Seat } from "@/components/mobile/leaderboard/types";

/**
 * Plate Points, ranked against your friends and only your friends — never the
 * whole site. Ranking is computed here, client-side, off the same `friends`
 * list and `account` the rest of the screen already fetched; no new endpoint.
 *
 * **It is built to make you want to post.** Carson asked (2026-10) for the
 * table to be "more interactive", for out-pointing your friends to be a
 * bigger post incentive, and for the animation to be obvious — which
 * supersedes the earlier quiet printed-menu treatment. So, top to bottom:
 *
 * - **Movement banner** — since your last visit (a browser-local snapshot,
 *   `leaderboard/memory.ts`): "You passed Sam!" with sparks, or "Sam slipped
 *   past you — 1 plate takes it back".
 * - **Rival callout** — the nearest friend strictly ahead and the plates it
 *   takes to pass them, with the composer one tap away. Leading, it says by
 *   how much.
 * - **Podium** — the top three on stepped plinths, №1 crowned and glowing,
 *   springing in one after another.
 * - **The line** — everyone else. Every row and podium spot is one link to
 *   that person's profile, nothing else (Calvin, 2026-11-18: the old tap-to-
 *   open standing panel was retired — tapping a person should open them).
 *   Rows that moved since last visit slide in from their old seat; yours
 *   climbs past the people you overtook, then bursts. The line never folds:
 *   every friend carries on down from the podium in plate-point order.
 *
 * Every animation is transform/opacity (CSS keyframes, plus WAAPI for the
 * climb, measured off the offset chain so no layout is read mid-animation),
 * and `prefers-reduced-motion` collapses all of it to the end state.
 *
 * **No count of people appears anywhere**, and none may be added — not "5 at
 * the table", not a rank denominator like `№2 of 6`. Friend counts never
 * display in this product (see PhoneFriendsScreen's header comment and
 * `getFriends` in lib/db.ts); a leaderboard is the easiest place to leak one
 * back in, since its last rank *is* the count. The movement banner names
 * people rather than counting them for the same reason.
 */

/**
 * The one ranking, exported so the friends list above can badge each row with
 * the same `№` this card gives them. Ties put you first, then by name, so the
 * order is stable between visits (a tie that reshuffled would read as a move).
 */
export function rankSeats(friends: Entry[], you: Entry): Seat[] {
  const ranked = [...friends.filter((f) => f.id !== you.id), you].sort(
    (a, b) =>
      b.points - a.points ||
      (a.id === you.id ? -1 : b.id === you.id ? 1 : a.name.localeCompare(b.name)),
  );
  return ranked.map((entry, index) => ({
    entry,
    rank: index + 1,
    gap: index > 0 ? ranked[index - 1].points - entry.points : 0,
    isYou: entry.id === you.id,
  }));
}

/** When the climb starts: after the podium and the rows have landed. */
const CLIMB_DELAY = 900;
const CLIMB_MS = 1000;


/** Where a row starts its entrance: staggered in behind the podium on arrival. */
const rowDelay = (index: number) => 520 + index * 70;

/** Usernames are derived from the display name everywhere else in the app. */
function handleFor(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "");
}

function SeatRow({ seat, ctx, delay }: { seat: Seat; ctx: BoardCtx; delay: number }) {
  const { entry, rank, isYou } = seat;
  const gained = ctx.movement?.gained.get(entry.id) ?? 0;
  const climbed = (ctx.movement?.change.get(entry.id) ?? 0) > 0;

  return (
    <li
      ref={ctx.slotRef(rank)}
      value={rank}
      className="lb-row-in"
      style={{ "--lb-delay": `${delay}ms` } as CSSProperties}
    >
      <div
        ref={ctx.moverRef(entry.id)}
        className={`relative flex items-center rounded-xl ${isYou ? "lb-you bg-pm-orange-tint" : ""} ${
          isYou && climbed ? "lb-climber" : ""
        }`}
      >
        {isYou && ctx.landed && <Sparks count={18} spread={90} />}
        {/* The whole row is one link to the profile. */}
        <Link
          href={ctx.hrefFor(seat)}
          className="relative flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
        >
          <span className="w-6 shrink-0 text-center font-mono text-[13px] font-semibold tabular-nums text-zinc-500">
            <span className="sr-only">№</span>
            {rank}
          </span>

          <span className="flex min-h-11 min-w-0 items-center gap-3">
            <Avatar entry={entry} size={40} className={isYou ? "ring-2 ring-pm-orange" : ""} />

            <span className="min-w-0">
              <span className="font-display flex min-w-0 items-center gap-1.5 text-[15px] font-semibold leading-tight text-zinc-900">
                <span className="truncate">{isYou ? "You" : entry.name}</span>
                <VerifiedBadge userId={entry.id} />
                <ChangeMark id={entry.id} ctx={ctx} />
              </span>
              <span className="mt-0.5 block truncate font-mono text-[11px] leading-tight text-zinc-500">
                @{handleFor(entry.name)}
              </span>
            </span>
          </span>

          <span className="ml-auto flex shrink-0 flex-col items-end">
            <span className="whitespace-nowrap font-mono text-[15px] font-semibold leading-none text-zinc-900">
              <CountUp
                to={entry.points}
                from={gained ? entry.points - gained : 0}
                delay={delay + 120}
                reduced={ctx.reduced}
              />
              <span className="ml-0.5 text-[10px] font-medium text-pm-grey-text" aria-hidden="true">
                PP
              </span>
              <span className="sr-only">{entry.points.toLocaleString("en-US")} Plate Points</span>
            </span>
            {gained > 0 && (
              <span
                className="lb-gain mt-1 font-mono text-[10px] font-semibold tabular-nums text-pm-orange-text"
                style={{ "--lb-delay": `${delay + 900}ms` } as CSSProperties}
              >
                +{formatPoints(gained)}
                <span className="sr-only"> Plate Points since your last visit</span>
              </span>
            )}
          </span>
        </Link>
        <RemoveButton seat={seat} ctx={ctx} className="mr-2" />
      </div>
    </li>
  );
}

export function PhoneFriendsLeaderboard({
  friends,
  you,
  profileHref,
  accountHref,
  onAskRemove,
  onConfirmRemove,
  confirmingId,
  onCancelConfirm,
  busyId,
  period,
}: {
  friends: Entry[];
  you: Entry;
  /** Builds the link to a friend's public profile (the screen owns `?from=`). */
  profileHref: (id: string) => string;
  /** Where your own seat leads. */
  accountHref: string;
  /** Removal, owned by the screen: the first opens a seat's confirm bubble, the second removes. */
  onAskRemove: (id: string) => void;
  onConfirmRemove: (id: string) => void;
  confirmingId: string | null;
  onCancelConfirm: (id: string) => void;
  busyId: string | null;
  /**
   * The This week / All time switch, for the one account on lib/forMeGate.ts'
   * leaderboard-nudge list. Absent for everyone else: no switch, all-time
   * points, the board exactly as before. `scope` names which snapshot "since
   * your last visit" compares against, so a weekly board never diffs against
   * an all-time one (and a new week starts clean).
   */
  period?: { value: Period; onChange: (p: Period) => void; scope: string };
}) {
  const seats = useMemo(() => rankSeats(friends, you), [friends, you]);
  const youSeat = seats.find((s) => s.isYou) ?? seats[0];
  const reduced = usePrefersReducedMotion();

  /* Read once per scope, on first sight: "since your last visit" is fixed for
     this visit, so toggling away and back shows the same comparison. */
  const snapKey = period ? `${you.id}:${period.scope}` : you.id;
  const [memories] = useState(() => new Map<string, ReturnType<typeof readSnapshot>>());
  const memory = useMemo(() => {
    if (!memories.has(snapKey)) memories.set(snapKey, readSnapshot(snapKey));
    return memories.get(snapKey) ?? null;
  }, [memories, snapKey]);
  const movement = useMemo(() => deriveMovement(memory, seats, you.id), [memory, seats, you.id]);

  const [manage, setManage] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [landed, setLanded] = useState(false);

  const slots = useRef(new Map<number, HTMLElement>());
  const movers = useRef(new Map<string, HTMLElement>());
  const climbed = useRef(false);

  const slotRef = useCallback(
    (rank: number) => (el: HTMLElement | null) => {
      if (el) slots.current.set(rank, el);
      else slots.current.delete(rank);
    },
    [],
  );
  const moverRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) movers.current.set(id, el);
      else movers.current.delete(id);
    },
    [],
  );

  useEffect(() => {
    if (friends.length > 0) writeSnapshot(snapKey, seats);
  }, [friends.length, snapKey, seats]);

  /* The climb. Every seat that moved since last visit starts at its old
     slot and springs into its new one — so the people you passed visibly
     drop as you rise past them. Runs once per visit. */
  useLayoutEffect(() => {
    if (climbed.current || !movement || reduced) return;
    climbed.current = true;
    const n = seats.length;
    let yours: Animation | null = null;
    for (const seat of seats) {
      const d = movement.change.get(seat.entry.id);
      if (!d) continue;
      const src = slots.current.get(Math.min(n, Math.max(1, seat.rank + d)));
      const dst = slots.current.get(seat.rank);
      const mover = movers.current.get(seat.entry.id);
      const lift = seat.isYou && d > 0;
      if (!dst || !mover || src === dst || typeof mover.animate !== "function") continue;
      /* A folded table has no row at a hidden old seat. Others just skip the
         slide; yours lifts in place, so a climb still lands and bursts. */
      if (!src && !lift) continue;
      const b = layoutCenter(dst);
      const a = src ? layoutCenter(src) : b;
      const anim = mover.animate(
        [
          { transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${lift ? 1.08 : 1})` },
          { transform: `translate(${(a.x - b.x) * 0.15}px, ${(a.y - b.y) * 0.15}px) scale(${lift ? 1.1 : 1})`, offset: 0.7 },
          { transform: "translate(0, 0) scale(1)" },
        ],
        {
          duration: CLIMB_MS,
          delay: CLIMB_DELAY,
          easing: "cubic-bezier(0.45, 0, 0.2, 1)",
          fill: "backwards",
        },
      );
      if (lift) yours = anim;
    }
    if (yours) {
      (yours as Animation).finished.then(() => setLanded(true)).catch(() => {});
    }
  }, [movement, reduced, seats]);

  if (friends.length === 0) return null;

  const ctx: BoardCtx = {
    seats,
    youSeat,
    hrefFor: (seat) => (seat.isYou ? accountHref : profileHref(seat.entry.id)),
    slotRef,
    moverRef,
    movement,
    reduced,
    landed,
    manage: { on: manage, confirmingId, busyId, onAskRemove, onConfirmRemove, onCancelConfirm },
  };

  const top = seats.slice(0, 3);
  const rest = seats.slice(3);

  /* Folded to the podium plus two rows (and your own row, wherever it sits,
     so the climb animation keeps its target); the button opens the rest. */
  const FOLD = 2;
  const shown = expanded || manage ? rest : rest.filter((s, i) => i < FOLD || s.isYou);
  const hidden = rest.length - shown.length;

  return (
    <section aria-labelledby="phone-leaderboard-heading" className="lb-root mb-7 mt-5 px-4">
      <div className="mb-1 flex items-center justify-between [&>p]:mb-0">
        <PhoneSectionLabel id="phone-leaderboard-heading">Leaderboard</PhoneSectionLabel>
        <button
          type="button"
          onClick={() => {
            if (manage && confirmingId) onCancelConfirm(confirmingId);
            setManage(!manage);
          }}
          aria-pressed={manage}
          className="-mr-2 flex min-h-11 items-center rounded-full px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pm-grey-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
        >
          {manage ? "Done" : "Manage"}
        </button>
      </div>

      {period && <PeriodToggle value={period.value} onChange={period.onChange} />}

      <Podium top={top} ctx={ctx} />

      <RivalCallout seats={seats} youSeat={youSeat} />

      {rest.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-2xl bg-white pb-1">
          <ol id="lb-line" start={4} className="flex flex-col gap-1 p-2">
            {shown.map((seat, i) => (
              <SeatRow key={seat.entry.id} seat={seat} ctx={ctx} delay={rowDelay(Math.min(i, 8))} />
            ))}
          </ol>
        </div>
      )}

      {(hidden > 0 || (expanded && rest.length > FOLD)) && !manage && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          aria-controls="lb-line"
          className="mt-3 flex min-h-11 w-full items-center justify-center rounded-full bg-white text-sm font-semibold text-zinc-900 transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
        >
          {expanded ? "Show less" : `See all ${seats.length - 1} friends`}
        </button>
      )}

      <p className="mt-3 px-1 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-pm-grey-text">
        Plate +{POINT_RULES.createPost} · upvote +{POINT_RULES.receiveUpvote} · comment +
        {POINT_RULES.receiveComment}
      </p>
    </section>
  );
}
