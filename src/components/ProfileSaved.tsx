"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookmarkIcon, PinIcon } from "@/components/icons";
import { packBy } from "@/lib/photoShape";
import { useAuth, useForMeAccess } from "@/lib/auth";
import { formatMiles, milesBetween } from "@/lib/geo";
import { useNearby } from "@/lib/nearby";
import { useOnPhone } from "@/lib/useOnPhone";
import type { ShelfPost } from "@/components/ProfileShelves";

/**
 * The Posts / Saved screen tabs for the profile, the Saved grid, and the provider that feeds them.
 *
 * Only For me accounts (lib/forMeGate.ts) get any of this: `ProfileSavedProvider` supplies the context only
 * when `useForMeAccess()` is true, so for everyone else `ProfileShelves` and `PhoneFlavorProfile` render exactly
 * as before. The server checks the same list on every route it calls. The dev preview
 * (/m/dev/saved-preview) wraps the profile in the bare context with stubbed data instead.
 */

export type SavedItem =
  | { kind: "post"; post: ShelfPost; by: string; href?: string }
  | { kind: "dish"; dish: string; spot: string; flavors: string[]; from: [string, string] | null; tone: 1 | 2 | 3; href?: string }
  | { kind: "spot"; id?: string; name: string; area: string; cuisine: string; mi?: string; lat?: number | null; lng?: number | null; percent: number | null; tone: 1 | 2 | 3; href?: string };

/** The bits of a Try next card a reaction needs (FlavorWheel["next"][number]). */
export type TryNextCardRef = {
  dish: string;
  spot: string;
  fl: [string, number][];
  from: [string, string][];
  restaurantId?: string;
};
export type TryNextReaction = "want" | "pass" | "clear";

export type ProfileSavedValue = {
  /** Newest saved first. */
  items: SavedItem[];
  /** Tab the profile opens on. */
  initial: "posts" | "saved";
  /** Adds the "Not for me" / "Looks good" pair to the Try next cards. */
  tryNextActions?: boolean;
  /** Records a reaction; resolves false on failure. Absent in the dev preview, where the buttons are inert. */
  react?: (card: TryNextCardRef, reaction: TryNextReaction) => Promise<boolean>;
  /** Try next dishes the person has already saved or passed, by `dishKey`. */
  wanted?: ReadonlySet<string>;
  passed?: ReadonlySet<string>;
  /** Removes an item from Saved. Absent in the dev preview. */
  remove?: (it: SavedItem) => void;
};

export const dishKey = (dish: string, spot: string) => `${spot.trim().toLowerCase()}|${dish.trim().toLowerCase()}`;

export const ProfileSavedContext = createContext<ProfileSavedValue | null>(null);
export const useProfileSaved = () => useContext(ProfileSavedContext);

type ServerItem =
  | { kind: "post"; post: ShelfPost; by: string; restaurantId: string | null }
  | { kind: "dish"; dish: string; spot: string; flavors: string[]; from: [string, string] | null; restaurantId: string | null }
  | { kind: "spot"; id: string; name: string; area: string; cuisine: string; lat: number | null; lng: number | null; percent: number | null };

/**
 * Loads the person's Saved list and offers the reaction handlers. Renders the context only for For me
 * accounts; for anyone else it provides null, which is what the profile read before this existed.
 */
