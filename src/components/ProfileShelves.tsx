"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ProfileTabs, SavedGrid, useProfileSaved, type ProfileTab } from "@/components/ProfileSaved";
import { UPVOTE_MILESTONES } from "@/lib/points";
import { PLATES_KEPT, ShowAllToggle, useFoldedList } from "@/components/ShowAllToggle";
import { ChatIcon, VoteArrowUpIcon } from "@/components/icons";
import { useAdminAccess } from "@/lib/auth";
import { postedDate } from "@/lib/format";
import { markPostRead } from "@/lib/notifications";
import { packBy } from "@/lib/photoShape";
import { orderForCollage, type CollagePlate } from "@/components/feed/MealCollage";
import { ShimmerImage } from "@/components/ShimmerImage";
import {
  PlateDetailSheet,
  type CommentVotePatch,
  type DetailComment,
  type PostVotePatch,
} from "@/components/PlateDetailSheet";
import { PhoneProfilePostScreen } from "@/components/mobile/PhoneProfilePostScreen";

/**
 * The profile's plates, shelved by what they mean right now — plus the
 * roll-call: the choreography that plays when you open the page and
 * reactions have landed since you last looked.
 *
 * ## The list
 *
 * One section, **All posts**: every plate, newest first, with its count and,
 * for dish ratings, its percent. It folds to the latest four behind a
 * "See more" arrow so the flavor profile below is a short scroll away.
 *
 * A "New reactions" shelf used to sit above it (and a "Recent reactions"
 * and a milestone shelf before that). All gone as of 2026-11-17, by Calvin's
 * call: no reactions shelf on the profile. The roll-call below still drives
 * the points count-up; its badge fields no longer have a shelf to draw on.
 *
 * ## The roll-call (see the animation rules in globals.css)
 *
 * hold 350ms → badges land one at a time, each with a full-perimeter ring
 * pulse → the section header sums them → the Plate Points total rolls up to
 * its new value. The order is deliberate: acknowledgement before arithmetic,
 * and the sequence ends on what it all *means* (the total and its rank
 * track), per the peak–end rule. Grounded in three researched failures:
 * Duolingo gates its big moments to keep them powerful, so an ordinary
 * upvote here gets a small pop and nothing more; Apple Fitness's celebrations
 * collide and skip, so these beats run strictly one at a time; and a count-up
 * driven only by requestAnimationFrame hangs forever in a backgrounded tab,
 * so the counter carries a timeout floor.
 *
 * ## What is honest here, and how
 *
 * "Since you last looked" is two localStorage keys, the same pattern (and the
 * same per-account scoping, and the same Safari-private-mode fail-quiet) as
 * `lib/navAlerts.ts` — deliberately NOT the nav dot's own key, because both
 * this and the nav write on mount and the read/write race would depend on
 * component order. The points delta is `current − stored total`: an exact
 * number or absent, never reconstructed from event arithmetic. Fresh badges
 * come from `/api/account/activity`, which is author-scoped by construction
 * and takes no userId (see its route comment); a badge is a count, never a
 * name. Keys are written only when
 * the roll-call *finishes*, so an interrupted arrival replays next visit
 * instead of marking itself seen.
 */

/** The fields this surface reads off /api/posts — a subset of db.ts's Post. */
export type ShelfPost = {
  id: string;
  /** Whose plate it is — the detail sheet marks this person's comments OP. */
  userId?: string;
  text: string;
  restaurant?: string;
  /** Where the restaurant name in the detail sheet links (`restaurantId`, else `placeId`). */
  restaurantId?: string;
  placeId?: string;
  /** The menu line, when the dish name matched one: opens it on the restaurant page. */
  dishId?: string;
  dishName?: string;
  rating?: number;
  ratingKind?: "restaurant" | "dish";
  upvoteCount: number;
  /** The other half of the pair the detail sheet's vote arrows read/write. */
  downvoteCount: number;
  /** This viewer's own vote — always the author's, since only your own plates
   *  reach the detail sheet from this component. Never both true. */
  upvotedByMe: boolean;
  downvotedByMe: boolean;
  /**
   * When it was posted. Printed on the tiles, so the archive reads as a dated
   * record rather than an undated pile — the two questions a plate could not
   * answer without being opened were "did anybody say anything" and "when was
   * this", and both are cheap to print here.
   */
  createdAt: string;
  media?: { url: string; type: "image" | "video"; alt?: string }[];
  /** The other plates of a meal, when this row is its hero (see MealCollage). */
  courses?: CollagePlate[];
  /**
   * The full comments, not a count. They already ride along in the
   * /api/posts?mine=1 payload — the profile just used to type them as
   * `{ id }[]` because counting was all it did with them — so the detail
   * sheet costs no extra request to open.
   */
  comments?: DetailComment[];
  /**
   * How many hearts this plate has — the third of the three numbers the badge
   * sums. Author-only by construction: `/api/posts?mine=1` returns your own
   * plates alongside the ones you saved, and only your own carry this (see
   * `getProfilePosts` in lib/db.ts, where the SQL nulls it for anyone else's
   * row). Absent means "not yours to know", which is why the badge reads it as
   * `?? 0` rather than treating a missing count as a reason to hide.
   */
  heartCount?: number | null;
};

/** Mirrors the fields read off lib/db.ts's ActivityEvent — server-only module. */
type ActivityEvent = {
  id: string;
  kind: "comment" | "heart" | "upvote";
  createdAt: string;
  postId: string;
};

/**
 * Which reactions you have acknowledged, per plate: a map of post id to the
 * newest activity time you had already been shown when you cleared it.
 *
 * **Acknowledgement is a tap, not a glance.** This was one "shelves-seen"
 * timestamp, written the moment an arrival finished playing — so opening the
 * profile consumed the news whether or not you took any of it in, and coming
 * back from another tab found the shelf silent. The arrival now replays on
 * every visit until you actually clear a plate, and clearing one says nothing
 * about the others. Per-plate rather than one marker, because the plate is
 * the thing you act on.
 *
 * Storing the event time rather than `true` is what keeps this correct as
 * time passes: a plate you cleared this morning badges again this afternoon
 * when somebody new reacts, because only reactions older than your ack are
 * spent.
 */
const ackKey = (userId: string) => `platemaps:reactions-acked:${userId}`;
const pointsKey = (userId: string) => `platemaps:points-seen:${userId}`;

