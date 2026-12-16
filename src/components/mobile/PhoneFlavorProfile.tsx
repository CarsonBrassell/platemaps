"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PhoneProfileCard } from "@/components/mobile/PhoneProfileCard";
import { ProfileShelves, useRollCallArrival, type ShelfPost } from "@/components/ProfileShelves";
import { BookmarkIcon } from "@/components/icons";
import { dishKey, useProfileSaved } from "@/components/ProfileSaved";
import { useSurfaceHref } from "@/lib/surfaceHref";
import { useAuth, useProfileV2Access } from "@/lib/auth";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";
import type { EaterType } from "@/lib/eaterType";
import { SendToGroupButton } from "@/components/mobile/groups/SendToGroupButton";

/**
 * The Profile tab with the flavor wheel folded in, for the two gated accounts
 * only (lib/forMeGate.ts). PhoneProfileScreen renders this in place of its own
 * overview when `useForMeAccess()` is true; everyone else sees no change.
 *
 * The posts, votes, comments and detail sheet are the live ones, wired the way
 * PhoneProfileScreen wires them. The wheel, the per-plate flavor read and Try
 * next are a SNAPSHOT (lib/flavorWheelSnapshots.ts) fetched from
 * /api/account/flavor-wheel, which only ever returns the caller's own. A plate
 * posted after the snapshot opens without a flavor read rather than a guess.
 *
 * Changing your photo is not on this screen; it lives in the standard profile.
 */

const O = "#c9591f";
const TAN2 = "#b8a88c";
const TONES = ["var(--pm-tone-1)", "var(--pm-tone-2)", "var(--pm-tone-3)"];

type Flavor = [string, number];
const triedKey = (d: { spot: string; dish: string }) => `${norm(d.spot)}|${norm(d.dish)}`;

const norm = (x?: string) => (x ?? "").trim().toLowerCase();



function Bars({ fl, you: YOU }: { fl: Flavor[]; you: Set<string> }) {
  return (
    <div className="mt-3 grid gap-2.5">
      {[...fl].sort((a, b) => b[1] - a[1]).map(([name, v]) => {
        const you = YOU.has(name);
        return (
          <div key={name} className={`grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 text-[13px] ${you ? "font-semibold text-pm-orange-text" : "text-zinc-800"}`}>
            <span>{name}</span>
            <b className="font-mono text-xs font-medium">{v}</b>
            <i className="col-span-2 block h-[3px] rounded-full bg-[#efe6d4]">
              <u className="block h-full rounded-full" style={{ width: `${v * 10}%`, background: you ? O : TAN2 }} />
            </i>
          </div>
        );
      })}
    </div>
  );
}


const Label = ({ children }: { children: React.ReactNode }) => <p className="mono-label text-zinc-500">{children}</p>;
const Note = () => (
  <p className="mt-1 text-xs text-zinc-500">
    Orange = flavors you lean toward. Out of <span className="font-mono">10</span>.
  </p>
);




