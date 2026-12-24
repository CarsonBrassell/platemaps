"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { heatFor, heatRamp, HEAT_RAMP_FLOOR, isPerfect } from "@/components/post/PercentMeter";
import Link from "next/link";
import { PostMediaCarousel } from "@/components/feed/PostMediaCarousel";
import { MealCollage, collagePlatesFor, orderForCollage, type CollagePlate } from "@/components/feed/MealCollage";
import { ShimmerImage } from "@/components/ShimmerImage";
import { PostActions, type VoteDirection } from "@/components/feed/PostActions";
import { DoubleTapPop } from "@/components/feed/DoubleTapPop";
import { useDoubleTap } from "@/components/feed/useDoubleTap";
import { StarRating } from "@/components/StarRating";
import { MoreIcon, FlagIcon, EyeOffIcon, FlameIcon, CloseIcon } from "@/components/icons";
import { relativeTime } from "@/lib/format";
import { vibeChip } from "@/data/reviewScales";
import type { Post } from "@/components/feed/types";
import { useAdminAccess } from "@/lib/auth";
import { ReportSheet } from "@/components/feed/ReportSheet";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { PhoneFeedAuthorAvatar } from "@/components/mobile/PhoneFeedAuthorAvatar";
import { SendToGroupButton } from "@/components/mobile/groups/SendToGroupButton";

/**
 * The feed's post card, phone version.
 *
 * A fork of `FoodPostCard` for routing only: every link in the web card leaves
 * the /m tree, and its friend control is `sm:flex`, so it would render in the
 * 390px desktop preview and never on a real handset.
 *
 * ## The card leads with what the person said
 *
 * Both cards read the same way now, top-down:
 *
 * ```
 * Crispy edges, the sauce is the       ← the review, sans semibold, clamped to 3
 * whole point, would order twice…  88%   · mono rust score, hard right
 * Hamachi crudo at Kettner Exchange    ← the dish in Fraunces rust, the place in
 *                                        mono muted — both links
 * @mayaellis · 2h ago · Little Italy   ← mono, muted, machine values only
 * ```
 *
 * This card used to lead with the restaurant instead, on the argument that a
 * feed of plates is a list of places and the name is the thing you scan for.
 * What that arrangement cost was the sentence: the review sat two rows down in
 * grey regular, which is where a card puts what nobody is expected to read. A
 * feed of plates is a feed of opinions — "crispy edges, the sauce is the whole
 * point" is why you stop scrolling — and the plate it is about is the caption
 * to that, not the other way round.
 *
 * The two names then become one line rather than two stacked ones, because what
 * a plate *is* and where it was are one fact. See the note on that line for why
 * they wear different faces and why the joint is the word "at" and never an
 * `@`.
 *
 * The scan-for-a-name argument is not wrong, it is just answered somewhere
 * else: /m is the discover screen, and its cards are the list of places.
 *
 * ## The photo runs full width, on every card
 *
 * A post with a photo leads with it at 16:9 above the text — the web card's
 * shape, and now this one's too. There used to be two treatments: the first
 * card in the list ran its photo full width and every card below it took a 96px
 * left thumbnail, so a screenful held four or five plates instead of one and a
 * half. Density is not what this feed is for. The photo *is* the plate, and at
 * 96px in a column beside the text it stopped being the thing you scroll for —
 * a feed of food that shows the food the size of a favicon is a list, not a
 * feed. A post with no photo is the same block with nothing above it, so
 * nothing here branches on a flag any more.
 *
 * Everything under the layout — `PostActions`, `PostMediaCarousel`,
 * `StarRating` — is the shared component, not a copy. Votes, hearts, saves,
 * comments, share, the options menu and its three tombstones all behave exactly
 * as they did; this change is where things sit.
 *
 * One thing did not survive the restructure: the author's `PointsBadge`. It is
 * a ~90px chip, and the only row it can sit on is the byline, which has 254px
 * to spend on `@handle · 2h ago · 0.8 miles away` and needs all of it — parked
 * there it truncated the distance off every card in the feed. Points still ride
 * with the name everywhere the name is the subject: /m/u/<id>, /m/account, the
 * leaderboard and the comment threads.
 */

/** Handle shown in the byline — "Maya Ellis" reads as "mayaellis". */
function handleFor(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "");
}

function Tombstone({ title, body, onUndo }: { title: string; body: string; onUndo?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white px-5 py-6 text-sm">
      <div className="flex-1">
        <p className="font-medium text-zinc-800">{title}</p>
        <p className="mt-0.5 text-zinc-500">{body}</p>
      </div>
      {onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="min-h-11 shrink-0 rounded-full px-3 font-medium text-pm-orange-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
        >
          Undo
        </button>
      )}
    </div>
  );
}

