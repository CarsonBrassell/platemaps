"use client";

import { useState } from "react";
import { PostFirstPlate } from "@/components/RestaurantPhoto";

/**
 * A restaurant cover that can never show a broken image.
 *
 * No URL, or a URL that fails to load (404, blocked, offline), renders the same
 * neutral grey block with the "Post a plate" label, so the slot keeps its size
 * and no broken-image icon or alt text ever shows. The `<img>` is not mounted
 * at all without a `src`. Fill a `relative` parent, like `RestaurantPhoto`.
 *
 * A cached image that already failed before React attached `onError` never
 * fires the event again, so the ref callback checks `complete` with a zero
 * `naturalWidth` and flips to the placeholder itself.
 */
export function CoverImage({ src, compact = false }: { src?: string | null; compact?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) {
    return (
      <span className="absolute inset-0 bg-[#e8e8ea]">
        <PostFirstPlate compact={compact} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={(el) => {
        if (el && el.complete && el.naturalWidth === 0) setFailed(src);
      }}
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailed(src)}
      className="absolute inset-0 h-full w-full bg-[#e8e8ea] object-cover"
    />
  );
}