export function PhoneFlavorProfile({ settingsHref, footer }: { settingsHref: string; footer?: React.ReactNode }) {
  const { account, signOut } = useAuth();
  const v2 = useProfileV2Access();
  const savedCtx = useProfileSaved();
  const [myPosts, setMyPosts] = useState<ShelfPost[]>([]);
  const [postsReady, setPostsReady] = useState(false);
  const [data, setData] = useState<FlavorWheel | null>(null);
  const [eater, setEater] = useState<EaterType | null>(null);
  const [tried, setTried] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<string | null>(null);
  const router = useRouter();
  const sh = useSurfaceHref();
  const arrival = useRollCallArrival(account, myPosts, postsReady);
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    fetch("/api/posts?mine=1")
      .then((res) => res.json())
      .then((d: { posts: ShelfPost[] }) => {
        if (cancelled) return;
        setMyPosts(d.posts.filter((p) => p.userId === account.id));
        setPostsReady(true);
      })
      .catch(() => {});
    fetch("/api/account/flavor-wheel")
      .then((res) => res.json())
      .then((d: { wheel: FlavorWheel | null; eaterType?: EaterType | null }) => {
        if (cancelled) return;
        try {
          setTried(new Set(JSON.parse(localStorage.getItem(`pm:try-next-tried:${account.id}`) ?? "[]") as string[]));
        } catch {
          // A corrupt entry just shows every card.
        }
        setData(d.wheel);
        setEater(d.eaterType ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [account]);
  const patchPost = (postId: string, fn: (p: ShelfPost) => ShelfPost) =>
    setMyPosts((prev) => prev.map((p) => (p.id === postId ? fn(p) : p)));
  const you = useMemo(() => new Set((data?.wheel ?? []).filter(([, s, t]) => s > 0 && t >= 1).map(([n]) => n)), [data]);
  /* "Already tried this" (Calvin 2026-11-30): Try next is new places only, so
     a tried pick leaves the list. Kept on this device until the snapshot is
     regenerated, which skips posted places on its own. */
  const triedStore = account ? `pm:try-next-tried:${account.id}` : null;
  const markTried = (key: string) => {
    setAsking(null);
    setTried((prev) => {
      const next = new Set(prev).add(key);
      try {
        if (triedStore) localStorage.setItem(triedStore, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };
  /* Calvin 2026-12-14: the dish suggestions live on Discover ("Based on your flavor profile") now, not the profile. Flip to bring them back. */
  const SHOW_TRY_NEXT_ON_PROFILE = false;
  const nextShown = (data?.next ?? []).filter((d) => !tried.has(triedKey(d)) && !savedCtx?.passed?.has(dishKey(d.dish, d.spot)));
  if (!account) return null;

  return (
    <div className="min-h-dvh bg-[#F7F4EC] pb-8 pt-2">
      {/* The same card and plate mosaic everyone else's profile uses
          (/m/u/[id]; Calvin, 2026-12-14). Yours swaps the ⋯ menu for
          settings, drops Add friend, and reads your personality to you. */}
      <PhoneProfileCard
        profile={{ id: account.id, name: account.name, avatarUrl: account.avatarUrl ?? undefined, points: arrival.displayPoints }}
        wheel={data}
        personality={eater ? { key: eater.key, name: eater.name } : null}
        why={eater?.read}
        settingsHref={settingsHref}
      />

      <div className="mx-4 mt-6">
        <ProfileShelves
          tab
          mosaic
          posts={myPosts}
          arrival={arrival}
          onCommentAdded={(postId, comment) =>
            patchPost(postId, (p) => ({ ...p, comments: [...(p.comments ?? []), comment] }))
          }
          onCommentVoted={(postId, commentId, patch) =>
            patchPost(postId, (p) => ({
              ...p,
              comments: (p.comments ?? []).map((c) => (c.id === commentId ? { ...c, ...patch } : c)),
            }))
          }
          onPostVoted={(postId, patch) => patchPost(postId, (p) => ({ ...p, ...patch }))}
        />
      </div>

      <div className="divide-y divide-[#e4dccb] px-4">
      {SHOW_TRY_NEXT_ON_PROFILE && nextShown.length > 0 && (
        <section className="pb-3 pt-5">
          <Label>Try next</Label>
          <h2 className="font-display mt-1 text-[22px] font-semibold leading-tight text-zinc-900">New mixes of what you go back for</h2>
          <Note />
          {nextShown.map((d, i) => {
            const key = triedKey(d);
            const href = d.restaurantId ? sh(`/m/restaurant/${encodeURIComponent(d.restaurantId)}`) : null;
            const body = (
              <>
                <div className="grid grid-cols-[56px_1fr_auto] items-center gap-3">
                  <div className="h-14 w-14 rounded-xl" style={{ background: TONES[(i + 1) % 3] }} />
                  <div className="min-w-0">
                    <span className="font-display block text-base font-semibold leading-tight text-zinc-900">{d.dish}</span>
                    <span className={`mt-0.5 block text-xs ${v2 ? "text-zinc-500" : "text-pm-grey-text"}`}>{d.spot}</span>
                  </div>
                  {href && (
                    <svg aria-hidden viewBox="0 0 12 12" className="h-3.5 w-3.5 text-pm-grey-text">
                      <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
                <p className="mt-2.5 text-[12.5px] leading-snug text-zinc-600">{d.ing}</p>
                <Bars fl={d.fl} you={you} />
                <p className={`mt-3 rounded-xl px-3 py-2.5 ${v2 ? "bg-[#F7F4EC]" : "bg-white"} text-[12.5px] leading-snug text-zinc-700`}>
                  {d.from.map(([f, dish], j) => (
                    <span key={f}>
                      <b className="font-semibold text-pm-orange-text">{f}</b> like your {dish}{j < d.from.length - 1 ? ", " : "."}
                    </span>
                  ))}
                </p>
              </>
            );
            return (
              <div key={key} data-try-next className={v2 ? `rounded-2xl bg-white p-4 ${i ? "mt-3" : "mt-4"}` : `py-4 ${i ? "border-t border-[#e4dccb]" : "pt-3"}`}>
                {href ? (
                  <Link href={href} aria-label={`${d.dish} at ${d.spot}`} className="-m-2 block rounded-xl p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange">
                    {body}
                  </Link>
                ) : (
                  body
                )}
                {asking === key ? (
                  <div className="mt-3 rounded-xl bg-[#F7F4EC] px-3 py-3">
                    <p className="text-[13px] font-medium text-zinc-800">Nice. Post about it?</p>
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          markTried(key);
                          router.push(sh(d.restaurantId ? `/m/post?restaurant=${encodeURIComponent(d.restaurantId)}` : "/m/post"));
                        }}
                        className="min-h-11 flex-1 rounded-full bg-pm-orange px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange focus-visible:ring-offset-2"
                      >
                        Post about it
                      </button>
                      <button
                        type="button"
                        onClick={() => markTried(key)}
                        className="min-h-11 flex-1 rounded-full bg-white px-4 text-sm font-medium text-pm-grey-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange"
                      >
                        No thanks
                      </button>
                    </div>
                  </div>
                ) : savedCtx?.tryNextActions ? (
                  /* Only with a ProfileSavedContext (For me accounts and the dev preview); everyone else gets the one button below. */
                  <>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => void savedCtx.react?.(d, "pass")} className="min-h-11 flex-1 rounded-full bg-[#F7F4EC] px-4 text-sm font-medium text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange">
                        Not for me
                      </button>
                      <button
                        type="button"
                        aria-pressed={savedCtx.wanted?.has(dishKey(d.dish, d.spot)) ?? false}
                        onClick={() => void savedCtx.react?.(d, savedCtx.wanted?.has(dishKey(d.dish, d.spot)) ? "clear" : "want")}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-pm-orange px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange focus-visible:ring-offset-2"
                      >
                        <BookmarkIcon filled={savedCtx.wanted?.has(dishKey(d.dish, d.spot)) ?? false} className="h-4 w-4" />
                        {savedCtx.wanted?.has(dishKey(d.dish, d.spot)) ? "Saved" : "Looks good"}
                      </button>
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-1">
                      <button type="button" onClick={() => setAsking(key)} className="flex min-h-11 items-center px-3 text-[13px] font-medium text-pm-grey-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange">
                        Already tried this
                      </button>
                      <SendToGroupButton restaurantId={d.restaurantId} dishName={d.dish} label />
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAsking(key)}
                    className="mt-3 min-h-11 w-full rounded-full bg-[#F7F4EC] px-4 text-sm font-medium text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange"
                  >
                    Already tried this
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      <div className="pt-5">
        <button type="button" onClick={signOut} className="min-h-11 w-full rounded-full bg-white px-4 text-sm font-medium text-pm-grey-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange">
          Log out
        </button>
        {footer}
      </div>
      </div>
    </div>
  );
}