/**
 * The restaurant's name, as a link into the phone restaurant screen when the
 * post carries an id and as plain text when it doesn't.
 *
 * `posts.restaurant_id` is a soft reference (see CLAUDE.md — a data refresh
 * rewrites the id space), so a post can name a restaurant this app can no
 * longer resolve. That case prints the name and links nowhere rather than
 * offering a tap that lands on a 404.
 *
 * ## The underline is on hover, not at rest
 *
 * Both refs on this card were underlined at rest and are not any more: a
 * screenful of cards each carrying two ruled names read as a page of links
 * rather than as a feed. Colour and voice carry the affordance instead — the
 * dish is the only rust-coloured thing in the block, the restaurant the only
 * mono one — and the rule appears under the cursor.
 *
 * The cost is stated plainly because it is real and it is the argument the rest
 * underline was put here for: **a handset has no hover state**, so on the device
 * this component is named for, nothing marks either name as tappable until it is
 * tapped. That is a deliberate call, not an oversight. If it turns out to cost
 * taps, the fix is a rest-state mark that is quieter than a full rule — the
 * dotted `decoration-dotted` variant, or a colour shift — rather than putting
 * the solid underline back on every card.
 */
function RestaurantRef({ post, className = "" }: { post: Post; className?: string }) {
  const name = post.restaurant;
  if (!name) return null;
  const id = restaurantIdFor(post);
  if (!id) return <span className={className}>{name}</span>;
  return (
    <Link
      href={`/m/restaurant/${id}`}
      className={`relative rounded-sm transition-colors after:absolute after:-inset-x-1 after:-inset-y-3.5 after:content-[''] hover:underline hover:underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}
    >
      {name}
    </Link>
  );
}

/**
 * Which restaurant this post is allowed to link at.
 *
 * `restaurantId` is what the composer wrote — the author's own claim about
 * which place this was. `placeId` is `resolvePostRefs` matching a typed name
 * against the corpus: good enough to fall back to, but a guess, so the author's
 * answer wins. Null when neither resolves, which is the case `RestaurantRef`
 * turns into plain text rather than a tap that lands on a 404.
 */
function restaurantIdFor(post: Post): string | undefined {
  return post.restaurantId ?? post.placeId;
}

/**
 * The dish, as a link that opens it on the restaurant's screen — the `?dish=`
 * deep link `PhoneDetailScreen` already reads, and the same one the map's
 * bubbles use.
 *
 * Two ways this degrades, both deliberate. With no `dishId` — `posts.dish_name`
 * is free text and only resolves when it matches a line on the menu — it still
 * links to the restaurant, since landing on the place with no sheet open beats
 * a dead word. With no restaurant at all it is plain text, for the same reason
 * the name above it is.
 */
function DishRef({ post, className = "" }: { post: Post; className?: string }) {
  const name = post.dishName;
  if (!name) return null;
  const id = restaurantIdFor(post);
  if (!id) return <span className={className}>{name}</span>;
  return (
    <Link
      href={post.dishId ? `/m/restaurant/${id}?dish=${post.dishId}` : `/m/restaurant/${id}`}
      /* First-run walkthrough anchor — the web card carries the same one. */
      data-coach="restaurant"
      className={`relative rounded-sm transition-colors after:absolute after:-inset-x-1 after:-inset-y-3.5 after:content-[''] hover:underline hover:underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}
    >
      {name}
    </Link>
  );
}

type SharedCardProps = {
  post: Post;
  currentUserId: string | null;
  /**
   * How far the plate is from the viewer, already formatted (`"0.4 mi"`).
   *
   * Optional and usually absent, and that is not an oversight: a `Post` carries
   * the restaurant's coordinates but nothing carries the *viewer's*, because
   * `lib/nearby.ts` raises the geolocation prompt only on a tap that explains
   * why it is being asked — never on load. So the byline's third slot falls
   * back to `locationLabel`, which answers the same "where" question with
   * something the post actually knows. The prop is here so a caller that has a
   * fix can fill the slot without this card growing a geolocation dependency.
   */
  distance?: string;
  onSave: (postId: string) => void;
  onShare: (post: Post) => Promise<string | null>;
  onOpenComments: (postId: string) => void;
  onDelete: (postId: string) => void;
  onRequireSignIn: () => void;
  /** Hold this card's photos until it nears the screen. The feed sets it on
      every card past `EAGER_CARDS`; see PostMediaCarousel's `lazy`. */
  lazyMedia?: boolean;
  /** The opened post only: the photo is the top of the screen, edge to edge and
      behind the clock, so the poster and the slide count sit below Back. */
  bleed?: boolean;
  /** The feed's first card: its photo runs to the top of the screen, behind the
      clock and the glass bar, so the poster and the slide count sit below the
      bar. Which height the bar has: with New / Trending in it, or without. */
  underBar?: "tall" | "short";
  /** Hidden, reported, blocked or deleted from here: the photo has given way to
      a notice, or come back with Undo. */
  onNotice?: (up: boolean) => void;
};

const MENU_ITEM =
  "flex min-h-11 w-full items-center gap-2 rounded-2xl px-3 text-left text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pm-orange";
/** Darker than the app's red-700, which falls under 4.5:1 on glass over a dark photo. */
const MENU_RED = "text-[#9f1515]";

/**
 * `surface` decides which reaction the card offers, and it is a discriminated
 * union for the same reason the web card's is: a friends card cannot be handed
 * a vote handler, a trending flame or a points toast, because those are not
 * fields its variant has. The friends feed's freedom from scoring is a type,
 * not a habit.
 */
type PhoneFeedPostCardProps = SharedCardProps &
  (
    | {
        surface: "discover";
        trending?: boolean;
        reactPoints: number | null;
        onVote: (postId: string, direction: VoteDirection) => void;
      }
    | {
        surface: "friends";
        onReact: (postId: string) => void;
      }
  );

