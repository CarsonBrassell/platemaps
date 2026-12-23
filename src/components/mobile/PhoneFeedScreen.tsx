"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { GLASS_BARS } from "@/lib/forMeGate";
import { usePostFeed } from "@/components/feed/usePostFeed";
import { CommentsScreen } from "@/components/feed/CommentsScreen";
import { FeedSkeleton } from "@/components/feed/FeedSkeleton";
import { OfflineBanner, EndOfFeed } from "@/components/feed/EmptyFeedState";
import { FeedLoadMore } from "@/components/feed/FeedLoadMore";
import { UtensilsIcon, CompassIcon, WifiOffIcon, PlusIcon, CloseIcon } from "@/components/icons";
import type { FeedTab, Post } from "@/components/feed/types";
import { FeedSortSwitch, FeedSortWords } from "@/components/feed/FeedSortSwitch";
import { NearbyChip } from "@/components/feed/NearbyChip";
import { NearbyFeedGate } from "@/components/feed/NearbyFeedGate";
import { FEED_SORT_DEFAULT, type FeedSort } from "@/lib/feedSort";
import { useNearby, milesBetween, NEARBY_RADIUS_MI } from "@/lib/nearby";
import { formatMiles } from "@/lib/geo";
import { havasuLast, isHavasu } from "@/lib/havasu";
import { useQueryParams } from "@/lib/queryString";
/* Just the colour string — mapStyle declares no side effects and MapLibre
   itself is only a type import there, so this does not drag the map into the
   eager bundle that PhoneFeedMapPanel's dynamic import exists to avoid. */
import { MAP_GROUND } from "@/lib/mapStyle";
import { announceAward, closePostFlash, takeLanding } from "@/lib/postCelebration";
import { usePostCelebrating } from "@/lib/flavorFlash";
import { PhoneFeedHeader } from "./PhoneFeedHeader";
import { useRegion } from "@/lib/region";
import { RegionPicker, RegionChip, ColoradoStarting } from "./RegionPicker";
import { TicketButton } from "./freefood/TicketButton";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { PhoneFeedSearch, SearchGlyph } from "./PhoneFeedSearch";
import { PhoneFeedTabs } from "./PhoneFeedTabs";
import { PhoneStickyBar } from "./PhoneStickyBar";
import { PhoneFeedPostCard, heroPhotoFor } from "./PhoneFeedPostCard";
import { PhoneFeedMapPanel } from "./PhoneFeedMapPanel";
import { PhonePullToRefresh } from "./PhonePullToRefresh";
import { PhoneClockFade } from "./PhoneClockFade";
import { useTabDirection } from "@/lib/tabMotion";
import { useFlip } from "@/lib/useFlip";

/**
 * The feed, phone version.
 *
 * The data layer is the web feed's, unchanged and unforked: the same
 * `/api/posts/discover` and `/api/posts/friends` routes behind the same
 * `usePostFeed` hook, so optimistic voting, hearts, saves, comments, deletes
 * and the three-state vote arithmetic all live in exactly one place. If this
 * screen and `/feed` ever disagree about what an upvote does, the bug is that
 * someone forked the hook.
 *
 * What is phone-shaped is above the cards, and it is three decisions:
 *
 * - **The map is a tab, and it is the only screen here that does not scroll.**
 *   The three tabs are the web's three. On that tab the map takes the entire
 *   frame — top edge to bottom edge, behind the floating nav — instead of
 *   standing at the web's fixed 540px, and every control that would have sat
 *   above it floats on it instead: the tabs top-left, the source switch
 *   bottom-left, search bottom-right. There are two layouts in the return
 *   below for exactly this reason; see the note on the map branch, and
 *   PhoneFeedMapPanel for how the height reaches a component whose container is
 *   `h-[540px]`.
 * - **No saved view.** The web feed reaches it through `?view=saved`, which is
 *   a leftover from the archived side rail; on the phone the profile tab is the
 *   obvious home for it and the nav already points there.
 * - **No leaderboard.** The web feed does not render one either — its `<aside>`
 *   was removed and `Leaderboard.tsx` currently has no importer — so there is
 *   nothing here to compress into an entry point. Adding one would be inventing
 *   a surface the product doesn't have, and it would have to link to an /m
 *   screen that doesn't exist.
 *
 * Signed out mirrors `/feed` exactly: no wall. Discover renders for everybody
 * (`getDiscoverFeed` takes a null viewer), the friend feed returns an empty
 * list rather than an error, every action prompts to sign in instead of being
 * disabled, and the sign-in doorway is /m/account.
 */
/**
 * Cards whose photos load the moment the feed arrives: the one on screen and
 * the one a first flick reaches. Every card after that waits until it nears
 * the screen. A page is 30 cards, and loading all 30 lead photos at once is
 * what made a cold open slow — the visible photo queued behind 29 others.
 */
const EAGER_CARDS = 2;