export function ProfileSavedProvider({ children }: { children: ReactNode }) {
  const forMe = useForMeAccess();
  const { account } = useAuth();
  const pathname = usePathname();
  const base = pathname.startsWith("/m") ? "/m/restaurant/" : "/restaurant/";
  const [items, setItems] = useState<SavedItem[]>([]);
  const [wanted, setWanted] = useState<Set<string>>(new Set());
  const [passed, setPassed] = useState<Set<string>>(new Set());
  const userId = account?.id;

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/account/saved");
      if (!res.ok) return;
      const d = (await res.json()) as { items: ServerItem[] };
      const href = (id: string | null) => (id ? `${base}${encodeURIComponent(id)}` : undefined);
      const next: SavedItem[] = d.items.map((it, i) => {
        const tone = ((i % 3) + 1) as 1 | 2 | 3;
        if (it.kind === "post") return { kind: "post", post: it.post, by: it.by, href: href(it.restaurantId) };
        if (it.kind === "dish") return { kind: "dish", dish: it.dish, spot: it.spot, flavors: it.flavors, from: it.from, tone, href: href(it.restaurantId) };
        return { kind: "spot", id: it.id, name: it.name, area: it.area, cuisine: it.cuisine, lat: it.lat, lng: it.lng, percent: it.percent, tone, href: href(it.id) };
      });
      setItems(next);
      setWanted(new Set(next.flatMap((it) => (it.kind === "dish" ? [dishKey(it.dish, it.spot)] : []))));
    } catch {
      /* the tab just stays empty */
    }
  }, [base]);

  useEffect(() => {
    if (!forMe || !userId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [forMe, userId, load]);

  const react = useCallback(
    async (card: TryNextCardRef, reaction: TryNextReaction) => {
      try {
        const res = await fetch("/api/account/try-next", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dish: card.dish,
            spot: card.spot,
            reaction,
            card: { flavors: card.fl.slice(0, 2).map(([n]) => n), from: card.from[0] ?? null, restaurantId: card.restaurantId ?? null },
          }),
        });
        if (!res.ok) return false;
      } catch {
        return false;
      }
      const k = dishKey(card.dish, card.spot);
      if (reaction === "pass") setPassed((p) => new Set(p).add(k));
      else if (reaction === "want") {
        setWanted((w) => new Set(w).add(k));
        void load();
      } else {
        setPassed((p) => {
          const n = new Set(p);
          n.delete(k);
          return n;
        });
        setWanted((w) => {
          const n = new Set(w);
          n.delete(k);
          return n;
        });
        setItems((cur) => cur.filter((it) => !(it.kind === "dish" && dishKey(it.dish, it.spot) === k)));
      }
      return true;
    },
    [load],
  );

  const remove = useCallback(
    (it: SavedItem) => {
      setItems((cur) => cur.filter((x) => x !== it));
      const post = (url: string, body?: unknown) =>
        fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
          .then((r) => {
            if (!r.ok) void load();
          })
          .catch(() => void load());
      if (it.kind === "post") void post(`/api/posts/${encodeURIComponent(it.post.id)}/save`);
      else if (it.kind === "spot" && it.id) void post("/api/account/saved", { restaurantId: it.id, saved: false });
      else if (it.kind === "dish") {
        setWanted((w) => {
          const n = new Set(w);
          n.delete(dishKey(it.dish, it.spot));
          return n;
        });
        void post("/api/account/try-next", { dish: it.dish, spot: it.spot, reaction: "clear" });
      }
    },
    [load],
  );

  const value = useMemo<ProfileSavedValue | null>(
    () => (forMe ? { items, initial: "posts", tryNextActions: true, react, wanted, passed, remove } : null),
    [forMe, items, react, wanted, passed, remove],
  );
  return <ProfileSavedContext.Provider value={value}>{children}</ProfileSavedContext.Provider>;
}

export type ProfileTab = "posts" | "saved";

export function ProfileTabs({
  tab,
  onChange,
  posts,
  saved,
}: {
  tab: ProfileTab;
  onChange: (t: ProfileTab) => void;
  posts: number;
  saved: number;
}) {
  const one = (id: ProfileTab, label: string, n: number) => {
    const on = tab === id;
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={on}
        onClick={() => onChange(id)}
        className={`mono-label relative flex min-h-11 items-center ${on ? "text-zinc-900" : "text-pm-grey-text"} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange`}
      >
        {label}&nbsp;·&nbsp;<span className="font-mono">{n}</span>
        {on && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-pm-orange" />}
      </button>
    );
  };
  return (
    <div role="tablist" className="-mt-2 mb-1 flex gap-6">
      {one("posts", "Posts", posts)}
      {one("saved", "Saved", saved)}
    </div>
  );
}

