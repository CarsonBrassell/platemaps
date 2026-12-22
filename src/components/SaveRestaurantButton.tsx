"use client";

import { useEffect, useState } from "react";
import { BookmarkIcon } from "@/components/icons";
import { useAuth, useForMeAccess } from "@/lib/auth";

/**
 * Bookmark toggle for a restaurant page; saved restaurants show in the profile's Saved tab.
 *
 * For me accounts only (lib/forMeGate.ts): everyone else, and the server-rendered page, get nothing, so the
 * cached restaurant pages are unchanged. The routes behind it check the same list.
 * `chip` is the bare bookmark in the phone page's top row; `row` is the labelled pill on the web page.
 */
export function SaveRestaurantButton({
  restaurantId,
  variant,
  onPhoto = false,
}: {
  restaurantId: string;
  variant: "chip" | "row";
  /** `chip` sitting on the hero photo: white instead of orange. */
  onPhoto?: boolean;
}) {
  const forMe = useForMeAccess();
  const { account } = useAuth();
  const userId = account?.id;
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!forMe || !userId) return;
    let off = false;
    fetch("/api/account/saved?ids=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { restaurantIds?: string[] } | null) => {
        if (off || !d?.restaurantIds) return;
        setSaved(d.restaurantIds.includes(restaurantId));
        setReady(true);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [forMe, userId, restaurantId]);

  if (!forMe || !ready) return null;

  const toggle = async () => {
    const next = !saved;
    setSaved(next);
    try {
      const res = await fetch("/api/account/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, saved: next }),
      });
      if (!res.ok) setSaved(!next);
    } catch {
      setSaved(!next);
    }
  };

  const label = saved ? "Remove from Saved" : "Save restaurant";
  if (variant === "chip") {
    return (
      <button
        type="button"
        aria-label={label}
        aria-pressed={saved}
        onClick={toggle}
        className={`-mr-3 inline-flex h-11 w-11 items-center justify-center rounded-sm transition-opacity active:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 ${
          onPhoto
            ? "text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)] focus-visible:outline-white"
            : "text-pm-orange focus-visible:outline-pm-orange"
        }`}
      >
        <BookmarkIcon filled={saved} className="h-5 w-5" />
      </button>
    );
  }
  return (
    <div className="flex justify-end">
      <button
        type="button"
        aria-pressed={saved}
        onClick={toggle}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
      >
        <BookmarkIcon filled={saved} className="h-4 w-4 text-pm-orange" />
        {saved ? "Saved" : "Save"}
      </button>
    </div>
  );
}
