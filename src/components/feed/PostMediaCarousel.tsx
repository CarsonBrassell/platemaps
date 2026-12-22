"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronIcon, PlayIcon } from "@/components/icons";
import { ShimmerImage } from "@/components/ShimmerImage";
import type { PostMedia } from "./types";

/** Warm tone block standing in when a post has no media — a deliberate field
 *  of warm neutral, not a gray box or an icon. */
function MediaFallback({ label }: { label?: string }) {
  return (
    <div className="flex h-full w-full items-end bg-[var(--pm-tone-1)] p-4">
      {label && (
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#8d8064]">
          {label}
        </span>
      )}
    </div>
  );
}

function VideoSlide({ item, active }: { item: PostMedia; active: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  // Swiping to another slide stops playback rather than leaving audio running
  // off-screen.
  useEffect(() => {
    if (!active && ref.current && !ref.current.paused) {
      ref.current.pause();
      setPlaying(false);
    }
  }, [active]);

  function toggle() {
    const el = ref.current;
    if (!el) return;
    if (el.paused) {
      void el.play();
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={playing ? "Pause video" : "Play video"}
      className="group relative block h-full w-full bg-pm-charcoal focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pm-orange"
    >
      <video
        ref={ref}
        src={item.url}
        playsInline
        loop
        muted
        preload="metadata"
        className="h-full w-full object-cover"
      />
      {!playing && (
        <span className="absolute inset-0 flex items-center justify-center bg-pm-charcoal/25">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/90 text-pm-charcoal transition-transform group-hover:scale-105">
            <PlayIcon className="ml-0.5 h-6 w-6" />
          </span>
        </span>
      )}
    </button>
  );
}

/**
 * Swipeable media track. Uses native scroll-snap for the gesture (so touch
 * momentum feels right and no drag library is needed) and syncs the dots
 * from scroll position.
 */
export function PostMediaCarousel({
  media,
  dishName,
  restaurant,
  lazy = false,
  countClass = "top-2.5",
}: {
  media: PostMedia[];
  dishName?: string;
  restaurant?: string;
  /** Hold the lead photo until the card nears the screen. A feed sets this on
      every card below the first couple: left eager, a page of 30 cards asks
      for 30 photos the moment the app opens, and the two on screen queue
      behind the 28 that are not. */
  lazy?: boolean;
  /** Where the slide count sits. A photo running behind the clock moves it down
      and lifts it over the shade up there. */
  countClass?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  const onScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    setIndex((prev) => (prev === next ? prev : next));
  }, []);

  const goTo = useCallback((i: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  }, []);

  if (media.length === 0) {
    return (
      <div className="aspect-[3/4] w-full select-none">
        <MediaFallback label={restaurant ?? dishName} />
      </div>
    );
  }

  const single = media.length === 1;
  const describe = (item: PostMedia, i: number) =>
    item.alt ??
    [dishName, restaurant && `at ${restaurant}`].filter(Boolean).join(" ") ??
    `Photo ${i + 1}`;

  return (
    <div className="group/media relative">
      <div
        ref={trackRef}
        onScroll={onScroll}
        /* `touch-action: pan-y` on a single-photo post, and nothing on a
           multi-photo one.

           A horizontal scroll container makes iOS decide, on the opening
           pixels of a drag, which axis the gesture belongs to — and a thumb
           landing on a photo and moving mostly-but-not-exactly downward can
           be read as horizontal. On a post with one photo there is nothing to
           swipe to, so the ambiguity is pure cost: it can only ever mean a
           scroll that does not scroll. Declaring the axis removes the
           decision.

           It cannot be applied to the multi-photo track, where the horizontal
           gesture is the feature. Those keep the native behaviour, which is
           also what makes the snap work.

           The one thing the multi-photo track does NOT leave native is the
           vertical axis: `overflow-x: auto` quietly makes an element
           scrollable on both axes, and iOS was handing whole downward drags
           to a track that had a fraction of a pixel to give. `.snap-track`
           in globals.css closes it — the note there is the long version. */
        /* 3:4, the shape every photo is captured at — see `SHOT_W`/`SHOT_H`
           and `join` in CameraCapture. A fixed box of a different shape than
           the file is a second crop on top of the one the photographer framed,
           and it is what made a posted photo come back a different picture. */
        className={`snap-track flex aspect-[3/4] w-full overflow-x-auto ${
          single ? "overflow-x-hidden touch-pan-y" : ""
        }`}
        role={single ? undefined : "group"}
        aria-label={single ? undefined : `${media.length} photos, swipe to browse`}
      >
        {media.map((item, i) => (
          <div key={`${item.url.slice(0, 32)}-${i}`} className="snap-item relative h-full w-full shrink-0">
            {item.type === "video" ? (
              <VideoSlide item={item} active={i === index} />
            ) : (
              <ShimmerImage
                src={item.url}
                alt={describe(item, i) || "Food photo"}
                loading={i === 0 && !lazy ? "eager" : "lazy"}
                /* Belt to the stylesheet's braces: the `img` rule in
                   globals.css stops the iOS lift, and this stops the desktop
                   drag ghost for browsers that honour the attribute but not
                   the property. See that rule for why the photo moved. */
                draggable={false}
                sizes="(max-width: 640px) 100vw, 560px"
                className="object-cover"
              />
            )}
          </div>
        ))}
      </div>

      {!single && (
        <>
          {index > 0 && (
            <button
              type="button"
              onClick={() => goTo(index - 1)}
              aria-label="Previous photo"
              className="absolute left-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-pm-charcoal transition-opacity hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange sm:flex sm:opacity-0 sm:group-hover/media:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronIcon className="h-5 w-5 rotate-180" />
            </button>
          )}
          {index < media.length - 1 && (
            <button
              type="button"
              onClick={() => goTo(index + 1)}
              aria-label="Next photo"
              className="absolute right-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-pm-charcoal transition-opacity hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange sm:flex sm:opacity-0 sm:group-hover/media:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronIcon className="h-5 w-5" />
            </button>
          )}

          <div className={`absolute right-2.5 ${countClass} rounded-full bg-white/95 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-zinc-700`}>
            {index + 1}/{media.length}
          </div>

          <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">
            {media.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === index ? "w-4 bg-white" : "w-1.5 bg-white/60"
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