/** The picture a card leads with, or null for a card of words. A meal leads with
    the plate its collage makes biggest. */
export function heroPhotoFor(post: Post): string | null {
  if ((post.courses?.length ?? 0) > 0) {
    const photos = orderForCollage(collagePlatesFor(post)).flatMap((p) => p.media);
    return photos.find((m) => m.type === "image")?.url ?? null;
  }
  return post.media[0]?.url ?? null;
}

export function PhoneFeedPostCard(props: PhoneFeedPostCardProps) {
  const {
    post,
    currentUserId,
    distance,
    onSave,
    onShare,
    onOpenComments,
    onDelete,
    onRequireSignIn,
    lazyMedia = false,
    bleed = false,
    underBar,
    onNotice,
  } = props;

  /* Flattened out of the union once, here: narrowing a parameter doesn't
     survive into the event handlers below. */
  const onVote = props.surface === "discover" ? props.onVote : null;
  const onReact = props.surface === "friends" ? props.onReact : null;

  /* Two taps on the card body add the reaction — the heart on Friends, an
     upvote on Discover — and never take one back: a double-tap on a plate
     already liked just replays the pop, the way every feed people already use
     behaves. Signed out, it asks for sign-in the same as the row does. The
     hook itself ignores taps on buttons, links and menus, so a fast double
     press on Share or a carousel arrow can't like by accident. */
  const popKind = props.surface === "friends" ? "heart" : "upvote";
  const doubleTap = useDoubleTap(() => {
    if (!currentUserId) {
      onRequireSignIn();
      return false;
    }
    if (onReact) {
      if (!post.heartedByMe) onReact(post.id);
    } else if (onVote) {
      if (!post.upvotedByMe) onVote(post.id, "up");
    }
    return true;
  });
  const reactPoints = props.surface === "discover" ? props.reactPoints : null;
  const trending = props.surface === "discover" && props.trending;

  const [menuOpen, setMenuOpen] = useState(false);
  const admin = useAdminAccess();
  /** Second step of the admin's delete. Reset whenever the menu toggles. */
  const [adminConfirm, setAdminConfirm] = useState(false);
  /*
   * Which way the options menu opens, decided per tap.
   *
   * Taking the clip off the card let the menu escape, and that only moved the
   * bug: the trigger sits at the bottom of the card, so on a card near the
   * bottom of the screen the menu opened past the viewport and "Report post"
   * landed under the nav. Measured on /m/feed: menu 659-799 in a 719px
   * viewport.
   *
   * Opening upward always is the other half of the same bug — on the first
   * card the menu would slide under the sticky bar (z-30) and the nav (z-40),
   * which this menu deliberately sits below. So neither direction is right on
   * its own; the direction is a fact about where the button is at the moment
   * it is pressed, and it is measured then.
   */
  const [dropUp, setDropUp] = useState(false);
  /* The reason sheet. Separate from `status` because opening it is not the
     same as having reported — only a 200 from /api/reports sets that. */
  const [reporting, setReporting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<"live" | "hidden" | "reported" | "deleted" | "blocked">(
    "live",
  );
  useEffect(() => {
    onNotice?.(status !== "live");
  }, [status, onNotice]);
  const [blocking, setBlocking] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const reviewRef = useRef<HTMLHeadingElement>(null);
  const [clamped, setClamped] = useState(false);

  /* Blocking, ported from the web card rather than reinvented: same POST to
     /api/blocks, same optimistic tombstone. The phone card forked from the web
     one before Carson added this, which is exactly the kind of gap a clean
     merge hides — the feature existed on one surface and silently not on the
     other. */
  async function handleBlock() {
    if (blocking) return;
    setBlocking(true);
    try {
      const res = await fetch("/api/blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: post.userId }),
      });
      if (!res.ok) throw new Error("failed");
      setStatus("blocked");
    } catch {
      setBlocking(false);
    }
  }

  const saved = currentUserId ? post.savedByMe : false;
  const isOwner = currentUserId === post.userId;

  /* The review. Tested for content rather than for null: `text` is nullable and
     a composer submitting an untouched field lands here as "". Resolved up here
     rather than with the rest of the derived strings below because the clamp
     effect depends on it, and the tombstone returns sit between the two. */
  const words = post.text?.trim() ? post.text : null;

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [menuOpen]);

  /**
   * Whether the three-line clamp is actually cutting the review off.
   *
   * Measured, not guessed from a character count. The count was tried while
   * the card had two widths to serve — 358px full width, ~254px beside a
   * thumbnail — and no single threshold was right for both: the one that
   * stopped a long review being silently truncated on the narrow card printed
   * an inert "Show more" under a three-line review on the wide one. The
   * thumbnail is gone and the text is always 358px now, but the measurement
   * stays: `scrollHeight` against `clientHeight` asks the question the button
   * is actually about, and a character count never does at any width.
   *
   * Held still while expanded — with the clamp off the two heights are equal,
   * so re-measuring there would decide the text isn't clamped and take away the
   * "Show less" that is the only way back.
   */
  useEffect(() => {
    const el = reviewRef.current;
    if (!el || expanded) return;
    const measure = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    measure();
    /* Re-measured on width changes and, more to the point, once Fraunces and
       the system stack settle — a first pass against the fallback font gets the
       line count wrong on exactly the reviews sitting near the boundary. */
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, words]);

  if (status === "deleted") {
    return <Tombstone title="Post deleted" body="This plate is no longer on the feed." />;
  }
  if (status === "reported") {
    return (
      <Tombstone
        title="Thanks for the report"
        body="We'll take a look at this post. It's hidden from your feed."
      />
    );
  }
  if (status === "blocked") {
    /* No Undo, deliberately, and the same wording the web card uses: blocking
       is not a feed preference you toggle back from a card, it is an account
       setting. Pointing at where it lives is the honest affordance. */
    return (
      <Tombstone
        title={`Blocked ${post.authorName}`}
        body="You won't see posts from this person again. Manage this from Account settings."
      />
    );
  }
  if (status === "hidden") {
    return (
      <Tombstone
        title="Post hidden"
        body="You won't see this plate in your feed."
        onUndo={() => setStatus("live")}
      />
    );
  }

  /* What the person said is the headline, and the subject line underneath names
     the plate and the place. Same restack the web card carries — see the header
     comment for what this replaced and why both cards now do it.

     The fallback is the only case where a name leads: a post with no words has
     no headline, so the dish (or failing that the restaurant) is promoted into
     the slot. Whichever name goes up is then dropped from the line below rather
     than printed twice. */
  /* A meal's plates each carry their own name, percent and price in the
     collage, so the card around it names only the place. */
  const isMeal = (post.courses?.length ?? 0) > 0;
  const mealPhoto = underBar && isMeal ? heroPhotoFor(post) : null;
  const headline =
    words ?? (isMeal ? undefined : post.dishName) ?? post.restaurant ?? "A plate worth sharing";
  const lineDish = isMeal || headline === post.dishName ? null : post.dishName;
  const lineRestaurant = headline === post.restaurant ? null : post.restaurant;
  /* What follows the place: price, then distance. A meal's plates carry their
     own prices, and a distance needs a place to be a distance to. */
  const machineTail = [
    isMeal ? undefined : post.price,
    post.restaurant ? distance : undefined,
  ].filter(Boolean);

  const titleId = `post-${post.id}-title`;
  const subId = `post-${post.id}-dish`;

  /** Every photo runs full width — see the header note. */
  /* A meal's collage holds only the plates that have a photo; the rest are
     rows under the words. A tile with no photo is a big pale block with a small
     label on it, and a meal with none at all read as an empty card, as if the
     post had never reached the feed (Bjlars, 2026-12-23). */
  const plates = isMeal ? collagePlatesFor(post) : [];
  const photoPlates = plates.filter((p) => p.media.some((m) => m.type === "image"));
  const barePlates = plates.filter((p) => !photoPlates.includes(p));
  const plateHref = (p: CollagePlate) => {
    const id = restaurantIdFor(post);
    if (!id) return undefined;
    return p.dishId ? `/m/restaurant/${id}?dish=${p.dishId}` : `/m/restaurant/${id}`;
  };
  const showsHero = isMeal ? photoPlates.length > 0 : post.media.length > 0;

  // Reads either vocabulary the `vibe` column has held — "Lively", or "Food"
  // written back out as "Best at food".
  const roomChip = post.vibe ? vibeChip(post.vibe) : null;

  /* The byline: handle, time, distance, and nothing else. Every part is a
     machine value, so all of it is mono (DESIGN.md's type split), and
     `locationLabel` stands in for a distance nobody has measured — see the
     `distance` prop.
   *
   * Three parts is not a stylistic limit, it is the width.
   * "@samwhitaker · 5d ago · 6.2 miles away" already measures ~250px at 11px
   * mono, against 358px of card. A fourth segment, or a chip parked at the end
   * of the row, truncates the distance off every card in the feed — which is
   * how the price and the points badge lost their place here. The row was
   * ~254px back when a thumbnail took the left of it, so it has more room now,
   * not a reason to refill it. */
  const bylineTail = [relativeTime(post.createdAt)];

  const authorHref = isOwner ? "/m/account" : `/m/u/${post.userId}?from=feed`;
  const authorLabel = isOwner ? "View your profile" : `View ${post.authorName}'s profile`;

  return (
    <article
      /* Headline first, then the subject line — the order they are read in, and
         the reverse of the pair this used to name, since what the person said
         now leads the card. */
      aria-labelledby={lineDish || lineRestaurant ? `${titleId} ${subId}` : titleId}
      onClick={doubleTap.onClick}
      /*
       * touch-manipulation: the second tap of a double-tap must not become a
       * zoom on iOS — see useDoubleTap. relative: anchors the pop when the
       * post has no photo to centre it on.
       *
       * No `overflow-hidden` here, and that absence is load-bearing — it is
       * the whole of the "Report post" bug, so please read this before adding
       * it back.
       *
       * The clip was doing one job: rounding the top of the hero photo, the
       * only full-bleed child the card has. What it was *also* doing was
       * clipping the options menu, which lives at the bottom of the card and
       * is roughly 150px tall against the ~16px of padding below it. Overflow
       * clips an absolutely positioned descendant whenever it sits above that
       * descendant's containing block, and this element does — and a clip is
       * applied before paint order is consulted, so the menu's `z-20` was
       * faithfully painting a box already cut to a sliver. That sliver ended
       * where the next card's photo began, which is why it read as "behind
       * the photo". The photo is innocent: neither the hero wrapper nor
       * `PostMediaCarousel` sets a z-index, and `position: relative` alone is
       * not a stacking context.
       *
       * The clip now lives on the hero wrapper below, which is the only child
       * that needs it. See `dropUp` for the second half of this bug — with the
       * clip gone the menu escaped the card and ran off the bottom of the
       * screen instead, so the direction it opens is measured per tap.
       */
      className={`relative touch-manipulation bg-white ${bleed || underBar ? "rounded-b-2xl" : "rounded-2xl"} ${
        underBar ? `pm-under-bar ${underBar === "short" ? "pm-under-bar-short" : ""}` : ""
      }`}
    >
      {!showsHero && <DoubleTapPop kind={popKind} popKey={doubleTap.popKey} />}
      {/*
        The hero runs flush to the card edge rather than inset the 10px
        DESIGN.md asks for, matching `PhoneRestaurantCard` and for the reason
        stated there: at 358px of card width the inset reads as a mount around a
        picture. Nothing is overlaid on it but the price — the handle that used
        to sit in the top-left has moved down into the byline, where the new
        hierarchy puts the author.
       *
        `overflow-hidden rounded-t-2xl` sits here rather than on the article
        because the photo is the only thing in the card that runs to the edge
        and therefore the only thing that needs the corners cut. Clipping at
        this level rounds exactly the same pixels the card-level clip used to,
        and costs the options menu nothing — see the long note on the article.
      */}
      {showsHero && (
        <div
          data-feed-hero=""
          className={`relative overflow-hidden ${bleed || underBar ? "" : "rounded-t-2xl"} ${
            underBar && isMeal ? "pm-under-meal" : ""
          }`}
        >
          {/* A meal prints each dish's name along its tiles, where the bar would
              cover the top ones. So the collage starts below the bar and a soft
              copy of its main photo fills the space behind it. */}
          {underBar && isMeal && mealPhoto && (
            <div aria-hidden="true" className="pm-under-meal-photo">
              <ShimmerImage src={mealPhoto} alt="" loading="eager" draggable={false} sizes="340px" className="object-cover" />
            </div>
          )}
          {isMeal ? (
            <MealCollage
              plates={photoPlates}
              restaurant={post.restaurant}
              hrefFor={plateHref}
              lazy={lazyMedia}
            />
          ) : (
            <PostMediaCarousel
              media={post.media}
              dishName={post.dishName}
              restaurant={post.restaurant}
              lazy={lazyMedia}
              countClass={
                bleed
                  ? "z-20 top-[calc(env(safe-area-inset-top)+3.5rem)]"
                  : underBar
                    ? "z-20 top-[calc(var(--pm-under)+1rem)]"
                    : undefined
              }
            />
          )}
          <DoubleTapPop kind={popKind} popKey={doubleTap.popKey} />
          {/* Poster overlay, top-left. Containers are pointer-events-none so the
              photo keeps its taps; only the link takes them. The carousel's
              slide counter is top-right, so the two never meet. */}
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 z-10 ${
              underBar
                ? isMeal
                  ? "mt-[var(--pm-under)] h-[90px]"
                  : "h-[calc(var(--pm-under)+90px)]"
                : !bleed
                ? "h-[90px]"
                : isMeal
                  ? "h-[calc(5.5rem+env(safe-area-inset-top))]"
                  : "h-[calc(9.5rem+env(safe-area-inset-top))]"
            }`}
            style={{
              background:
                underBar && !isMeal
                  ? "linear-gradient(rgba(0,0,0,0) calc(100% - 150px), rgba(0,0,0,.45) calc(100% - 62px), rgba(0,0,0,0))"
                  : "linear-gradient(rgba(0,0,0,.55), rgba(0,0,0,0))",
            }}
          />
          <div
            className={`pointer-events-none absolute right-16 z-10 flex ${
              underBar
                ? "left-3 top-[calc(var(--pm-under)+0.875rem)]"
                : !bleed
                ? "left-3 top-3"
                : isMeal
                  ? /* Beside Back, not under it: a meal's top tiles are short, and
                       the row below would land on the first dish's name. */
                    "left-[5.75rem] top-[calc(env(safe-area-inset-top)+0.25rem)]"
                  : "left-4 top-[calc(env(safe-area-inset-top)+3rem)]"
            }`}
          >
            <Link
              href={authorHref}
              aria-label={authorLabel}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto flex min-w-0 max-w-full items-center gap-[9px] rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              <PhoneFeedAuthorAvatar
                name={post.authorName}
                avatarUrl={post.authorAvatarUrl}
                points={post.authorPoints}
              />
              <span className="flex min-w-0 flex-col leading-[1.15]">
                <span className="flex min-w-0 items-center gap-1 text-[14px] font-bold text-white [text-shadow:0_1px_3px_rgba(0,0,0,.4)]">
                  <span className="truncate">{post.authorName}</span>
                  <VerifiedBadge userId={post.userId} />
                </span>
                <span className="text-[11.5px] text-white/[.88] [text-shadow:0_1px_2px_rgba(0,0,0,.4)]">
                  {relativeTime(post.createdAt)}
                </span>
              </span>
            </Link>
          </div>
        </div>
      )}

      {/*
        The text block, under the photo when there is one and alone when there
        isn't. It is one column at full card width — the thumbnail that used to
        take the left of this row is gone (header note) and nothing replaced it.
       *
        Where the *number* sits inside that column is worth writing down,
        because two other arrangements were tried and both failed for reasons
        that are easy to re-derive wrongly.
       *
        This used to be a three-column row — thumb, text, number — with the
        number pinned to the top right. That was correct while the top of the
        text column held a restaurant's *name*: a name is short, and the number
        beside it made a column a screenful could be read straight down. It
        stopped being correct the moment that slot held a sentence. Measured on
        a 390px handset: a card with no thumbnail gave its text 229px, a
        thumbnailed one gave the same text 123px — about eleven characters a
        line, so the three-line preview showed twenty-odd characters of someone's
        review before "Show more".
       *
        Floating the number so the text wraps around it does not work, and the
        reason is worth stating so it is not tried a third time: the headline
        has to be clamped, every way of clamping a box sets `overflow` or
        `display: -webkit-box`, and both make the box a formatting-context root
        — which is precisely a box that *avoids* floats instead of flowing
        around them. The clamped headline was still 123px wide with the floats
        in place.
       *
        So the number moved down one row instead, onto the subject line, and the
        headline gets the whole column. The cost is that the number's distance
        from the top of the card now varies with how long the review is, which
        is a real loss against the old straight-down read — paid because a feed
        of opinions has to make the opinion legible first, and because a 38px
        orange numeral is not hard to find.
      */}
      <div className={`px-4 ${showsHero ? "pt-3" : "pt-4"}`}>
        <div className="min-w-0">
          {/* What the person said, and it is the headline now, across the whole
              column — see the note on the row above for why the number is no
              longer beside it.
           *
              Sans, not Fraunces: this slot held the restaurant's name and a
              name is a proper noun, but a review is prose, and DESIGN.md splits
              the voices by who wrote the text rather than by which slot it
              lands in. It is the one thing on this card that is not a name or a
              number.
           *
              16px semibold, not the web card's 22: at 22px a three-line clamp
              spends ~130px of card height before the plate is named, on a card
              that has already spent a 16:9 photo getting here. The weight is
              what makes this the headline at this size, not the scale. */}
          <h3
            id={titleId}
            ref={words ? reviewRef : undefined}
            className={`text-[16px] font-semibold leading-snug text-zinc-900 ${
              expanded ? "" : "line-clamp-3"
            }`}
          >
            {headline}
          </h3>

          {words && (clamped || expanded) && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="min-h-11 text-xs font-medium text-zinc-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              {expanded ? "Show less" : "Show more"}
            </button>
          )}

          {barePlates.length > 0 && (
            <ul className="mt-1" aria-label={showsHero ? "Also in this meal" : "Plates in this meal"}>
              {barePlates.map((p) => {
                const href = plateHref(p);
                const name = p.dishName ?? "A plate";
                return (
                  <li key={p.id} className="flex min-h-11 items-center gap-3">
                    <span className="min-w-0 flex-1 leading-snug">
                      {href ? (
                        <Link
                          href={href}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded-sm font-display text-[15px] font-semibold text-pm-orange-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
                        >
                          {name}
                        </Link>
                      ) : (
                        <span className="font-display text-[15px] font-semibold text-pm-orange-text">{name}</span>
                      )}
                      {/* A menu with no price stores a bare dash. */}
                      {p.price && /\d/.test(p.price) && (
                        <span className="font-mono text-[12px] tabular-nums text-zinc-500"> · {p.price}</span>
                      )}
                    </span>
                    {p.rating != null && (
                      <span className="shrink-0 font-mono text-[24px] font-bold leading-none tabular-nums text-pm-orange">
                        {Math.round(p.rating)}%
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* The plate and the number, on one row: what it was, where it was,
              and what it scored. The subject line takes whatever the verdict
              leaves — `min-w-0` so a long restaurant name wraps inside it
              instead of pushing the number off the card. */}
          <div className={`flex items-start justify-between gap-2.5 ${words ? "mt-1" : "mt-0.5"}`}>
            <div className="min-w-0 flex-1">
              {/* The subject line: the dish in the accent, then the restaurant.
               *
                  Both are links — the dish opens its sheet on the restaurant's
                  screen, the place opens the screen itself — and they wear
                  different clothes on purpose. The split is DESIGN.md's own: a
                  name used as a *title* sets in Fraunces, a name used as a
                  *compact reference to a record* sets in mono. The dish is this
                  post's title; the restaurant is a record it points at.
               *
                  The word "at", never an `@`. In this app an `@` means a person
                  and nothing else — it is how the byline one row down names one.
               *
                  Two lines, dish then place. Run together as "dish at place"
                  they wrapped mid-name at this width. The price closes the
                  place line, never the RATING line: "RATING $14.99" read as
                  one value. */}
              {(lineDish || lineRestaurant) && (
                <p id={subId} className="leading-snug">
                  {lineDish && (
                    <DishRef
                      post={post}
                      className="font-display text-[15px] font-semibold text-pm-orange-text"
                    />
                  )}
                  {lineDish && lineRestaurant && (
                    <>
                      <span className="sr-only"> at </span>
                      <br />
                    </>
                  )}
                  {lineRestaurant && (
                    <RestaurantRef
                      post={post}
                      className="font-mono text-[12px] font-medium text-zinc-500"
                    />
                  )}
                  {lineRestaurant && machineTail.length > 0 && (
                    <span className="font-mono text-[12px] tabular-nums text-zinc-500">
                      {" · "}
                      {machineTail.join(" · ")}
                    </span>
                  )}
                </p>
              )}
              {machineTail.length > 0 && !lineRestaurant && (
                <p className="font-mono text-[12px] tabular-nums text-zinc-500">
                  {machineTail.join(" · ")}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-start gap-1.5">
            {/* Trending rides with the verdict rather than at the end of the
                byline: parked there it cost ~66px of a 254px row and truncated
                the distance off the three hottest plates in the feed.
             *
             * Glyph only, no "HOT" — the word cost another 46px of a column
             * that has little to spare. The label is still announced, it just
             * isn't drawn. */}
            {trending && (
              <span
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-pm-grey-tint text-pm-orange-text"
                title="Trending right now"
              >
                <FlameIcon className="h-3 w-3" />
                <span className="sr-only">Trending right now</span>
              </span>
            )}

            {/* The verdict, alone in its column. The price sits with the place
                on the left on every card, photo or not, so it has one home. */}
            <div className="flex shrink-0 flex-col items-end">
              {/* Flat rust rather than the composer meter's heat gradient the
                  web card wears: this is squarely the "large/bold numeral"
                  case --pm-orange is for, and one card in a scanned column
                  reading grey-brown because it scored 38 breaks the column.
               *
               * 38px, double what it was. At the old 19px it read as one more
               * machine value in a stack of them; the number *is* the post's verdict, so it now
               * outweighs everything else in the row. The RATING label under
               * it answers "percent of what". */}
              {post.rating !== undefined && post.ratingKind === "dish" && !isMeal && (
                <>
                  {/* Flat rust below the ramp's floor, gradient above it. The
                      original objection to the web card's heat gradient down
                      here still stands and is why the floor matters: a column
                      of cards where one reads grey-brown because it scored 38
                      breaks the column. Nothing below 85 is painted any
                      differently than before — only the top of the scale opens
                      up, and it opens further the higher the number goes. */}
                  <span
                    data-heat={heatFor(post.rating)}
                    style={{ "--heat": heatRamp(post.rating) } as CSSProperties}
                    className={`font-mono text-[38px] font-bold leading-none tabular-nums ${
                      post.rating > HEAT_RAMP_FLOOR
                        ? `pct-heat ${isPerfect(post.rating) ? "pct-shine" : ""}`
                        : "text-pm-orange"
                    }`}
                  >
                    {post.rating}%
                  </span>
                  <span className="mono-label mt-0.5 text-pm-orange-text">Rating</span>
                </>
              )}
              {/* Pre-retirement restaurant reviews still render as the stars
                  they were entered as — never converted to a percent
                  (CLAUDE.md). */}
              {post.rating !== undefined && post.ratingKind === "restaurant" && (
                <span className="flex items-center gap-1.5">
                  <StarRating rating={post.rating} className="h-3.5 w-3.5" />
                  <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900">
                    {post.rating}/5
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>

          {/* The byline owns its whole row, below the subject line rather than
              beside it. Nothing is allowed to sit next to it — see `bylineTail`,
              which has three machine values to spend ~220px on and needs all of
              it. Sharing the subject line's column left it ~138px and truncated
              the distance off every card, which is the exact failure that
              comment was written about. */}
          {!showsHero && (
            <p className="mt-1 truncate font-mono text-[11px] tabular-nums text-zinc-500">
              <Link
                href={authorHref}
                aria-label={authorLabel}
                /* Semibold and darker than the rest of the byline: the handle
                   is who is talking, and it was reading as quietly as the
                   timestamp beside it. */
                className="rounded-sm font-semibold text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
              >
                @{handleFor(post.authorName)}
              </Link>
              <VerifiedBadge userId={post.userId} className="ml-0.5" />
              {bylineTail.length > 0 && ` · ${bylineTail.join(" · ")}`}
            </p>
          )}
        </div>
      </div>

      {/* The verdict on the left, everything you can do about it on the right.
          PostActions owns that split; the options menu is added on the end of
          it rather than kept on a line of its own. */}
      <div className="flex items-center gap-1 px-4 pb-0.5 pt-0">
        <div className="min-w-0 flex-1">
          {props.surface === "discover" ? (
            <PostActions
              surface="discover"
              upvoteCount={post.upvoteCount}
              downvoteCount={post.downvoteCount}
              myVote={post.upvotedByMe ? "up" : post.downvotedByMe ? "down" : null}
              commentCount={post.comments.length}
              saved={saved}
              canInteract={!!currentUserId}
              pointsToast={
                reactPoints ? `+${reactPoints} point${reactPoints === 1 ? "" : "s"}` : null
              }
              onVote={(direction) => onVote?.(post.id, direction)}
              onComment={() => onOpenComments(post.id)}
              onSave={() => onSave(post.id)}
              onShare={() => onShare(post)}
              onRequireSignIn={onRequireSignIn}
            />
          ) : (
            <PostActions
              surface="friends"
              hearted={post.heartedByMe}
              commentCount={post.comments.length}
              saved={saved}
              canInteract={!!currentUserId}
              pointsToast={null}
              onReact={() => onReact?.(post.id)}
              onComment={() => onOpenComments(post.id)}
              onSave={() => onSave(post.id)}
              onShare={() => onShare(post)}
              onRequireSignIn={onRequireSignIn}
            />
          )}
        </div>

        {/* Calvin-only: sends this post's dish (or the restaurant) to one of his groups. Renders nothing for anyone else. */}
        <SendToGroupButton restaurantId={restaurantIdFor(post)} dishId={post.dishId} dishName={post.dishName} />

        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={(e) => {
              /* Measured off the trigger rather than the menu, because the
                 menu does not exist yet when this runs. 270px is the three
                 44px items, the box's own padding, and the tab bar with its +
                 that the last item would otherwise slide under. */
              if (!menuOpen) {
                const below = window.innerHeight - e.currentTarget.getBoundingClientRect().bottom;
                setDropUp(below < (admin ? 314 : 270));
              }
              setAdminConfirm(false);
              setMenuOpen((o) => !o);
            }}
            aria-label="Post options"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="flex h-11 w-11 items-center justify-center rounded-full text-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
          >
            <MoreIcon className="h-4 w-4" />
          </button>
          {menuOpen && (
            <div
              role="menu"
              /* Glass (phone.css, "Glass sheets, menus and docks"), so it reads
                 over a photo and over the white card alike.

                 This menu hangs well past the bottom of the card, over the
                 cards after it in the feed, and it is allowed to: the article
                 deliberately does not clip (long note up there), and nothing
                 between this box and the feed column opens a stacking context,
                 so `z-20` genuinely outranks the later siblings. It stays
                 *under* the sticky bar's `z-30` and the nav's `z-40`, which is
                 correct — a menu should never cover the app's chrome, and it
                 never has to, because it opens away from whichever edge is
                 closest (see `dropUp`). */
              className={`pm-glass pm-glass-menu absolute right-0 z-20 w-[212px] ${
                dropUp ? "bottom-full mb-1.5" : "top-full mt-1.5"
              }`}
            >
              {isOwner ? (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setStatus("deleted");
                    onDelete(post.id);
                  }}
                  className={`${MENU_ITEM} ${MENU_RED}`}
                >
                  Delete post
                </button>
              ) : (
                <>
                  <button
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setStatus("hidden");
                    }}
                    className={`${MENU_ITEM} text-[#17140f]`}
                  >
                    <EyeOffIcon className="h-4 w-4 shrink-0" />
                    Hide this post
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      /* Opens the reason sheet. This used to set "reported"
                         straight away, which showed the thank-you tombstone
                         without filing anything anywhere. */
                      setReporting(true);
                    }}
                    className={`${MENU_ITEM} ${MENU_RED}`}
                  >
                    <FlagIcon className="h-4 w-4 shrink-0" />
                    Report post
                  </button>
                  <button
                    role="menuitem"
                    disabled={blocking}
                    onClick={() => {
                      setMenuOpen(false);
                      void handleBlock();
                    }}
                    className={`${MENU_ITEM} ${MENU_RED} disabled:opacity-50`}
                  >
                    <CloseIcon className="h-4 w-4 shrink-0" />
                    <span className="truncate">Block {handleFor(post.authorName)}</span>
                  </button>
                  {admin && (
                    /* Admin only (lib/adminGate.ts). Two taps, because
                       this is someone else's post and it is not undoable. */
                    <button
                      role="menuitem"
                      onClick={() => {
                        if (!adminConfirm) {
                          setAdminConfirm(true);
                          return;
                        }
                        setMenuOpen(false);
                        setStatus("deleted");
                        onDelete(post.id);
                      }}
                      className={`${MENU_ITEM} ${MENU_RED}`}
                    >
                      {adminConfirm ? "Delete for good" : "Delete post (admin)"}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* The best-at chip, and nothing else — the web card's rule, same
          reason. See the note there and in data/reviewScales.ts. */}
      {roomChip && (
        <div className="px-4 pb-4">
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            <li className="flex items-center gap-1 rounded-full bg-pm-grey-tint px-2.5 py-1 text-[11px] font-medium text-pm-grey-text">
              {roomChip.emoji && <span aria-hidden="true">{roomChip.emoji}</span>}
              {roomChip.text}
            </li>
          </ul>
        </div>
      )}

      {/* Nothing below the action row on a bare post, so the card closes there
          — the chip block owns its own bottom padding and this only replaces
          it when that block isn't rendered. */}
      {!roomChip && <div className="pb-3" />}

      {/* The reason sheet. Only a 200 from the route flips the card to its
          "reported" tombstone — a failed send leaves the card alone and the
          sheet shows the error, so the app never claims a report it did not
          file. */}
      {reporting && (
        <ReportSheet
          postId={post.id}
          onClose={() => setReporting(false)}
          onReported={() => {
            setReporting(false);
            setStatus("reported");
          }}
        />
      )}
    </article>
  );
}