function readAck(userId: string): Record<string, number> {
  try {
    const raw = readStore(ackKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    /* Corrupt or unreadable: nothing is acknowledged. Replaying an arrival
       is the safe failure here; silently swallowing one is not. */
    return {};
  }
}

function writeAck(userId: string, map: Record<string, number>) {
  writeStore(ackKey(userId), JSON.stringify(map));
}

/* localStorage throws in Safari private mode and under blocked-cookie
   policies; a replayed arrival is a fine failure and a crashed profile is
   not, so both directions fail quiet — same stance as navAlerts. */
function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

/** The highest milestone this count has crossed, or null under the first. */
function highestMilestone(upvotes: number) {
  for (let i = UPVOTE_MILESTONES.length - 1; i >= 0; i--) {
    if (upvotes >= UPVOTE_MILESTONES[i].upvotes) return UPVOTE_MILESTONES[i];
  }
  return null;
}

/**
 * Ease-out count-up with a timeout floor. rAF pauses entirely in occluded
 * tabs; without the floor the promise never resolves there and every beat
 * behind it hangs — measured in the prototype, not hypothetical.
 */
function animateCount(
  from: number,
  to: number,
  ms: number,
  onFrame: (value: number) => void,
  onDone: () => void
) {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    onFrame(to);
    onDone();
  };
  const guard = setTimeout(finish, ms + 250);
  const t0 = performance.now();
  const tick = (now: number) => {
    if (done) return;
    const k = Math.min(1, (now - t0) / ms);
    const eased = 1 - Math.pow(1 - k, 3);
    onFrame(Math.round(from + (to - from) * eased));
    if (k < 1) requestAnimationFrame(tick);
    else {
      clearTimeout(guard);
      finish();
    }
  };
  requestAnimationFrame(tick);
  return () => {
    done = true;
    clearTimeout(guard);
  };
}

export type RollCallArrival = {
  /** What the Plate Points panel should print right now (animated). */
  displayPoints: number;
  /**
   * Which plates the stagger has reached, keyed by id — the fresh count is
   * still the value, but nothing prints it any more: presence is what a card
   * reads, because the numeral it shows is now its own lifetime total. Kept as
   * counts rather than booleans because `clearBadge` re-derives the chip sum
   * from what is left here, and a set of `true`s cannot be added up.
   */
  shownBadges: Record<string, number>;
  /** Membership: the full fresh counts, fixed at arrival. */
  badgeTotals: Record<string, number>;
  /** Posts whose ring is pulsing right now. */
  pulsing: Record<string, boolean>;
  /** Total fresh reactions once the chip beat has played; null before. */
  chip: number | null;
  /** Exact points earned since last visit, shown once known; null if none. */
  delta: number | null;
  /* The activity read used to also publish `recentIds` (every plate that had
     ever drawn a reaction, newest first) and `reactionCounts` (a lifetime
     total per plate) for the retired "Recent reactions" shelf. Both are gone
     with it: ordering by last reaction has no shelf to order, and the totals
     the badge now prints come off the posts themselves — upvoteCount,
     comments and heartCount are already in the /api/posts payload, so the
     number on a card no longer depends on the activity request resolving. */
  /** Newest activity time per plate (ms), so reacted plates can lead the list. */
  latestActivity: Record<string, number>;
  /** Tap a badged plate: acknowledge it, drop it from the chip sum. */
  clearBadge: (postId: string) => void;
};

/**
 * Runs the roll-call and owns its state. Call unconditionally (account may
 * be null while auth resolves); pass `postsReady` true once /api/posts has
 * answered so "no posts yet" and "still loading" stay distinguishable.
 */