const toneBg = (t: number) => ({ backgroundColor: `var(--pm-tone-${t})` });

/** The corner bookmark: a real un-save button when the profile can remove, a plain mark in the preview. */
function CornerMark({ it, photo = false }: { it: SavedItem; photo?: boolean }) {
  const ctx = useProfileSaved();
  const onPhone = useOnPhone();
  if (!ctx?.remove) return photo ? null : <BookmarkIcon filled className="absolute right-2 top-2 h-4 w-4 text-pm-orange" />;
  return (
    <button
      type="button"
      aria-label="Remove from Saved"
      onClick={() => ctx.remove?.(it)}
      className={`absolute z-10 flex h-11 w-11 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-pm-orange ${
        onPhone
          ? "right-0.5 top-0.5 rounded-full text-[#9a3a0f]"
          : `text-pm-orange ${photo ? "right-1 top-1 rounded-full bg-white/90" : "right-0 top-0"}`
      }`}
    >
      {/* The phone's disc is glass, and smaller than the 44px that takes the tap. */}
      {onPhone && photo && <span aria-hidden="true" className="pm-glass absolute inset-1 rounded-full" />}
      <BookmarkIcon filled className="relative h-4 w-4" />
    </button>
  );
}

/**
 * Whose plate it is, on the photo's other corner. On the phone it is glass and
 * opens that person's profile. It sits beside the tile's own button, never in it.
 */
function ByTag({ by, userId }: { by: string; userId?: string }) {
  const onPhone = useOnPhone();
  const { account } = useAuth();
  if (!onPhone) {
    return (
      <span className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-white/90 py-0.5 pl-0.5 pr-2 font-mono text-[10px] font-medium text-zinc-800">
        <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#b9a48a] text-[9px] font-semibold text-white">{by[0]}</span>
        {by}
      </span>
    );
  }
  const look =
    "pm-glass absolute left-1.5 top-2.5 z-10 inline-flex h-7 max-w-[calc(100%-58px)] items-center gap-1.5 rounded-full pl-1 pr-2.5 font-mono text-xs font-medium text-[#17140f]";
  const inside = (
    <>
      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7d6a50] text-[10px] font-semibold text-white">{by[0]}</span>
      <span className="truncate">{by}</span>
    </>
  );
  if (!userId) return <span className={`${look} pointer-events-none`}>{inside}</span>;
  return (
    <Link
      href={userId === account?.id ? "/m/account" : `/m/u/${userId}`}
      aria-label={`View ${by}'s profile`}
      className={`${look} after:absolute after:-inset-y-2 after:inset-x-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange`}
    >
      {inside}
    </Link>
  );
}

const Wrap = ({ href, label, children }: { href?: string; label: string; children: ReactNode }) =>
  href ? (
    <Link href={href} aria-label={label} className="block focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pm-orange">
      {children}
    </Link>
  ) : (
    <div>{children}</div>
  );

function SavedDishTile({ it }: { it: Extract<SavedItem, { kind: "dish" }> }) {
  return (
    <div className="relative overflow-hidden rounded-xl bg-white">
      <Wrap href={it.href} label={`${it.dish} at ${it.spot}`}>
        <div className="relative aspect-[4/3] w-full" style={toneBg(it.tone)}>
          <span className="mono-label absolute left-2 top-2 text-zinc-700" style={{ fontSize: 9.5 }}>Try next</span>
        </div>
        <div className="px-2.5 pb-3 pt-2">
          <p className="font-display text-[15px] font-semibold leading-tight text-zinc-900">{it.dish}</p>
          <p className="mt-0.5 text-[11px] text-zinc-500">{it.spot}</p>
          {it.flavors.length > 0 && (
            <p className="mono-label mt-1.5 text-zinc-500" style={{ fontSize: 9.5, letterSpacing: "0.08em" }}>
              {it.flavors.map((f, i) => (
                <span key={f}>
                  {i > 0 && <span aria-hidden className="mx-[3px] font-sans tracking-normal">·</span>}
                  {f}
                </span>
              ))}
            </p>
          )}
          {it.from && (
            <p className="mt-1.5 text-[11.5px] leading-snug text-zinc-700">
              <b className="font-semibold text-pm-orange-text">{it.from[0]}</b> like your {it.from[1]}.
            </p>
          )}
        </div>
      </Wrap>
      <CornerMark it={it} />
    </div>
  );
}

