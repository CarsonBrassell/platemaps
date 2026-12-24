"use client";

import { SaveRestaurantButton } from "@/components/SaveRestaurantButton";
import { SendToGroupButton } from "@/components/mobile/groups/SendToGroupButton";
import { BACK_CLASS, BACK_ON_PHOTO_CLASS, BackMark } from "@/components/BackMark";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Restaurant } from "@/data/restaurantTypes";
import { OpenStatePill } from "@/components/OpenStatePill";
import { RestaurantPhoto, photoCredit } from "@/components/RestaurantPhoto";
import { StarRating } from "@/components/StarRating";
import { mapsHref } from "@/lib/format";
import { setStatusBarOnDark } from "@/lib/nativeChrome";
import { EMPTY_PLATE_SCORE, plateScoreLabel, type PlateScore } from "@/lib/plateScore";
import {
  BLEND_CAPTION,
  PLATE_SCORE_CAPTION,
  SHOW_BLEND_STARS,
  blendLabel,
} from "@/lib/ratingDisplay";
import { placeLine } from "@/lib/placeLine";
import { useNearby } from "@/lib/nearby";
import { milesBetween, formatMiles } from "@/lib/geo";

/**
 * The phone detail screen's hero — `RestaurantHeader` re-proportioned, not
 * re-decided.
 *
 * Same information in the same order and under the same rules about which
 * number is whose: the plate score is ours and takes the accent, the Yelp/Google
 * blend follows muted and always with its `/5`, and a restaurant under the
 * plate-score floor says so in words rather than borrowing the blend into the
 * slot where a PlateMaps number goes (lib/plateScore.ts, lib/ratingDisplay.ts).
 *
 * Three things are shaped for the phone:
 *
 * - **The photo is full-bleed, and the name is not on it.** The web hero insets
 *   its photo inside a white card so both radii read; at 390px that mount is a
 *   third of the width spent on framing. Edge-to-edge continues
 *   `PhoneRestaurantCard`'s language — the card the reader just tapped had a
 *   flush photo, so the detail screen opening on the same photo, wider, reads as
 *   that card expanding. The name stays *below* the photo: laid over it, a
 *   Fraunces name has to survive whatever the photograph is doing behind it, and
 *   the answer is always a scrim, which is a gradient this system doesn't have.
 * - **Back is plain text, on the photo when there is one.** No chip: white over
 *   a short shade, or ink on the cream (Calvin, 2026-12-21).
 * - **The numbers sit in a white card.** The name and metadata read fine
 *   directly on the cream, but the score block's two caption levels do not —
 *   `zinc-500`/`zinc-400` clear 4.5:1 on white only (AGENTS.md). Putting the
 *   pair on a card is also the dish sheet's grammar for exactly this content
 *   (DESIGN.md), so the fix and the house style are the same move.
 */