export function useRollCallArrival(
  account: { id: string; points: number } | null,
  posts: ShelfPost[],
  postsReady: boolean
): RollCallArrival {
  const [displayPoints, setDisplayPoints] = useState<number | null>(null);
  const [shownBadges, setShownBadges] = useState<Record<string, number>>({});
  const [badgeTotals, setBadgeTotals] = useState<Record<string, number>>({});
  const [pulsing, setPulsing] = useState<Record<string, boolean>>({});
  const [chip, setChip] = useState<number | null>(null);
  const [delta, setDelta] = useState<number | null>(null);
  const [latestActivity, setLatestActivity] = useState<Record<string, number>>({});
  const ran = useRef(false);
  /**
   * The activity read, started as early as there is somebody to read it for.
   *
   * **This used to be the second of two round trips in a row.** The roll-call
   * effect is gated on `postsReady`, and the fetch lived inside it, so the
   * sequence was: load the page, wait for /api/posts, *then* start
   * /api/account/activity, then hold 350ms, then finally play. Two latencies
   * stacked end to end before the first badge could land — which is why the
   * arrival looked like it had stopped working: it was still running, several
   * seconds after the plates it decorates had finished drawing, by which
   * point nobody is still watching.
   *
   * Holding the promise rather than the result is what makes it safe to
   * start early: the roll-call still runs exactly once, still runs only after
   * the posts are in (it needs them to know which events are yours), and
   * simply finds this already resolved instead of beginning it. The request
   * now overlaps the posts request rather than following it.
   */
  const activityRef = useRef<Promise<{ activity?: ActivityEvent[] }> | null>(null);
  useEffect(() => {
    if (!account || activityRef.current) return;
    activityRef.current = fetch("/api/account/activity")
      .then((res) => res.json())
      .catch(() => ({}) as { activity?: ActivityEvent[] });
  }, [account]);

  /** Newest activity time per post, for acking a plate forward on tap. */
  const latestRef = useRef<Record<string, number>>({});
  const postsRef = useRef(posts);
  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  /* Start the panel at the stored (last seen) total so the count-up rises
     from where you left it instead of flashing the final number and
     snapping backwards. Render-phase adjustment (React's documented
     "adjust state when props change" pattern) rather than an effect: the
     account's first appearance and the first paint are the same commit,
     and an effect would land one painted frame too late. */
  const [initedFor, setInitedFor] = useState<string | null>(null);
  if (account && initedFor !== account.id) {
    setInitedFor(account.id);
    const stored = Number(readStore(pointsKey(account.id)));
    if (stored > 0 && stored < account.points) setDisplayPoints(stored);
  }

  useEffect(() => {
    if (!account || !postsReady || ran.current) return;
    ran.current = true;

    const userId = account.id;
    const livePoints = account.points;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let cancelCount: (() => void) | null = null;
    let cancelled = false;
    const later = (ms: number, fn: () => void) => {
      timers.push(setTimeout(() => !cancelled && fn(), ms));
    };

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* Already in flight since the account resolved — see activityRef. The
       fallback covers the case where this effect somehow runs first. */
    (activityRef.current ??
      fetch("/api/account/activity")
        .then((res) => res.json())
        .catch(() => ({}) as { activity?: ActivityEvent[] }))
      .then((data: { activity?: ActivityEvent[] }) => {
        if (cancelled) return;
        const acked = readAck(userId);
        const storedPoints = Number(readStore(pointsKey(userId))) || 0;
        const mine = new Set(postsRef.current.map((p) => p.id));

        /* Built before any of the branches below return: every path through
           the roll-call — reduced motion, nothing fresh, full theater — still
           owes `clearBadge` somewhere to ack a plate forward to. */
        const latest = new Map<string, number>();
        for (const event of data.activity ?? []) {
          if (!mine.has(event.postId)) continue;
          const at = new Date(event.createdAt).getTime();
          if (at > (latest.get(event.postId) ?? 0)) latest.set(event.postId, at);
        }

        /* Everything not yet acknowledged on that plate, however old it is.
           The first-visit suppression that used to live here is gone on
           purpose: an arrival is now something you dismiss rather than
           something that expires, so a profile opened for the first time
           performs its whole backlog once and then goes quiet as you clear
           it, instead of silently spending it. */
        const totals: Record<string, number> = {};
        for (const event of data.activity ?? []) {
          if (!mine.has(event.postId)) continue;
          if (new Date(event.createdAt).getTime() <= (acked[event.postId] ?? 0))
            continue;
          totals[event.postId] = (totals[event.postId] ?? 0) + 1;
        }
        /* clearBadge needs this to know how far to ack a plate forward. */
        latestRef.current = Object.fromEntries(latest);
        setLatestActivity(latestRef.current);
        const freshIds = postsRef.current
          .map((p) => p.id)
          .filter((id) => totals[id]);
        const chipTotal = freshIds.reduce((sum, id) => sum + totals[id], 0);
        const earned =
          storedPoints > 0 && storedPoints < livePoints
            ? livePoints - storedPoints
            : null;

        setBadgeTotals(totals);

        /* Only the points total settles here. Badges are NOT consumed by
           having played — that is the whole change: they wait for a tap. */
        const finish = () => {
          writeStore(pointsKey(userId), String(livePoints));
          setDisplayPoints(null); // fall through to the live total
        };

        if (reduced || (freshIds.length === 0 && earned === null)) {
          /* Nothing to perform, or motion is off: final states, instantly. */
          setShownBadges(totals);
          setChip(chipTotal > 0 ? chipTotal : null);
          setDelta(earned);
          finish();
          return;
        }

        /* The roll-call. One queue, no overlaps. */
        let at = 350; // the anticipation hold — the pause is the point
        for (const id of freshIds) {
          later(at, () => {
            setShownBadges((prev) => ({ ...prev, [id]: totals[id] }));
            setPulsing((prev) => ({ ...prev, [id]: true }));
          });
          later(at + 800, () =>
            setPulsing((prev) => ({ ...prev, [id]: false }))
          );
          at += 110;
        }
        at += 240;
        later(at, () => setChip(chipTotal > 0 ? chipTotal : null));
        at += 260;
        later(at, () => {
          setDelta(earned);
          if (earned === null) {
            finish();
            return;
          }
          cancelCount = animateCount(
            livePoints - earned,
            livePoints,
            640,
            (value) => !cancelled && setDisplayPoints(value),
            () => !cancelled && finish()
          );
        });
      })
      .catch(() => {
        /* No activity read, no theater: show the live total and move on.
           The keys stay unwritten, so a transient failure replays later. */
        if (!cancelled) setDisplayPoints(null);
      });

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      cancelCount?.();
    };
  }, [account, postsReady]);

  /**
   * Tap a badged plate: acknowledge it, and let it leave the shelf.
   *
   * Two things happen that did not before. The ack is persisted, so this
   * plate stays quiet on your next visit while its neighbours still perform.
   * And it drops out of `badgeTotals`, which is what the shelf memo files
   * on — so the card moves down out of "New reactions" the moment you clear
   * it rather than sitting there greyed out. Membership used to be frozen
   * against the arrival precisely so a card could not move while you were
   * looking at it; that is the point of the gesture now rather than a
   * hazard, because you are the one who moved it.
   */
  const clearBadge = (postId: string) => {
    if (account) {
      const map = readAck(account.id);
      map[postId] = latestRef.current[postId] ?? Date.now();
      writeAck(account.id, map);
    }
    setPulsing((prev) => (prev[postId] ? { ...prev, [postId]: false } : prev));
    setShownBadges((prev) => {
      if (!prev[postId]) return prev;
      const next = { ...prev };
      delete next[postId];
      const remaining = Object.values(next).reduce((sum, n) => sum + n, 0);
      setChip(remaining > 0 ? remaining : null);
      return next;
    });
    setBadgeTotals((prev) => {
      if (!prev[postId]) return prev;
      const next = { ...prev };
      delete next[postId];
      return next;
    });
  };

  return {
    displayPoints: displayPoints ?? account?.points ?? 0,
    shownBadges,
    badgeTotals,
    pulsing,
    chip,
    delta,
    latestActivity,
    clearBadge,
  };
}

/* ---------------------------------------------------------------------- */

/** A plate's display name: the dish if named, else the spot, else its words. */
function nameOf(post: ShelfPost) {
  return post.dishName ?? post.restaurant ?? post.text;
}

/**
 * The photo area of a card. These are always the viewer's own plates, so the
 * photo shows unconditionally — the `photosPublic` gate protects other
 * people's posts, and none appear here. Tone block for the photoless, per
 * DESIGN.md; tones cycle by position so neighbours don't repeat.
 */
function CardPhoto({
  post,
  tone,
  className,
}: {
  post: ShelfPost;
  tone: number;
  className: string;
}) {
  const photo = post.media?.find((m) => m.type === "image");
  if (photo) {
    return (
      <span className={`relative overflow-hidden ${className}`}>
        <ShimmerImage src={photo.url} sizes="(max-width: 640px) 34vw, 220px" className="object-cover" />
      </span>
    );
  }
  return (
    <div className={className} style={{ background: `var(--pm-tone-${tone})` }} />
  );
}

/**
 * A meal on a square tile: the plates split the square, best-rated first, so
 * the shelf shows it was more than one plate before it is opened. No labels —
 * at this size they would be unreadable; the sheet carries them.
 */