function SavedSpotTile({ it }: { it: Extract<SavedItem, { kind: "spot" }> }) {
  /* Silent fix only (never raises a permission prompt), like the restaurant hero: no fix, no distance. */
  const { coords } = useNearby();
  const mi =
    it.mi ?? (coords && it.lat != null && it.lng != null ? formatMiles(milesBetween(coords, { lat: it.lat, lng: it.lng })) : null);
  return (
    <div className="relative overflow-hidden rounded-xl bg-white">
      <Wrap href={it.href} label={it.name}>
        <div className="relative flex aspect-[4/3] w-full items-center justify-center text-pm-orange-text" style={toneBg(it.tone)}>
          <PinIcon className="h-7 w-7" />
        </div>
        <div className="px-2.5 pb-3 pt-2">
          <p className="font-display text-[15px] font-semibold leading-tight text-zinc-900">{it.name}</p>
          <p className="mt-0.5 text-[11px] text-zinc-500">{[it.area, it.cuisine].filter(Boolean).join(" · ")}</p>
          <p className="mt-1.5 flex items-center justify-between text-[11px]">
            <span className="font-mono tabular-nums text-zinc-500">{mi ?? ""}</span>
            {it.percent != null ? (
              <span className="font-mono font-semibold tabular-nums text-pm-orange-text">{it.percent}%</span>
            ) : (
              <span className="text-zinc-500">No plates rated yet</span>
            )}
          </p>
        </div>
      </Wrap>
      <CornerMark it={it} />
    </div>
  );
}

const estimate = (it: SavedItem) => (it.kind === "post" ? 215 : it.kind === "dish" ? 235 : 190);

/** The Saved grid: same two-column, shortest-first packing as All posts. */
export function SavedGrid({
  items,
  renderPost,
}: {
  items: SavedItem[];
  /** The real profile tile, supplied by ProfileShelves (it owns PlateTile). */
  renderPost: (post: ShelfPost, tone: number, href?: string) => ReactNode;
}) {
  if (items.length === 0) {
    return <p className="py-8 text-center text-sm text-pm-grey-text">Nothing saved yet. Tap the bookmark on a plate, a restaurant or a Try next pick.</p>;
  }
  return (
    <div className="grid grid-cols-2 items-start gap-1.5">
      {packBy(
        items.map((it, i) => ({ it, i })),
        2,
        ({ it }) => estimate(it),
      ).map((column, ci) => (
        <div key={ci} className="grid auto-rows-min content-start gap-1.5">
          {column.map(({ it, i }) =>
            it.kind === "post" ? (
              <div key={it.post.id} className="relative">
                {renderPost(it.post, ((i + 2) % 3) + 1, it.href)}
                <CornerMark it={it} photo />
                <ByTag by={it.by} userId={it.post.userId} />
                {/* Sample posts have no photo, so say what the tone block stands for. */}
                {!it.post.media?.length && (
                  <span className="pointer-events-none absolute inset-x-2.5 bottom-[44px] block">
                    <span className="font-display block text-[15px] font-semibold leading-tight text-zinc-900">{it.post.dishName}</span>
                    <span className="block text-[11px] text-zinc-600">{it.post.restaurant}</span>
                  </span>
                )}
              </div>
            ) : it.kind === "dish" ? (
              <SavedDishTile key={`d${i}`} it={it} />
            ) : (
              <SavedSpotTile key={`s${i}`} it={it} />
            ),
          )}
        </div>
      ))}
    </div>
  );
}