export function PhoneDetailHero({
  restaurant,
  score = EMPTY_PLATE_SCORE,
  backHref,
  postHref,
  inSheet = false,
}: {
  restaurant: Restaurant;
  score?: PlateScore;
  /** Fallback when this tab has no history to go back to — always inside
   *  `/m`, and carrying `?nav=` while the nav variants are live. */
  backHref: string;
  /** The composer, holding this restaurant: where "Add a photo" goes. */
  postHref: string;
  /** In `PlaceSheet` the photo is not under the clock and there is nowhere to go back to. */
  inSheet?: boolean;
}) {
  const router = useRouter();
  const onPhoto = Boolean(restaurant.photo);
  const topRef = useRef<HTMLDivElement>(null);

  /* The photo runs under the iPhone clock, so the clock goes white while the
     photo is behind it and back to dark once the cream has scrolled up. */
  useEffect(() => {
    const top = topRef.current;
    if (!onPhoto || !top || inSheet) return;
    const watch = new IntersectionObserver(
      ([entry]) => void setStatusBarOnDark(entry.isIntersecting),
      { rootMargin: "0px 0px -95% 0px" },
    );
    watch.observe(top);
    return () => {
      watch.disconnect();
      void setStatusBarOnDark(false);
    };
  }, [onPhoto, inSheet]);

  /* Who to credit, if anyone — derived from the photo's host so the label
     can never disagree with the file it sits on. Null for a diner's own
     plate, which needs no third-party credit. */
  const credit = photoCredit(restaurant.photo);

  /* Live distance, computed from wherever the visitor actually is — never the
     seed `distance` column, which is measured from a fixed downtown origin
     and disagrees with the Discover card's live figure for the same
     restaurant. `useNearby` only takes a silent fix here (no `.request()`
     call), so this never raises its own permission prompt; if the browser
     has no fix yet, no distance shows rather than a stale or wrong one. */
  const { coords } = useNearby();
  const distance =
    coords && restaurant.lat != null && restaurant.lng != null
      ? formatMiles(milesBetween(coords, { lat: restaurant.lat, lng: restaurant.lng }))
      : undefined;

  return (
    <section>
      {/* With a photo, the photo is the top of the screen, behind the clock
          (`pm-photo-top` in phone.css), and Back and Save sit on it in white
          over the same shade the feed card uses. Without one, the same row
          sits on the cream. No bubbles either way. */}
      <div
        ref={topRef}
        className={onPhoto ? `${inSheet ? "" : "pm-photo-top "}relative aspect-[16/10] w-full bg-[var(--pm-tone-1)]` : ""}
      >
        {onPhoto && (
          <>
            <RestaurantPhoto
              photo={restaurant.photo}
              photoAlt={restaurant.photoAlt}
              /* Full viewport width on a handset; the 390px desktop preview column
                 (phone.css) is the other case. Same pair the discover card uses. */
              sizes="(min-width: 480px) 390px, 100vw"
              /* The hero of the screen — never lazy-loaded. */
              priority
              fallback={null}
            />

            {/* Yelp requires attribution wherever their photo appears. The chip
                marks the photo; the *link* back to the business lives in the
                disclosure line below, where it can be a real 44px target instead of
                a 10px label floating on an image. */}
            {credit && (
              <span className="absolute bottom-2.5 right-2.5 whitespace-nowrap rounded-full bg-white/85 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600">
                Photo: {credit}
              </span>
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[calc(5.5rem+env(safe-area-inset-top))]"
              style={{ background: "linear-gradient(rgba(0,0,0,.55), rgba(0,0,0,0))" }}
            />
          </>
        )}
        <div
          data-hero-back=""
          className={`flex min-h-14 items-center gap-3 px-4 ${
            onPhoto ? `absolute inset-x-0 ${inSheet ? "top-0" : "top-[env(safe-area-inset-top)]"}` : ""
          }`}
        >
          {!inSheet && <Link
            href={backHref}
            /* Same history-aware logic as the web back link: when this tab has
               a previous page, `router.back()` returns to it — filters and
               scroll position included, since that state lives in the browser
               rather than anything rebuilt here. Only a tab with nowhere to go
               back to (a restaurant link opened directly, or in a new tab)
               falls through to `backHref`, the plain `/m` root. */
            onClick={(e) => {
              if (typeof window !== "undefined" && window.history.length > 1) {
                e.preventDefault();
                router.back();
              }
            }}
            className={onPhoto ? BACK_ON_PHOTO_CLASS : BACK_CLASS}
          >
            <BackMark />
          </Link>}
          <span className="flex-1" />
          {!onPhoto && (
            <Link
              href={postHref}
              className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-pm-orange-text transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              Add a photo
            </Link>
          )}
          <SaveRestaurantButton restaurantId={restaurant.id} variant="chip" onPhoto={onPhoto} />
        </div>
      </div>

      <div className={`px-4 ${restaurant.photo ? "pt-3.5" : ""}`}>
        <div className="flex items-start justify-between gap-2">
          <h1 data-hero-name="" className="font-display min-w-0 text-[26px] font-semibold leading-tight tracking-tight text-zinc-900">
            {restaurant.name}
          </h1>
          <SendToGroupButton restaurantId={restaurant.id} className="-mr-2 -mt-1.5" />
        </div>
        <p className="mt-1 text-[13px] text-pm-grey-text">
          {placeLine(restaurant.cuisine, restaurant.neighborhood, distance)}
        </p>
        {/* The street address — what a visitor standing somewhere else
            actually needs, not a walk time measured from a fixed seed origin
            that had nothing to do with them. Same rule as the web header. */}
        {restaurant.address && (
          <p className="mt-0.5 text-[13px] text-pm-grey-text">
            <a
              href={mapsHref(restaurant.name, restaurant.address)}
              target="_blank"
              rel="noopener noreferrer"
              className="-my-3 inline-flex min-h-11 items-center underline decoration-zinc-300 underline-offset-2 transition-colors hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              {restaurant.address}
            </a>
          </p>
        )}

        <div className="mt-1">
          <OpenStatePill plain hours={restaurant.hours ?? null} />
        </div>

        {/* Both numbers, and neither can be read as the other: the plate score
            leads in the accent with what it is an average of written under it,
            the blend follows at metadata size with its denominator. */}
        <div className="mt-3 rounded-2xl bg-white px-5 py-4">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            {score.percent !== null && (
              <div className="flex items-center gap-4">
                <span className="font-mono text-4xl font-bold leading-none tabular-nums text-pm-orange">
                  {score.percent}%
                </span>
                <p className="text-sm leading-snug text-zinc-700">
                  <span className="block first-letter:uppercase">{PLATE_SCORE_CAPTION}</span>
                  <span className="block font-mono text-xs tabular-nums text-zinc-500">
                    {score.ratingCount.toLocaleString()}{" "}
                    {score.ratingCount === 1 ? "rating" : "ratings"} · {score.dishCount}{" "}
                    {score.dishCount === 1 ? "plate" : "plates"}
                  </span>
                </p>
              </div>
            )}

            {/* No plate score yet — words, never a borrowed percent, and in the
                slot the percent would have taken. The web header can put this
                last because its row never wraps; here it would end up *under*
                the stars, which reads as a footnote to them rather than as the
                PlateMaps number's absence. */}
            {score.percent === null && (
              <span className="pb-0.5 font-mono text-sm text-zinc-500">
                {plateScoreLabel(score)}
              </span>
            )}

            {/* See the matching note in RestaurantHeader: `rating` is optional
                since restaurants now arrive from OpenStreetMap unrated, and a
                missing number is shown as absent, never as zero stars. */}
            {SHOW_BLEND_STARS && restaurant.rating != null && (
              <div className={score.percent !== null ? "pb-0.5" : ""}>
                <span className="flex items-center gap-1.5">
                  <StarRating rating={restaurant.rating} className="h-4 w-4" />
                  <span className="font-mono text-sm font-medium tabular-nums text-zinc-700">
                    {blendLabel(restaurant.rating)}
                  </span>
                </span>
                <p className="mt-1 font-mono text-[11px] leading-tight text-zinc-500">
                  {BLEND_CAPTION}
                  {restaurant.reviewCount != null &&
                    ` · ${restaurant.reviewCount.toLocaleString()} reviews`}
                </p>
              </div>
            )}
          </div>

          {/* Where the blend comes from, and Yelp's link-back, spelled out once.
              The link is padded to the 44px floor rather than left as an 11px
              hit target. */}
          {(SHOW_BLEND_STARS || (credit === "Yelp" && restaurant.yelpUrl)) && (
            <p className="mt-3 font-mono text-[11px] leading-relaxed text-zinc-500">
              {SHOW_BLEND_STARS &&
                "Star rating is a weighted blend of Yelp and Google reviews, not PlateMaps ratings."}
              {/* Only when the photo is actually theirs. The star blend has its
                  own sentence above; this link is the photo credit. */}
              {credit === "Yelp" && restaurant.yelpUrl && (
                <>
                  {SHOW_BLEND_STARS && " "}
                  <a
                    href={restaurant.yelpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center rounded-full underline decoration-zinc-300 underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
                  >
                    Photo via Yelp
                  </a>
                </>
              )}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