const MEAL_THUMB_AREAS: Record<number, string[]> = {
  2: ["1 / 1 / 3 / 2", "1 / 2 / 3 / 3"],
  3: ["1 / 1 / 3 / 2", "1 / 2 / 2 / 3", "2 / 2 / 3 / 3"],
  4: ["1 / 1 / 2 / 2", "1 / 2 / 2 / 3", "2 / 1 / 3 / 2", "2 / 2 / 3 / 3"],
};
function MealThumb({ post, tone }: { post: ShelfPost; tone: number }) {
  const plates = orderForCollage([
    {
      id: post.id,
      rating: post.ratingKind === "dish" ? post.rating : undefined,
      media: post.media ?? [],
    },
    ...(post.courses ?? []),
  ]);
  const shown = plates.slice(0, 4);
  const areas = MEAL_THUMB_AREAS[shown.length] ?? MEAL_THUMB_AREAS[4];
  const more = plates.length - shown.length;
  return (
    <span className="grid aspect-square w-full grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-lg">
      {shown.map((p, i) => {
        const photo = p.media.find((m) => m.type === "image");
        return (
          <span key={p.id} className="relative block min-h-0 min-w-0" style={{ gridArea: areas[i] }}>
            {photo ? (
              <ShimmerImage src={photo.url} sizes="(max-width: 640px) 34vw, 220px" className="object-cover" />
            ) : (
              <span className="absolute inset-0" style={{ background: `var(--pm-tone-${tone})` }} />
            )}
            {more > 0 && i === shown.length - 1 && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 font-mono text-[13px] font-semibold text-white">
                +{more}
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/**
 * A plate that is only words: no image to show, but something was said. A
 * video-only plate is not one — it has nothing to quote, so it keeps the
 * tone block a missing photo gets.
 */
function isWords(post: ShelfPost) {
  return !post.media?.some((m) => m.type === "image") && post.text.trim().length > 0;
}

/**
 * A guess at each archive tile's height, in px at a ~170px column, only ever
 * used to decide which column it goes in (see `packBy`). A photo tile is a
 * square plus its two lines; a words tile is its clamped lines plus caption.
 * ~26 characters per line at 12px in a 150px column is close enough that the
 * columns come out roughly level, which is all the packing needs.
 */
function tileEstimate(post: ShelfPost) {
  const lines = 34;
  if (!isWords(post)) return 170 + lines;
  const said = Math.min(3, Math.ceil(post.text.trim().length / 26));
  return 16 + said * 16 + 8 + 14 + 8 + lines;
}

/**
 * The words plate's tile: what was said, clamped to three lines, on the same
 * tone block a missing photo gets — because for this plate the words *are*
 * the photo. The one display-face mark is the opening quotation glyph:
 * Fraunces draws the punctuation, the person's prose stays in sans
 * (DESIGN.md's three-voice rule), and the restaurant is the caption in the
 * proper-name face. Shorter than any photo beside it on purpose: in the
 * collage a words plate is less than a picture and should read that way.
 */
function WordsClipping({ post }: { post: ShelfPost }) {
  /* No wrapper of its own: the tile button is the tone block (it carries the
     background and padding), so the score line the button prints after this
     sits inside the same block. The quote mark is absolute against it. */
  return (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1.5 top-0 select-none font-display text-[30px] font-bold leading-none text-zinc-900/20"
      >
        “
      </span>
      <p className="line-clamp-3 text-[12px] leading-[1.35] text-zinc-800">{post.text}</p>
      {post.restaurant && (
        <p className="mt-1.5 truncate font-display text-[11px] font-semibold leading-tight text-zinc-900">
          {post.restaurant}
        </p>
      )}
    </>
  );
}

/** `▲ 12 · 96%` — the percent only for dish rows; a starred restaurant row's
    4/5 must never print where a percent goes (rating invariant, CLAUDE.md). */
/**
 * The percent, and only for dish rows — a starred restaurant row's 4/5 must
 * never print where a percent goes (rating invariant, CLAUDE.md). Returns
 * null when there is nothing to say, so the caller drops the line rather than
 * printing an empty one.
 *
 * **The upvote count used to lead this line and no longer does.** Once the
 * disc became a lifetime total, a card carried two true numbers that meant
 * different things — a 46 on the photo and a "▲ 27" under it — and nothing
 * on the card said which was which. The disc is the louder mark and the one
 * this shelf is about, so the quieter duplicate went. The archive tiles keep
 * their count: they have no disc, so there it is the only thing a plate says
 * about itself rather than a second opinion.
 */
function cardPercent(post: ShelfPost) {
  return post.ratingKind === "dish" && post.rating != null
    ? `${Math.round(post.rating)}%`
    : null;
}

/** The archive tile's line, which still leads with the count. */
function cardMeta(post: ShelfPost) {
  const pct = cardPercent(post);
  return `▲ ${post.upvoteCount}${pct ? ` · ${pct}` : ""}`;
}

/**
 * The second line on a card: how much conversation the plate drew, and the day
 * it was written.
 *
 * Both are things the grid could not say before — a tile reported its score
 * and then made you open it to find out whether anyone had replied, or when
 * you had posted it, which is exactly the pair of questions a profile is
 * scrolled to answer. They ride one line because they are the same kind of
 * fact about the plate: what happened to it, and when.
 *
 * It is a rank below the line above it, and the split is the palette's rather
 * than a preference. Orange is scoped to percentages, vote counts, selected
 * states and the primary action (AGENTS.md) — the score line is the first two
 * and this one is neither, so it takes `zinc-500`. `zinc-500` and not
 * `--pm-grey-text` because these tiles are white cards; the grey token is for
 * labels standing on the cream ground outside them.
 *
 * The count drops out entirely at zero rather than printing `0`. A bare zero
 * beside a speech bubble reads as a conversation that went nowhere, which is a
 * louder claim than the truth — nobody has said anything yet — and the date
 * still carries the line on its own.
 */
/**
 * What `CardActivity` says, in words, for the tile's `aria-label`.
 *
 * Both tiles label their whole button, and an `aria-label` replaces everything
 * inside the element it sits on — so the `sr-only` "comments" in the line
 * below never reaches a screen reader on its own. This is where that line gets
 * spoken, and the two have to say the same thing.
 */
function spokenMeta(post: ShelfPost) {
  const comments = post.comments?.length ?? 0;
  const said = comments > 0 ? `${comments} ${comments === 1 ? "comment" : "comments"}, ` : "";
  return `${said}posted ${postedDate(post.createdAt)}`;
}

function CardActivity({ post }: { post: ShelfPost }) {
  const comments = post.comments?.length ?? 0;
  return (
    /* Wraps rather than truncates. Everything on this line is short enough to
       sit on one at 76px — until a plate is old enough for `postedDate` to
       append its year, and carries comments, at which point the two together
       overrun the tile. Losing the second half of a date to an ellipsis is
       worse than the row standing 11px taller for the handful of plates that
       old, and it is the date that would be cut: the count is first. */
    <span className="mt-0.5 flex flex-wrap items-center gap-x-[3px] font-mono text-[9px] tabular-nums text-zinc-500">
      {comments > 0 && (
        <>
          <ChatIcon className="h-2.5 w-2.5 shrink-0" />
          {/* `mr-1` rather than a middot between the two. The tile is 76px at
              its narrowest and its inner column is 64 — a separator plus its
              two gaps costs 9 of those, which is the difference between
              "3 · Aug 25" fitting and the date truncating to "Aug …". The
              bubble already separates them: it reads as a label on the number
              beside it, so nothing is running together. */}
          <span className="mr-1 shrink-0">
            {comments}
            <span className="sr-only"> {comments === 1 ? "comment" : "comments"}</span>
          </span>
        </>
      )}
      <span>{postedDate(post.createdAt)}</span>
    </span>
  );
}

function MilestoneTag({ upvotes, className }: { upvotes: number; className: string }) {
  return (
    <span
      className={`${className} rounded-full bg-white px-1.5 py-px font-mono text-[9px] font-semibold tabular-nums text-pm-orange-text`}
    >
      {upvotes} ▲
    </span>
  );
}

/**
 * Everything one plate has drawn: upvotes + comments + hearts.
 *
 * The three are summed rather than listed because the badge is a glance, not
 * a breakdown — the detail sheet behind the card is where the kinds separate.
 * Hearts are the one term that can be missing: they are author-only (see
 * `heartCount`), so on a payload that doesn't carry them this quietly counts
 * the two public halves rather than refusing to render, which is the right
 * failure for a number whose job is "roughly how much attention is this".
 */
function reactionTotal(post: ShelfPost) {
  return post.upvoteCount + (post.comments?.length ?? 0) + (post.heartCount ?? 0);
}

/**
 * The count on a plate — the solid orange disc from the approved prototype.
 * Cream numeral on the orange fill sits under the 14px-medium line the color
 * table draws for that pairing; Calvin approved this exact badge on screen
 * repeatedly, so it ships as a documented exception: it is a one-to-three-digit
 * count in a bold mono, not a line of copy, and the white ring keeps it
 * separable on any photo. If it ever has to carry more than a number, it loses
 * the orange. `badge-arrive` is the squash-stretch pop.
 *
 * **The number is the plate's lifetime reaction total, not the delta that put
 * it on the shelf.** A disc reading "2" told you how much news there was and
 * nothing about the plate under it, so the two plates on the shelf were
 * indistinguishable whether one had thirty reactions and the other three. The
 * shelf still *files* on the delta — being here means something happened since
 * you last looked — but what the disc reports is where the plate stands. That
 * split is also why the retired tinted variant had to go: with a lifetime
 * total on the solid disc there was no second number left for it to print.
 */
function Badge({ count }: { count: number }) {
  return (
    <span className="badge-arrive absolute right-2.5 top-2.5 z-10 flex h-5 min-w-5 items-center justify-center rounded-full bg-pm-orange px-1 font-mono text-[10px] font-bold tabular-nums text-[#F7F4EC]">
      {count}
    </span>
  );
}

/**
 * One plate tile, the same shape on both surfaces.
 *
 * The shelf used to have its own card — a 112px white frame with the plate
 * inset, name under it, six across — while the archive below was the
 * two-column collage. Two grammars for the same plates on one screen: the
 * shelf's version of a plate said less (no words, no count) and was a third
 * the size of the archive's, so the plates that had just drawn attention were
 * the ones you could see least of. Now there is one tile. A photo plate is a
 * white card with the picture in it; a words plate is the tone block itself,
 * edge to edge, with the words inside. The shelf adds only what makes it a
 * shelf: the ring pulse, the orange disc, the milestone tag.
 *
 * `news` is present only on the New reactions shelf. Its `revealed` flag is
 * the roll-call reaching this plate (see the reveal note in `ProfileShelves`);
 * the badge is a lifetime total, so what is staggered is the acknowledgement,
 * not the arithmetic.
 */
function PlateTile({
  post,
  tone,
  onOpen,
  news,
  tab,
  fill,
}: {
  post: ShelfPost;
  tone: number;
  onOpen: () => void;
  news?: { revealed: boolean; pulsing: boolean };
  /** The frameless card: photo to the edge, counts on a tab under it. */
  tab?: boolean;
  /** Tab card only: the photo takes whatever height the cell has instead of a
   *  square. The mosaic's big tile, whose cell spans two rows. */
  fill?: boolean;
}) {
  const words = isWords(post);
  /* The tab card (the phone flavor profile). Nothing wraps the photo: it runs
     to the tile's edge on three sides and one white tab hangs off the bottom
     with the upvotes, the comments and the percent. Words plates keep their
     tone block, which already has no frame. */
  const tabbed = !!tab && !words;
  const comments = post.comments?.length ?? 0;
  const percent = cardPercent(post);
  /* No zero disc. A plate reaches the shelf by having unacknowledged
     activity, so the total is normally at least 1 — but if the sum ever comes
     back 0 (a heart un-hearted between the two requests, a payload without
     heartCount on a plate whose only reaction was a heart), an orange "0" is a
     worse answer than no badge: it claims attention and then denies it in the
     same mark. Silence is the honest state for nothing-to-report. */
  const reactions = reactionTotal(post);
  const showBadge = !!news?.revealed && reactions > 0;
  const milestone = news ? highestMilestone(post.upvoteCount) : null;
  /* A badged tile drops the count from its meta line: the disc is the louder
     mark and a "▲ 27" under a 46 was two true numbers with nothing saying
     which was which (see `cardPercent`). The archive keeps the count — it has
     no disc, so there the count is the only thing a plate says about itself. */
  const meta = news ? cardPercent(post) : cardMeta(post);

  /* Every tile opens; a badged one also spends its badge on the way in.
     Opening the plate IS reading the news about it, so there is no separate
     dismiss gesture to learn and no way to end up with a badge you have
     already looked behind.

     The label carries both halves of what a badged tile is saying, because the
     disc alone no longer distinguishes them: the plate is here because
     something is new, and the number on it is the running total. A reader who
     hears only "14 reactions" learns nothing about why this plate is on a
     shelf called New reactions. */
  const label = showBadge
    ? `${nameOf(post)}, ${spokenMeta(post)}, new activity, ${reactions} ${reactions === 1 ? "reaction" : "reactions"} in total — open`
    : `${nameOf(post)}, ${post.upvoteCount} ${post.upvoteCount === 1 ? "upvote" : "upvotes"}, ${spokenMeta(post)} — open`;

  return (
    /* A photo plate is a white card with the picture in it and the score
       under it. A words plate is the tone block itself, edge to edge, with
       its score inside — no white frame. The frame read as an outline around
       the block, and it left the count and percent standing outside the
       thing they belong to. */
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className={`relative w-full rounded-xl text-left transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
        words
          ? "px-2.5 pb-2 pt-4"
          : tabbed
            ? `overflow-hidden bg-white [&_.rounded-lg]:rounded-none ${fill ? "flex h-full flex-col" : ""}`
            : "bg-white p-1.5 pb-1.5"
      }`}
      style={words ? { background: `var(--pm-tone-${tone})` } : undefined}
    >
      {/* The ring pulse, hugging the whole tile — every edge, one beat. */}
      {news && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-xl ${news.pulsing ? "ring-pulse" : ""}`}
        />
      )}
      {words ? (
        <WordsClipping post={post} />
      ) : (
        <span className={tabbed && fill ? "relative block min-h-0 w-full flex-1" : "relative block"}>
          {post.courses?.length ? (
            <MealThumb post={post} tone={tone} />
          ) : tabbed && fill ? (
            /* The cell decides the height, so the photo is laid over the
               whole of it rather than asked to be a square. */
            <span className="absolute inset-0 flex">
              <CardPhoto post={post} tone={tone} className="block h-full w-full rounded-lg" />
            </span>
          ) : (
            <CardPhoto post={post} tone={tone} className="block aspect-square w-full rounded-lg" />
          )}
          {milestone && (
            <MilestoneTag upvotes={milestone.upvotes} className="absolute bottom-1.5 left-1.5" />
          )}
        </span>
      )}
      {showBadge && <Badge count={reactions} />}
      {/* Orange, not zinc-500. Both halves of this line are things the accent
          is explicitly for — AGENTS.md scopes it to "percentages/vote counts,
          selected states, and the primary action", and this line is the first
          two. It also lands the tile on the same colour as the percent in
          PlateDetailSheet, which is the sheet the tile opens into.

          `--pm-orange-text` rather than `--pm-orange`: this is 9.5px type, and
          the palette splits the accent by size for exactly that reason — the
          fill orange is for large numerals only.

          The `▲` here is a *report*, not a control, so orange does not claim
          you pressed it — the filled vote arrow is what means that, and it
          lives on the feed cards.

          Dropped entirely rather than rendered empty when there is nothing to
          say: an empty line still costs its leading. */}
      {tabbed ? (
        <span className="flex h-[34px] w-full shrink-0 items-center gap-2.5 px-2.5 font-mono text-xs tabular-nums text-zinc-500">
          <span className="inline-flex items-center gap-1">
            <VoteArrowUpIcon className="h-3.5 w-3.5 shrink-0" />
            {post.upvoteCount}
          </span>
          {/* No bubble at zero: it said nothing on most tiles (Calvin, 2026-12-22). */}
          {comments > 0 && (
            <span className="inline-flex items-center gap-1">
              <ChatIcon className="h-3.5 w-3.5 shrink-0" />
              {comments}
            </span>
          )}
          {percent && <span className="ml-auto font-semibold text-pm-orange-text">{percent}</span>}
        </span>
      ) : (
        <>
          {meta && (
            <span className="mt-1 block font-mono text-[9.5px] tabular-nums text-pm-orange-text">
              {meta}
            </span>
          )}
          <CardActivity post={post} />
        </>
      )}
    </button>
  );
}

/**
 * Two columns, packed shortest-first like Discover (lib/photoShape), so a
 * plate's height is its own: a photo plate is a square, a words plate is as
 * tall as what was said — and shorter than any photo beside it. Six-across
 * squares used to make a words plate a blank tone block with a score under
 * it; nothing said which beige square said what. Reading order runs down
 * each column. Both the shelf and the archive are this collage; `tile`
 * decides what each cell carries.
 */
function Collage({
  id,
  posts,
  className,
  tile,
}: {
  id?: string;
  posts: ShelfPost[];
  className?: string;
  tile: (post: ShelfPost, tone: number) => ReactNode;
}) {
  return (
    <div id={id} className={`grid grid-cols-2 items-start gap-1.5 ${className ?? ""}`}>
      {packBy(
        posts.map((post, i) => ({ post, i })),
        2,
        ({ post }) => tileEstimate(post),
      ).map((column, ci) => (
        <div key={ci} className="grid auto-rows-min content-start gap-1.5">
          {column.map(({ post, i }) => tile(post, ((i + 2) % 3) + 1))}
        </div>
      ))}
    </div>
  );
}

export function ProfileShelves({
  posts,
  arrival,
  onCommentAdded,
  onCommentVoted,
  onPostVoted,
  onDelete,
  sheetExtra,
  tab,
  mosaic,
  activeTab,
}: {
  posts: ShelfPost[];
  /** The public profile's big/small mosaic for the archive (Calvin, 2026-12-14:
   *  your own profile should look like someone else's). */
  mosaic?: boolean;
  arrival: RollCallArrival;
  /** Optional block for the opened plate's sheet, above its comments. */
  sheetExtra?: (post: ShelfPost) => ReactNode;
  /** Frameless photo tiles with a counts tab (see `PlateTile`). */
  tab?: boolean;
  /** Posts or Saved, when the caller draws the tabs itself (PhoneProfileBar).
   *  Left out, this draws its own. */
  activeTab?: ProfileTab;
  /**
   * A comment written from the detail sheet, handed up to whoever owns
   * `posts` — this component does not own that array and cannot patch it.
   * Both callers (the web profile and the phone one) append it to their own
   * copy, which is what puts the reply in the thread and takes the tile's
   * comment count up by one at the same time.
   */
  onCommentAdded?: (postId: string, comment: DetailComment) => void;
  /** The twin of onCommentAdded for votes — see the sheet's prop comment. */
  onCommentVoted?: (postId: string, commentId: string, patch: CommentVotePatch) => void;
  /**
   * A vote cast on the plate itself (not a comment), handed up for the same
   * reason: the sheet writes through `/api/posts/[id]/vote` but does not own
   * `posts`, so the array both the tile's meta line and the sheet's own vote
   * pair read has to be patched by whoever does.
   */
  onPostVoted?: (postId: string, patch: PostVotePatch) => void;
  /**
   * Delete a plate, handed up to whoever owns `posts` for the same reason the
   * comment callbacks are: this component does not own that array. The caller
   * drops the row and calls DELETE /api/posts/[id], which checks ownership
   * server-side regardless of what was on screen.
   *
   * Reaches only the opened `PlateDetailSheet` — no grid tile carries an
   * options menu. It hid in the top-left corner of an 85px thumbnail and
   * nobody found it there; the sheet's photo is the one place a viewer is
   * already looking. Omitted — by the drafts tree, or by any surface showing
   * plates that are not yours — and the sheet carries no options menu either.
   */
  onDelete?: (postId: string) => void;
}) {
  const { badgeTotals, clearBadge, shownBadges, pulsing, latestActivity } = arrival;

  /**
   * One list: every plate, folded to the first four — plates with
   * unacknowledged reactions first (newest reaction first), then the rest
   * newest first.
   *
   * There was a "New reactions" shelf above this, filing plates that had
   * drawn an upvote, comment or heart since the last visit. Calvin took it
   * out (2026-11-17): it pushed the flavor profile a long scroll down the
   * page, and the profile should open on the posts themselves. Do not add a
   * second shelf back above this one.
   *
   * Removing the shelf also removed the only place the roll-call drew its
   * badges and ring pulses, so the arrival animation silently stopped
   * showing. As of 2026-11-23 (Calvin: reacted posts should show up first,
   * and the animation should come back) the reacted plates lead this one list
   * and carry the badge + pulse themselves. Opening one acks it and it drops
   * back to its date position.
   */
  const all = useMemo(() => {
    const fresh = posts
      .filter((p) => badgeTotals[p.id])
      .sort((a, b) => (latestActivity[b.id] ?? 0) - (latestActivity[a.id] ?? 0));
    if (fresh.length === 0) return posts;
    return [...fresh, ...posts.filter((p) => !badgeTotals[p.id])];
  }, [posts, badgeTotals, latestActivity]);

  /* Which plate is open, by id rather than by object, so the card the sheet
     is showing stays the one in `posts` as that array refreshes. */
  const [openId, setOpenId] = useState<string | null>(null);
  const openPost = openId ? posts.find((p) => p.id === openId) ?? null : null;

  const archive = useFoldedList(all, mosaic ? 6 : PLATES_KEPT);
  /* Dev-preview only: null outside a ProfileSavedContext provider. */
  const savedCtx = useProfileSaved();
  const router = useRouter();
  const [ownTab, setProfileTab] = useState<ProfileTab>(savedCtx?.initial ?? "posts");
  const profileTab = activeTab ?? ownTab;

  const open = (post: ShelfPost) => {
    setOpenId(post.id);
    if (badgeTotals[post.id]) clearBadge(post.id);
    /* Opening your plate also reads its rows in the bell, so the two never
       disagree about what you have looked at. No-op for anyone else's. */
    markPostRead(post.id);
  };

  /* Saved is its own list, so having no plates must not hide it. */
  const onSaved = !!savedCtx && !!activeTab && profileTab === "saved";
  if (posts.length === 0 && !onSaved) return null;

  return (
    /**
     * The shelves sit straight on the page's cream ground.
     *
     * They had a grey well for one round, back when the profile was one big
     * white card and a white plate frame on it was invisible. The profile no
     * longer has that white ground — it is cream now, like /m/friends — so
     * white-on-cream is doing the grouping exactly as DESIGN.md prescribes,
     * and a well here would only be a second ground competing with the page.
     *
     * The contrast rule follows the ground rather than the habit: `zinc-500`
     * clears 4.5:1 on a white card but only 4.28:1 on cream, so every muted
     * label out here on the ground is `--pm-grey-text`. Labels *inside* a
     * card are on white and stay `zinc-500`.
     */
    <section aria-label={onSaved ? "Saved" : "Your plates"} className={activeTab ? "mb-3" : "mb-6"}>
      {(all.length > 0 || onSaved) && (
        <>
          {/* Section labels carry the separation, since the shape rules give
              them nothing else to work with: grouping here is white-on-cream
              and never an outline, so a rule under this label is not
              available (DESIGN.md, "Shape"). Ink rather than `--pm-grey-text`,
              and more air above than below, so the label reads as the start of
              something rather than as a caption floating between two grids.

              No weight utility alongside `mono-label` — the class is unlayered
              in globals.css and hard-sets `font-weight: 500`, so a
              `font-semibold` here would be silently dropped (AGENTS.md). The
              step up is colour and spacing, which is all that is on offer. */}
          {activeTab ? null : savedCtx ? (
            <ProfileTabs tab={profileTab} onChange={setProfileTab} posts={all.length} saved={savedCtx.items.length} />
          ) : (
            <p className="mono-label mb-2.5 text-zinc-900">
              {`All posts · ${all.length}`}
            </p>
          )}
          {savedCtx && profileTab === "saved" ? (
            <SavedGrid
              items={savedCtx.items}
              renderPost={(post, tone, href) => <PlateTile key={post.id} post={post} tone={tone} tab onOpen={() => { if (href) router.push(href); }} />}
            />
          ) : (
            <>
          {/* The archive: the same tiles as the shelf, minus the news marks,
              and carrying the count and percent the shelf tiles trade for a
              disc. `cardMeta` is the single source for that string, so the
              percent stays dish-only here exactly as it is up there. */}
          {mosaic ? (
            <Mosaic
              id="profile-archive"
              posts={archive.visible}
              onOpen={(postId) => {
                const post = posts.find((p) => p.id === postId);
                if (post) open(post);
              }}
              news={(post) =>
                badgeTotals[post.id]
                  ? { revealed: !!shownBadges[post.id], pulsing: !!pulsing[post.id] }
                  : undefined
              }
            />
          ) : (
          <Collage
            id="profile-archive"
            posts={archive.visible}
            tile={(post, tone) => (
              <PlateTile
                key={post.id}
                post={post}
                tone={tone}
                onOpen={() => open(post)}
                tab={tab}
                news={
                  badgeTotals[post.id]
                    ? { revealed: !!shownBadges[post.id], pulsing: !!pulsing[post.id] }
                    : undefined
                }
              />
            )}
          />
          )}
          {archive.foldable && (
            <ShowAllToggle
              expanded={archive.expanded}
              onChange={archive.setExpanded}
              controls="profile-archive"
              moreLabel="See more"
              plain={mosaic}
            />
          )}
            </>
          )}
        </>
      )}

      {/* Your own plates open as the feed's card on the phone too (Calvin,
          2026-12-14, "yes, mine too"). The web profile keeps the sheet. */}
      {openPost && mosaic && (
        <PhoneProfilePostScreen
          postId={openPost.id}
          onClose={() => setOpenId(null)}
          onDelete={onDelete}
          onVoted={(patch) => onPostVoted?.(openPost.id, patch)}
        />
      )}
      {openPost && !mosaic && (
        <PlateDetailSheet
          post={openPost}
          onClose={() => setOpenId(null)}
          onCommentAdded={(comment) => onCommentAdded?.(openPost.id, comment)}
          onCommentVoted={(commentId, patch) =>
            onCommentVoted?.(openPost.id, commentId, patch)
          }
          onVoted={(patch) => onPostVoted?.(openPost.id, patch)}
          onDelete={onDelete && (() => onDelete(openPost.id))}
          extra={sheetExtra?.(openPost)}
        />
      )}
    </section>
  );
}

/**
 * The plates on a *public* profile — anyone's, not just your own.
 *
 * This is the other half of `ProfileShelves` (the "All posts" archive: same
 * `Collage`, same `PlateTile`, same `PlateDetailSheet`) with the "New
 * reactions" shelf and its roll-call left out on purpose. That shelf answers
 * "what happened on my plates since I last looked" — its badge totals come
 * from `/api/account/activity`, which is author-scoped by construction (see
 * that route and the header comment on `useRollCallArrival`) — so it has no
 * honest answer when the visitor and the subject are different people. Public
 * profile pages fetch with `getUserPublicPosts` (lib/db.ts), which already
 * strips private media and never joins hearts, so `posts` here is safe to
 * render to a stranger as-is.
 *
 * The empty state is a real sentence, not an absent section: a profile with a
 * full grid and one with nothing posted must not render pixel-identical, or a
 * visitor can't tell "no plates yet" from "this is still loading."
 */
/**
 * The plates as a repeating mosaic, for the phone public profile (Calvin,
 * 2026-11-27: "1 big one and then some smaller ones"). Every block of three
 * has one big plate and two small ones stacked beside it, and the big one
 * swaps sides each block so the page keeps a rhythm instead of a column of
 * big plates down one edge. One or two left over sit in a last row of their
 * own: two side by side, or one wide.
 *
 * Every cell is the tab card (`PlateTile` with `tab`): no white frame, the
 * photo to the edge, one white tab under it. A meal's split square cannot
 * stretch, so a meal never takes the big cell as a filled photo; it keeps its
 * square and the two small plates set the block's height either way.
 */
function Mosaic({
  id,
  posts,
  onOpen,
  news,
}: {
  id?: string;
  posts: ShelfPost[];
  onOpen: (postId: string) => void;
  /** Your own profile only: the roll-call badge and pulse for a plate. */
  news?: (post: ShelfPost) => { revealed: boolean; pulsing: boolean } | undefined;
}) {
  const blocks: ShelfPost[][] = [];
  let i = 0;
  for (; i + 2 < posts.length; i += 3) blocks.push(posts.slice(i, i + 3));
  const rest = posts.slice(i);
  const tone = (n: number) => ((n + 2) % 3) + 1;
  const small = (post: ShelfPost, n: number) => (
    <PlateTile key={post.id} post={post} tone={tone(n)} tab news={news?.(post)} onOpen={() => onOpen(post.id)} />
  );
  return (
    <div id={id} className="space-y-1.5">
      {blocks.map(([big, s1, s2], b) => {
        const bigTile = (
          <div key={big.id} className="col-span-2 row-span-2 flex">
            <PlateTile
              post={big}
              tone={tone(b * 3)}
              tab
              fill={!big.courses?.length}
              news={news?.(big)}
              onOpen={() => onOpen(big.id)}
            />
          </div>
        );
        return (
          <div key={big.id} className="grid grid-cols-3 gap-1.5">
            {b % 2 === 0 ? (
              <>
                {bigTile}
                {small(s1, b * 3 + 1)}
                {small(s2, b * 3 + 2)}
              </>
            ) : (
              <>
                {small(s1, b * 3 + 1)}
                {bigTile}
                {small(s2, b * 3 + 2)}
              </>
            )}
          </div>
        );
      })}
      {rest.length === 2 && (
        <div className="grid grid-cols-2 gap-1.5">{rest.map((post, r) => small(post, i + r))}</div>
      )}
      {rest.length === 1 &&
        (rest[0].courses?.length ? (
          <div className="grid grid-cols-2 gap-1.5">{small(rest[0], i)}</div>
        ) : (
          <div className="flex h-52">
            <PlateTile post={rest[0]} tone={tone(i)} tab fill news={news?.(rest[0])} onOpen={() => onOpen(rest[0].id)} />
          </div>
        ))}
    </div>
  );
}

export function PublicProfilePlates({
  posts: initialPosts,
  mosaic,
}: {
  posts: ShelfPost[];
  /** The phone profile's layout; `/u/[id]` keeps the two-column collage. */
  mosaic?: boolean;
}) {
  const [posts, setPosts] = useState(initialPosts);
  const [openId, setOpenId] = useState<string | null>(null);
  const openPost = openId ? (posts.find((p) => p.id === openId) ?? null) : null;
  /* The mosaic is built in threes, so it folds at two whole blocks rather
     than at the collage's count, which would strand one plate under the first. */
  const plates = useFoldedList(posts, mosaic ? 6 : PLATES_KEPT);
  /* Someone else's profile, so the sheet only offers delete to an admin
     (lib/adminGate.ts); the route checks the session id regardless. */
  const admin = useAdminAccess();
  async function adminDelete(postId: string) {
    const snapshot = posts;
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    try {
      const res = await fetch(`/api/posts/${postId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("failed");
    } catch {
      setPosts(snapshot);
    }
  }

  if (posts.length === 0) {
    return (
      <section aria-label="Plates" className="mb-6">
        <p className="mono-label mb-2.5 text-zinc-900">Plates</p>
        <div className="rounded-2xl bg-white px-5 py-8 text-center text-sm text-zinc-500">
          No plates posted yet.
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Plates" className="mb-6">
      <p className="mono-label mb-2.5 text-zinc-900">{`Plates · ${posts.length}`}</p>
      {mosaic ? (
        <Mosaic id="profile-plates" posts={plates.visible} onOpen={setOpenId} />
      ) : (
        <Collage
          id="profile-plates"
          posts={plates.visible}
          tile={(post, tone) => (
            <PlateTile key={post.id} post={post} tone={tone} onOpen={() => setOpenId(post.id)} />
          )}
        />
      )}
      {plates.foldable && (
        <ShowAllToggle
          expanded={plates.expanded}
          onChange={plates.setExpanded}
          controls="profile-plates"
          plain={mosaic}
        />
      )}
      {/* The phone profile opens a plate as the feed's card, not the sheet
          (Calvin, 2026-12-14). `/u/[id]` keeps the sheet. */}
      {openPost && mosaic && (
        <PhoneProfilePostScreen
          postId={openPost.id}
          onClose={() => setOpenId(null)}
          onDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
        />
      )}
      {openPost && !mosaic && (
        <PlateDetailSheet
          post={openPost}
          onClose={() => setOpenId(null)}
          onDelete={admin ? () => void adminDelete(openPost.id) : undefined}
          onCommentAdded={(comment) =>
            setPosts((prev) =>
              prev.map((p) =>
                p.id === openPost.id ? { ...p, comments: [...(p.comments ?? []), comment] } : p
              )
            )
          }
          onCommentVoted={(commentId, patch) =>
            setPosts((prev) =>
              prev.map((p) =>
                p.id === openPost.id
                  ? {
                      ...p,
                      comments: (p.comments ?? []).map((c) =>
                        c.id === commentId ? { ...c, ...patch } : c
                      ),
                    }
                  : p
              )
            )
          }
          onVoted={(patch) =>
            setPosts((prev) =>
              prev.map((p) => (p.id === openPost.id ? { ...p, ...patch } : p))
            )
          }
        />
      )}
    </section>
  );
}