export function PhoneFeedScreen() {
  const { account, isSignedIn } = useAuth();
  /* The see-through bars (lib/forMeGate.ts, phone.css "Glass bars"). */
  const glass = GLASS_BARS;
  const [searchOpen, setSearchOpen] = useState(false);
  /* Notifications open over the map: a cream screen, so the clock goes dark again. */
  const [bellOpen, setBellOpen] = useState(false);

  /* The feed is the launch view, matching `/feed` — see PhoneFeedTabs for the
     order and for what the map costs a visitor who never opens it. Everything
     downstream already handles every tab; the only thing this line changes is
     which one you land on. */
  const [tab, setTab] = useState<FeedTab>("discover");
  /* Slide-in class for the incoming tab's content; empty until the tab changes. */
  const tabMotion = useTabDirection(tab);


  /*
   * The plate this screen was just navigated to celebrate, if it was.
   *
   * Claimed once on mount the same way the composer claims handed-off photos,
   * and for the same lifetime — a reload is an ordinary visit to the feed, not
   * a second victory lap. Null on every normal arrival.
   */
  const [landing] = useState(takeLanding);

  /* Discover's ordering — its own state for the same reason `mapSource` below
     has its own: leaving the feed for another tab and coming back must not
     silently reset how you had it sorted.

     Arriving from the composer forces New for one reason: Trending ranks on
     engagement over a time decay, and a plate posted four seconds ago has no
     engagement, so it lands high but not reliably first. New is
     `created_at DESC`, which makes "your post is the top card" a fact rather
     than a hope — and the top card is the one that renders full width. */
  const [sort, setSort] = useState<FeedSort>(landing ? "new" : FEED_SORT_DEFAULT);
  /* The one hook allowed to raise the location prompt — see its header
     comment. Read here, not inside FeedSortSwitch, because the tap that
     should raise the prompt is "switch on Nearby", a decision this screen
     owns rather than a thing the segmented control should know how to do. */
  /* Asks for the reader's position once per tab session, so each post card can
     print how far the restaurant is from them. Without it the card says nothing. */
  const nearby = useNearby({ askOnLoad: true, askEveryone: true });
  /* Which state's feed: a saved choice, else the nearer state to the fix, else
     (location refused, nothing saved) ask once. See lib/region.ts. */
  const place = useRegion(nearby);
  /* The Nearby filter's own on/off — deliberately not part of `sort` and
     deliberately not in the URL (see NearbyChip's header comment): it's a
     per-visit narrowing, not a shareable view, and switching New/Trending
     while it's on must leave it on rather than resetting it. */
  const [nearbyOn, setNearbyOn] = useState(false);
  const handleNearbyToggle = useCallback(() => {
    setNearbyOn((on) => {
      const next = !on;
      if (next && nearby.state !== "ready") nearby.request();
      return next;
    });
  }, [nearby]);
  const [reloadKey, setReloadKey] = useState(0);
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);
  /* Set by the search FAB on the card tabs — see PhoneFeedSearch's onSearch.
     A restaurant name, not a query object: this narrows the list already on
     screen rather than asking the server a new question, so it clears the
     moment the term does. */
  const [restaurantFilter, setRestaurantFilter] = useState("");
  /* Which feed backs the map's bubbles — its own switch, independent of `tab`,
     so leaving the map for another feed and coming back doesn't reset which one
     you had picked. Lives here rather than in the panel because it also decides
     which endpoint the screen reads. */
  const [mapSource, setMapSource] = useState<"discover" | "friends">("discover");

  /* The post a map bubble asked to open, once it is on screen. Cleared after a
     beat — see the effect below. */
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const postRefs = useRef<Record<string, HTMLDivElement | null>>({});

  /* Two genuinely different queries, not one list sliced client-side: Discover
     is server-ranked and photo-gated, the friend feed is an audience filter
     with no ranking at all. The map draws whichever of the two its own switch
     points at, which is the same rule `/feed` follows.

     The sort rides only the Discover tab. The map reads the same endpoint but
     is not a list you scroll, so re-ranking its bubbles under a control it
     doesn't show would change what's on screen for no visible reason. */
  /* With a search term set, the list comes from the server search route —
     every post, ranked — scoped to the tab you are on (same as /feed). */
  const searchTerm = restaurantFilter.trim();
  const searching = searchTerm.length > 0 && tab !== "map";
  /* Only Discover search carries the sort (the switch shows only there). */
  const searchUrl = (next: FeedSort) =>
    `/api/posts/search?scope=${tab === "friends" ? "friends" : "discover"}&q=${encodeURIComponent(searchTerm)}${tab === "friends" ? "" : `&sort=${next}`}`;
  const endpoint = searching
    ? searchUrl(sort)
    : tab === "friends" || (tab === "map" && mapSource === "friends")
      ? "/api/posts/friends"
      : tab === "discover"
        ? `/api/posts/discover?sort=${sort}`
        : "/api/posts/discover";

  const {
    posts,
    loadError,
    offline,
    banner,
    setBanner,
    reactPoints,
    commentReactPoints,
    vote: handleVote,
    heart: handleHeart,
    save: handleSave,
    comment: handleComment,
    voteComment: handleVoteComment,
    remove: handleDelete,
    share: handleShare,
    refresh: reloadFeed,
    hasMore,
    loadingMore,
    loadMore,
  } = usePostFeed({
    endpoint,
    reloadKey,
    // Only Discover with the Nearby filter on ever carries a position, and
    // only once one has been fixed — see NearbyFeedGate for what covers the
    // gap before that.
    coords:
      tab === "discover" && nearbyOn && nearby.state === "ready"
        ? nearby.coords
        : null,
  });

  /* The flame is a Discover-only signal. Friends is explicitly not an
     engagement-ranked feed, so flaming a card there would contradict the
     surface it is shown on. Net score, the same number the card prints — a
     plate with 12 ups and 11 downs is an argument, not a hot plate. */
  const trendingIds = useMemo(() => {
    if (!posts || tab !== "discover") return new Set<string>();
    const net = (p: Post) => p.upvoteCount - p.downvoteCount;
    return new Set(
      [...posts]
        .filter((p) => net(p) >= 3)
        .sort((a, b) => net(b) - net(a))
        .slice(0, 3)
        .map((p) => p.id),
    );
  }, [posts, tab]);


  const activePost = commentsPostId
    ? (posts?.find((p) => p.id === commentsPostId) ?? null)
    : null;

  /* `?post=<id>` is where a tapped push notification lands (lib/notify.ts):
     "someone commented on your plate" opens that plate's comments. Once, when
     the post is in the loaded list — the web feed's `?post=` highlight has
     the same reach and the same limit, and a post outside the window or the
     first page is left to the feed rather than fetched on its own. */
  const linkedPostId = useQueryParams().get("post");
  const openedFromUrl = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedPostId || !posts || openedFromUrl.current === linkedPostId) return;
    if (!posts.some((p) => p.id === linkedPostId)) return;
    openedFromUrl.current = linkedPostId;
    // Same shape as /feed's ?post= effect: the URL is the external system
    // being synchronised, and the ref above makes this fire once per id.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCommentsPostId(linkedPostId);
  }, [linkedPostId, posts]);

  /* Filters the loaded list in place rather than re-querying: the point is to
     let someone see every post about one restaurant instead of one, not to
     ask the server a different question. Matches `dishName` too — "what has
     everyone said about the carbonara" is the same kind of search. */
  const visiblePosts = useMemo(() => {
    if (!posts) return posts;
    // Server ordering already puts Havasu last; re-applied so an optimistic
    // insert or a merged page can never leave one above a San Diego post.
    // Search results keep the ranked order otherwise (stable partition).
    return havasuLast(posts, isHavasu);
  }, [posts]);

  /* Cards FLIP to their new places when the sort changes — see useFlip. The
     old list stays up (inert) while the new order loads, in place of a skeleton. */
  const { containerRef: flipRef, begin: beginSortFlip, held: flipHeld } = useFlip({ posts, shown: visiblePosts ?? [], endpoint });
  const handleSortChange = useCallback(
    (next: FeedSort) => {
      beginSortFlip(searching ? searchUrl(next) : `/api/posts/discover?sort=${next}`);
      setSort(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [beginSortFlip, searching, tab, searchTerm],
  );
  const listPosts = posts === null ? flipHeld : visiblePosts;

  /*
   * Which card gets spat onto the feed — derived, never stored.
   *
   * State would need an effect to set it and a timer to clear it; this needs
   * neither. The class appears on the render where the post first shows up,
   * the animation runs once (re-rendering with the same class does not restart
   * it), and `backwards` fill means it leaves no transform behind afterwards.
   */
  const slamId =
    landing && posts?.some((p) => p.id === landing.postId) ? landing.postId : null;

  /*
   * The slam has to wait for the curtain, not for the data.
   *
   * `slamId` goes non-null the moment the fetch comes back — often ~500ms in —
   * but the flash holds a floor of EAT_TOTAL_MS + 90 (3.59s) so the meal can
   * finish. Applying the classes on the data meant post-spit (0.9s) and
   * post-impact (0.34s at a 0.45s delay) both ran to completion under the white
   * screen and were long over by the time it lifted: the bite played, then the
   * plate was simply *there*. Gating on the flash being down is what makes the
   * landing something you actually watch.
   *
   * Kept separate from `slamId` rather than folded into it because the award
   * announcement below keys off the data arriving, and should not be delayed
   * by a curtain PhonePointsFly already waits on itself.
   */
  const flashOpen = usePostCelebrating();
  const slammingId = slamId && !flashOpen ? slamId : null;

  /*
   * Drop the curtain once the feed has an answer — any answer.
   *
   * Not "once the post is found": if it never comes back (a filter, a block, a
   * failed load) the flash still has to come down, and dropping someone on a
   * feed that is merely missing their post beats holding them behind a white
   * screen. `closePostFlash` enforces its own minimum on-screen time, so this
   * firing immediately on a warm cache does not cut the celebration short, and
   * the store's ceiling covers a load that never finishes at all.
   */
  useEffect(() => {
    if (!landing || posts === null) return;
    closePostFlash();
  }, [landing, posts]);

  /* The points confirmation, which the phone flow has never actually shown —
     the composer wrote `earned` into a URL `/m/feed` does not read.
     Announcing rather than bannering: `PhonePointsFly` flies the award into
     the header's chip and the chip counts up, which says the same thing in the
     place the number actually lives. A banner as well would be the same
     sentence twice. Fired once per landing. */
  const awardShown = useRef(false);
  useEffect(() => {
    if (!landing || !slamId || awardShown.current) return;
    awardShown.current = true;
    announceAward(landing.earned);
  }, [landing, slamId]);

  /**
   * A map bubble asking to open its post.
   *
   * On the web this is a `router.push("/feed?post=<id>")`, which lands on the
   * page you are already looking at and is read back out of the URL. Here the
   * destination screen *is* this one, so the same thing happens without a
   * navigation: leave the map for the list the bubble was drawn from, and mark
   * the card. Keeping it out of the URL also keeps this page free of
   * `useSearchParams` and the Suspense boundary that would come with it — the
   * same call `src/app/m/feed/page.tsx` documents.
   */
  const openPost = useCallback(
    (postId: string | null) => {
      setTab(mapSource);
      setHighlighted(postId);
    },
    [mapSource],
  );

  /* Scroll the marked card into view once the list it lives in has rendered,
     then let the ring fade off it. The `some()` guard is what makes this wait:
     switching from the map to the friend feed re-fetches, so the post the
     bubble named is not in `posts` on the first pass. */
  useEffect(() => {
    if (!highlighted || !posts?.some((p) => p.id === highlighted)) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scroll = setTimeout(() => {
      postRefs.current[highlighted]?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "center",
      });
    }, 150);
    const clear = setTimeout(() => setHighlighted(null), 3000);
    return () => {
      clearTimeout(scroll);
      clearTimeout(clear);
    };
  }, [highlighted, posts]);

  const showMap = tab === "map";
  /* Nearby with no fix yet has nothing to rank — the request hasn't answered,
     or hasn't been asked (denied/unsupported/failed). NearbyFeedGate covers
     every one of those in place of the skeleton/empty/list chain below; once
     `nearby.state` is "ready" this stops matching and that chain takes over
     same as any other sort. */
  const showNearbyGate = tab === "discover" && nearbyOn && nearby.state !== "ready";

  /* Glass only: when a photo is the first thing in the feed it runs to the top of
     the screen, behind the clock and the bar. Anything else at the top (a notice,
     a filter chip, a post without a photo) starts below the bar as before. */
  const firstPost = listPosts?.[0];
  const firstId = firstPost?.id;
  const [noticeOn, setNoticeOn] = useState<string | null>(null);
  const onFirstNotice = useCallback((up: boolean) => setNoticeOn(up && firstId ? firstId : null), [firstId]);
  const photoTop =
    glass && !offline && !showNearbyGate && !restaurantFilter && !!firstPost && noticeOn !== firstId && heroPhotoFor(firstPost) !== null;
  /* A new object each time the cards or the first card's notice change. */
  const clockWatch = useMemo(() => ({ listPosts, noticeOn }), [listPosts, noticeOn]);

  /*
   * Lock the document while the map is up, and hand the status bar the map's
   * colour.
   *
   * The map screen is exactly viewport-height, so there is nothing to scroll —
   * but iOS Safari rubber-bands the document anyway on a downward drag, and the
   * bounce pulls the cream page background up under a map that is meant to run
   * to the bottom edge. The class is what `phone.css` hangs `overflow: hidden`
   * and `overscroll-behavior: none` off.
   *
   * On <html> rather than <body> because Safari honours the property there;
   * removed on cleanup so leaving the map — by tab, by nav, or by unmount —
   * always gives the page its scroll back. Every exit runs the cleanup, so
   * there is no path that strands the app unscrollable.
   *
   * The theme colour is the second half, and it is about the web app someone
   * adds to their home screen. layout.tsx asks for
   * `statusBarStyle: "black-translucent"`, which hands the page the pixels
   * behind the status bar — but from iOS 15 the system may still paint that
   * area from `<meta name="theme-color">` instead of letting the page show
   * through, and this app's theme colour is the cream ground. That is a cream
   * band across the top of a screen that is meant to be all map. So the map
   * screen lends the meta the map's own ground while it is up, and hands the
   * cream back on the way out; if the status bar is genuinely transparent on a
   * given iOS version, the map is what shows through anyway and this costs
   * nothing.
   */
  useEffect(() => {
    if (!showMap) return;
    const root = document.documentElement;
    root.classList.add("pm-lock-scroll");
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    const previous = meta?.content ?? null;
    if (meta) meta.content = MAP_GROUND;
    return () => {
      root.classList.remove("pm-lock-scroll");
      if (meta && previous !== null) meta.content = previous;
    };
  }, [showMap]);

  /*
   * The map screen, and it is now the whole screen.
   *
   * The map used to start below the header, the tab row and the search row —
   * roughly 130 points of cream above a surface whose entire job is to be
   * looked at. It runs to the top edge instead, and the only chrome left is
   * floated on top of it: the feed tabs at the top, the source switch at the
   * bottom-left (PhoneFeedMapPanel owns that one) and search at the
   * bottom-right. The header goes with the cream — its title named a screen you
   * can now see, and its avatar duplicated the nav's Profile slot, which is
   * still one tap away at the bottom.
   *
   * `h-full` is the frame's own height, NOT the frame minus the nav: the map runs
   * behind the floating nav and is visible around it. The negative bottom
   * margin cancels `.pm-phone-content`'s `padding-bottom:
   * var(--phone-nav-space)`, which every scrolling screen needs (it is what
   * stops a last card hiding under the nav) and this one must undo, or the
   * reserved strip would push these 100dvh up by its own height and reintroduce
   * the gap. Cancelling it here rather than removing it from the shell keeps
   * the rule correct for the screens that depend on it.
   *
   * On the desktop frame that dvh is the 390px shell's own height (phone.css
   * sets it to 100dvh and clips), so this measures the frame, not the monitor.
   */
  if (place.needsChoice) return <RegionPicker onPick={place.choose} />;
  if (place.region === "co") {
    return (
      <>
        <RegionChip region={place.region} located={place.located} chosen={place.chosen} onChoose={place.choose} />
        <ColoradoStarting />
      </>
    );
  }

  if (showMap) {
    return (
      <>
        {/* The top inset is cancelled for the same reason as the bottom one,
            and it is the reason the map used to open with a band of cream
            above it on a real handset. `.pm-phone-content` spends
            `env(safe-area-inset-top)` on every /m screen so no header renders
            under the clock — right for a screen of text, wrong for a map,
            which should run to the physical edge and let the status bar float
            over the tiles the way every maps app does.

            It only reproduces in the native shell. In a browser and in the
            desktop phone frame the inset is 0, so the gap is invisible there
            and this looked correct until it was on a phone.

            Nothing ends up under the clock as a result: the MapLibre controls
            carry the same inset themselves further down this file, and the
            source switch is pinned to the bottom. */}
        <div className="relative h-full">
          {/* The map fills the frame. `inset-0` rather than a flex child now
              that nothing sits above it to take a share of the height. */}
          <div key="map" className={`absolute inset-0 ${tabMotion}`}>
            <PhoneFeedMapPanel
              posts={posts}
              source={mapSource}
              onSourceChange={setMapSource}
              isSignedIn={isSignedIn}
              onVote={handleVote}
              onHeart={handleHeart}
              onOpenPost={openPost}
              clockOnDark={!bellOpen}
            />
          </div>

          {/* What makes bare labels survive on the tiles. The night style is
              dark almost everywhere, but "almost" is the problem — a park, a
              lit arterial or a dense block of embers under the tab row would
              take the muted tab with it. A scrim is the cheap fix that costs
              the map nothing: it is strongest exactly where the text is and
              gone by the time it reaches the content. */}
          <div
            aria-hidden="true"
            hidden={glass}
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-28 bg-gradient-to-b from-black/65 via-black/25 to-transparent"
          />

          {/* The tabs, floated. `pointer-events-none` on the band and `auto`
              back on the controls: a full-width invisible strip across the top
              of a map is a strip you cannot pan, and panning is the map's
              primary gesture.

              The top inset respects `env(safe-area-inset-top)` because the map
              now runs under the status bar — the cream header used to hold that
              line and no longer exists. `max()` keeps the desktop frame, where
              the inset is 0, at the same 8px it always had. */}
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 z-20 ${
              glass ? "px-2.5" : "px-4 pt-[max(0.5rem,env(safe-area-inset-top))]"
            }`}
          >
            {glass ? (
              /* The same three pieces as over the feed. Search opens the map's
                 own field, which lives inside the map (note below). */
              <div className="pm-glass-pieces">
                <div className="pm-glass pm-glass-disc pm-glass-seek">
                  <button type="button" onClick={openMapSearch} aria-label="Search the map" className={GLASS_ICON}>
                    <SearchGlyph className="h-[23px] w-[23px]" />
                  </button>
                </div>
                <div className="pm-glass pm-glass-pill">
                  <div className="flex h-[46px] items-center px-2">
                    <PhoneFeedTabs active={tab} onChange={setTab} glass />
                  </div>
                </div>
                <div className="pm-glass pm-glass-disc pm-glass-bell">
                  <NotificationCenter className="!text-[#2b261d]" onOpenChange={setBellOpen} />
                </div>
              </div>
            ) : (
              <div className="pointer-events-auto inline-flex">
                <PhoneFeedTabs active={tab} onChange={setTab} onDark />
              </div>
            )}

            {offline && (
              <div className="pointer-events-auto mt-1">
                <OfflineBanner />
              </div>
            )}

            {banner && (
              <p
                role="status"
                className="pointer-events-auto mt-1 rounded-xl bg-pm-orange-tint px-4 py-2.5 text-sm font-medium text-pm-orange-text"
              >
                {banner}
              </p>
            )}
          </div>

          {/* No search control here. The map's field is `PhoneMapSearch`, which
              PhoneFeedMapPanel hands to RestaurantMap as its `searchField` — it
              lights matching tiles and flies the camera, which needs the map's
              own ref.

              There used to be a `<PhoneFeedSearch placement="map" />` on this
              line, left behind when that move happened. It was invisible rather
              than wrong-looking: sitting in normal flow, it painted *under* the
              absolutely-positioned map, so nobody ever saw the button it drew in
              the top-right corner — but it was still in the tree, still
              focusable, and still the only thing `tsc` complained about. */}
        </div>

        {/* Reachable from here in principle — a bubble that opens a post leaves
            the map first (openPost switches tabs), so in practice this branch
            renders nothing. Kept so the two layouts cannot disagree about
            whether comments can be open. */}
        {activePost && (
          <CommentsScreen
            post={activePost}
            currentUserId={account?.id ?? null}
            onClose={() => setCommentsPostId(null)}
            onSubmit={handleComment}
            onVoteComment={handleVoteComment}
            reactPoints={commentReactPoints}
          />
        )}
      </>
    );
  }

  return (
    /*
     * The card tabs scroll: `min-h-dvh`, and `.pm-phone-content` already carries
     * `padding-bottom: var(--phone-nav-space)` so the last card clears the nav.
     */
    <div className="min-h-dvh">
      {/*
        Scrolls away rather than sticking, the same call the discover screen
        makes: a 390px screen has roughly 640 usable points of height and the
        nav already owns the bottom ~96 of them. The nav is the thing that has
        to stay reachable, and it does.
      */}
      {/* No subtitle. The header is the title and the avatar and nothing else —
          the reference design gives the count no room. `PhoneFeedHeader` still
          takes a `subtitle` for the screens that want one. */}
      <PhoneFeedHeader />

      {/* Tabs get the row to themselves; the sort and search share the next
          one. All three on one row is what this was, and it did not fit — and
          it fits less now that the tabs are 16px: measured at 390px they take
          202px (worst case, "Friends feed" active and so bold) and the sort
          switch 153px, inside 358px of usable width. That is 355px before
          search asks for its 36, so the row is over on the sort switch alone.
          Both rows below the tabs are modifiers on the feed the tabs pick,
          which is also why they wear rank 3 and the tabs wear rank 2.

          NearbyChip now rides beside the sort switch in this same `leading`
          slot rather than opening a third row — see NearbyChip's header
          comment for why it's a separate filter and not a segment of the
          switch. It is sized to its own short "Near me" label rather than
          stretched, the same restraint FeedSortSwitch itself follows, so it
          adds only what its content needs rather than a fixed column. */}
      {/* Two tiers, and which row is in which is the whole design.

          The tabs never move: they are welded to the top and they are what you
          navigate with, so they are reachable at any depth. The sort switch and
          the search field sit in the tier below, and they come and go — hidden
          on the way down, back on the first upward pixel with the tabs, and at
          rest they travel down with the cards when the feed is pulled. Leaving
          them in the ordinary flow (which is where they were for a day) meant
          the only way back to them was scrolling all the way home, and on a
          feed that pages that is the round trip this bar exists to remove.

          The refresh goes *between* the tiers rather than under both, which is
          what lets the lower tier ride the gap down while the tabs hold — see
          PhoneStickyBar's `gap` prop, and PhonePullToRefresh for why the gap
          is a height and never a transform.

          Refresh is disabled while the comments screen is up — it is a fixed
          overlay with its own scroller, so the gesture is not meant for the
          list behind it — and while the post-publish flash is covering, where a
          refresh the composer already triggered would be racing the
          celebration it is playing under.

          `reloadFeed` is usePostFeed's own re-read and returns a promise, so
          the wheel spins for exactly as long as the request takes rather than
          for a duration someone picked. The "Try again" button below keeps
          `reloadKey`: it has nothing to wait for.

          Search owns the lower row and takes the sort switch as its left half —
          see PhoneFeedSearch for why the two rows it spans have to live in one
          component. Here a search narrows the list already on screen; the map
          tab's copy of this control lives in the branch above, in the corner,
          and keeps the navigate-to-Discover default. `pt-0.5` and not `mt-0.5`:
          the tier is measured with `offsetHeight`, which a margin is not part
          of, and two points of drift between the spacer and the row is exactly
          the kind of gap that shows. */}
      <PhoneStickyBar
        pinned
        gap={
          <PhonePullToRefresh onRefresh={reloadFeed} disabled={commentsPostId !== null || flashOpen} />
        }
        glass={glass}
        searching={searchOpen}
        under={photoTop}
        lower={
          glass ? null : (
          <div className="pt-0.5">
            <PhoneFeedSearch
              leading={
                tab === "discover" ? (
                  <div className="flex items-center gap-0.5">
                    <FeedSortSwitch active={sort} onChange={handleSortChange} />
                    <NearbyChip on={nearbyOn} onToggle={handleNearbyToggle} />
                    <RegionChip region={place.region} located={place.located} chosen={place.chosen} onChoose={place.choose} compact />
                  </div>
                ) : null
              }
              onSearch={setRestaurantFilter}
            />
          </div>
          )
        }
      >
        {glass ? (
          <>
            <div className="pm-glass pm-glass-disc pm-glass-seek">
              <button
                type="button"
                onClick={(event) => {
                  if (searchOpen) event.currentTarget.parentElement?.querySelector("input")?.focus();
                  else setSearchOpen(true);
                }}
                aria-label="Search the feed"
                aria-expanded={searchOpen}
                className={GLASS_ICON}
              >
                <SearchGlyph className="h-[23px] w-[23px]" />
              </button>
              <PhoneFeedSearch
                glassOpen={{ open: searchOpen, setOpen: setSearchOpen }}
                value={restaurantFilter}
                onSearch={setRestaurantFilter}
              />
            </div>
            <div className="pm-glass pm-glass-pill" inert={searchOpen ? true : undefined}>
              <div className="pm-glass-row">
                <div className="flex h-[46px] items-center px-2">
                  <PhoneFeedTabs active={tab} onChange={setTab} glass />
                </div>
                {/* The pill's second line, Feed only: New / Trending and near me,
                    centred as one group. It folds away on Friends (phone.css). */}
                <div
                  className="pm-glass-order"
                  data-on={tab === "discover" ? "" : undefined}
                  inert={tab !== "discover" ? true : undefined}
                >
                  <FeedSortWords active={sort} onChange={handleSortChange} />
                  <NearbyChip on={nearbyOn} onToggle={handleNearbyToggle} glass />
                  <RegionChip region={place.region} located={place.located} chosen={place.chosen} onChoose={place.choose} compact />
                </div>
              </div>
            </div>
            {/* Signed out there is no bell: the empty circle folds up and the
                pill runs to the right margin (phone.css). */}
            <div className="pm-glass pm-glass-disc pm-glass-bell" inert={searchOpen ? true : undefined}>
              <NotificationCenter className="!text-[#2b261d]" />
            </div>
            <TicketButton />
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              aria-label="Close search"
              inert={searchOpen ? undefined : true}
              className="pm-glass pm-glass-disc pm-glass-close text-[#2b261d] focus-visible:outline-2 focus-visible:outline-pm-orange"
            >
              <CloseIcon className="h-5 w-5" />
            </button>
          </>
        ) : (
        <div className="px-4">
          {/* The Pizza on Pearl free ticket, while the event is on
              (lib/freeFoodEvent.ts). Right end of the tabs' row, inside the
              pinned bar: the bar is `position: fixed` over a spacer, so
              anything in the flow above it sits underneath it. The tabs need
              202px of the 358px this row has; the 44px icon fits. */}
          <div className="flex items-center">
            <PhoneFeedTabs active={tab} onChange={setTab} />
            <span className="ml-auto flex items-center">
              <TicketButton />
              <NotificationCenter />
            </span>
          </div>
        </div>
        )}
      </PhoneStickyBar>

      {glass && <PhoneClockFade watch={clockWatch} />}

      <div key={tab} className={`px-4 ${photoTop ? "" : "pt-2"} ${tabMotion}`}>
        {offline && <OfflineBanner />}

        {/* Fixed to the viewport, not this scroll container: an inline block
            here rendered off-screen above the fold when the sign-in prompt
            fired from a card scrolled down the list (BACKLOG: "Sign-in
            prompt ... renders off-screen from where the user clicked"), and
            pushing every card below it down read as the whole feed
            reshuffling on a blocked vote (BACKLOG: "Feed order reshuffles
            after a blocked interaction"). See the web twin in
            src/app/feed/page.tsx for the same fix. */}
        {banner && (
          <p
            role="status"
            className="fixed inset-x-0 top-[max(0.5rem,env(safe-area-inset-top))] z-50 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-full bg-pm-orange-tint px-4 py-2.5 text-center text-sm font-medium text-pm-orange-text"
          >
            {banner}
          </p>
        )}

        {posts !== null && posts.length > 0 && restaurantFilter && (
          /* Only shown once there's something to narrow — the filter chip
             would otherwise flash past on a still-loading or empty feed. */
          <p className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-pm-orange-tint px-4 py-2.5 text-sm font-medium text-pm-orange-text">
            <span className="truncate">Posts about &ldquo;{restaurantFilter}&rdquo;</span>
            <button
              type="button"
              onClick={() => setRestaurantFilter("")}
              className="shrink-0 font-mono text-xs font-semibold uppercase tracking-wide underline underline-offset-2"
            >
              Clear
            </button>
          </p>
        )}

        {showNearbyGate ? (
          <NearbyFeedGate nearby={nearby} />
        ) : posts === null && !flipHeld ? (
          <FeedSkeleton count={2} />
        ) : posts !== null && loadError && posts.length === 0 ? (
          <PhoneFeedState
            icon={<WifiOffIcon className="h-6 w-6" />}
            title="Couldn't load the feed"
            body="Something went wrong reaching PlateMaps. Your connection may have dropped."
            action={
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className={PRIMARY}
              >
                Try again
              </button>
            }
          />
        ) : posts !== null && posts.length === 0 && !searching ? (
          tab === "friends" ? (
            <PhoneFeedState
              icon={<CompassIcon className="h-6 w-6" />}
              title="Your friends feed is quiet"
              body={
                isSignedIn
                  ? "Add a few friends whose taste you trust and their plates will land here."
                  : "Sign in to add friends and build a feed of the people you actually trust."
              }
              action={
                isSignedIn ? (
                  <Link href="/m/friends" className={PRIMARY}>
                    Find friends
                  </Link>
                ) : (
                  <Link href="/m/account" className={PRIMARY}>
                    Sign in
                  </Link>
                )
              }
            />
          ) : tab === "discover" && nearbyOn ? (
            <PhoneFeedState
              icon={<CompassIcon className="h-6 w-6" />}
              title={`No plates within ${NEARBY_RADIUS_MI} mi yet`}
              body="Nobody nearby has posted a plate. Switch to Trending or New to see the rest of San Diego."
            />
          ) : (
            <PhoneFeedState
              icon={<UtensilsIcon className="h-6 w-6" />}
              title="No plates yet"
              body="No one has posted around here today. Be the first and pick up the points."
              action={
                <Link href="/m/post" className={PRIMARY}>
                  <PlusIcon className="h-4 w-4" />
                  Post a plate
                </Link>
              }
            />
          )
        ) : listPosts && listPosts.length === 0 ? (
          <PhoneFeedState
            icon={<CompassIcon className="h-6 w-6" />}
            title="No posts match"
            body={`No plates match “${restaurantFilter}”${tab === "discover" && nearbyOn ? ` within ${NEARBY_RADIUS_MI} mi` : ""}.`}
            action={
              <button type="button" onClick={() => setRestaurantFilter("")} className={PRIMARY}>
                Clear search
              </button>
            }
          />
        ) : (
          <>
            {/* The column takes the hit when the spat plate lands — see
                post-impact in phone.css for why the jolt is delayed. */}
            <div
              ref={flipRef}
              inert={flipHeld ? true : undefined}
              aria-busy={flipHeld ? true : undefined}
              className={`-mx-4 flex flex-col gap-3 ${slammingId ? "post-impact" : ""}`}
            >
              {/* Every card runs its photo full width — the card used to take a
                  `featured` flag and this list set it on index 0 only. See
                  PhoneFeedPostCard's header for why the dense treatment went. */}
              {(listPosts ?? []).map((post, cardIndex) => {
                /* Split at the call site rather than passed as a string: the
                   card's props are a union on `surface`, so the vote handler
                   and the heart handler cannot both reach one card — the
                   guarantee the two feeds depend on. */
                /* Only the Nearby filter ever has a position to measure
                   from, and only once one has landed — with it off (the
                   ordinary case, any sort) this leaves the value undefined
                   and PhoneFeedPostCard falls back to `post.locationLabel`,
                   same as before Nearby existed. */
                const distance =
                  nearby.coords &&
                  typeof post.restaurantLat === "number" &&
                  typeof post.restaurantLng === "number"
                    ? formatMiles(
                        milesBetween(nearby.coords, {
                          lat: post.restaurantLat,
                          lng: post.restaurantLng,
                        }),
                      )
                    : undefined;
                const shared = {
                  post,
                  currentUserId: account?.id ?? null,
                  distance,
                  onSave: handleSave,
                  onShare: handleShare,
                  onOpenComments: setCommentsPostId,
                  onDelete: handleDelete,
                  onRequireSignIn: () => setBanner("Sign in to join in — it takes a second."),
                  lazyMedia: cardIndex >= EAGER_CARDS,
                  underBar: photoTop && cardIndex === 0 ? (tab === "friends" ? ("short" as const) : ("tall" as const)) : undefined,
                  onNotice: cardIndex === 0 ? onFirstNotice : undefined,
                };
                return (
                  /* The wrapper exists so a card arrived at from a map bubble
                     can be scrolled to and marked. `PhoneFeedPostCard` takes no
                     `highlighted` prop (the web card does) — the ring is drawn
                     on this box instead, at the card's own radius, which needs
                     nothing from the card and so cannot drift from it. */
                  <div
                    key={post.id}
                    data-flip-id={post.id}
                    ref={(el) => {
                      postRefs.current[post.id] = el;
                    }}
                    /* What PhonePointsFly aims the token away from. */
                    data-pm-landed={post.id === slammingId ? "" : undefined}
                    className={`rounded-2xl transition-shadow motion-reduce:transition-none ${
                      post.id === highlighted ? "ring-2 ring-pm-orange" : ""
                    } ${post.id === slammingId ? "post-spit" : ""}`}
                  >
                    {tab === "friends" ? (
                      <PhoneFeedPostCard {...shared} surface="friends" onReact={handleHeart} />
                    ) : (
                      <PhoneFeedPostCard
                        {...shared}
                        surface="discover"
                        trending={trendingIds.has(post.id)}
                        reactPoints={reactPoints[post.id] ?? null}
                        onVote={handleVote}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {!flipHeld && (
              <>
                <FeedLoadMore hasMore={hasMore} loading={loadingMore} onMore={loadMore} />
                {!hasMore && <EndOfFeed />}
              </>
            )}
          </>
        )}
      </div>

      {/* The shared comments screen, reused whole. It is `Dialog`'s `screen`
          variant — a full-viewport destination with its own back arrow, which
          is already the phone shape; the thread building, the collapse rails
          and the reply composer are 600 lines that must not be forked to
          change a layout that doesn't need changing. */}
      {activePost && (
        <CommentsScreen
          post={activePost}
          currentUserId={account?.id ?? null}
          onClose={() => setCommentsPostId(null)}
          onSubmit={handleComment}
          onVoteComment={handleVoteComment}
          reactPoints={commentReactPoints}
        />
      )}

    </div>
  );
}

const PRIMARY =
  "inline-flex min-h-11 items-center gap-2 rounded-full bg-pm-orange px-5 text-sm font-medium text-[#F7F4EC] transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/**
 * Empty and error states, as a white card on the cream ground.
 *
 * `EmptyFeedState` and `FeedErrorState` would have rendered fine at this width
 * — what they cannot do is point at /m: both send a signed-out visitor to
 * `/account`, which is the web layout, and the empty Discover state calls back
 * into `router.push("/post")`. The states are three lines each; the hrefs are
 * the whole reason they are restated.
 */
function PhoneFeedState({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-2xl bg-white px-6 py-12 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-pm-grey-tint text-pm-grey-text">
        {icon}
      </span>
      <p className="font-display text-base font-semibold text-zinc-900">{title}</p>
      <p className="mx-auto mt-1 max-w-xs text-sm leading-relaxed text-zinc-500">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** The icon button inside a glass circle. */
const GLASS_ICON =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#2b261d] active:scale-90 focus-visible:outline-2 focus-visible:outline-pm-orange";

/** Presses the map's own search pill (PhoneMapSearch). `detail` goes with it: that
    is how the pill tells a tap from a key press, which shows the focus ring. */
function openMapSearch(event: React.MouseEvent) {
  document
    .querySelector("[data-map-search]")
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: event.detail }));
}
