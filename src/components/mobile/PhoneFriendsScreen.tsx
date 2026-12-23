"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQueryParams } from "@/lib/queryString";
import { BrandMark } from "@/components/BrandMark";
import { PhoneFindFriends } from "@/components/mobile/PhoneFindFriends";
import { ReferralCard } from "@/components/ReferralCard";
import { PhoneGroupsSection } from "@/components/mobile/groups/PhoneGroupsSection";
import { PhoneFriendsLeaderboard } from "@/components/mobile/PhoneFriendsLeaderboard";
import { PhoneRequestsSheet, type FriendRequest } from "@/components/mobile/PhoneRequestsSheet";
import { useAuth, useLeaderboardNudgeAccess } from "@/lib/auth";
import { useFriendsWeekly } from "@/lib/friendsWeekly";
import type { Period } from "@/components/mobile/leaderboard/PeriodToggle";
import { askForPushInContext } from "@/lib/pushClient";

/**
 * Friends, phone version.
 *
 * Same screen as `src/app/friends/page.tsx` and the same calls —
 * `/api/friends/list` for the people, `/api/friends` for both directions of
 * pending requests, `/api/friends/respond` to answer one, `DELETE /api/friends`
 * to remove someone. Nothing about the graph is reimplemented here.
 *
 * Top to bottom: the title; one glass bar holding the search/add field and
 * Requests (which opens `PhoneRequestsSheet`), which stays below the camera as
 * the page scrolls; the invite row; groups; then the leaderboard — a
 * podium, the chase strip, and the rest of the ranking in one list. Friends
 * are only ever shown as that one ranking, so there is no second "Your friends"
 * list; removing someone lives behind the leaderboard's Manage toggle.
 *
 * **No total is printed anywhere on this screen**, and none may be added.
 * Friend and follower counts never display in this product — `getFriends` in
 * lib/db.ts deliberately returns rows with no count attached. The one number
 * allowed beside the controls is how many requests are waiting on you.
 */

/** Mirrors lib/db.ts's FriendSummary — that module is server-only. */
type Friend = {
  id: string;
  name: string;
  avatarUrl?: string;
  points: number;
};

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/**
 * Marks the Friends nav dot read, the same way `lib/navAlerts.ts` does when the
 * web `/friends` page is opened.
 *
 * That hook keys on `pathname === "/friends"` and cannot see this tree, so
 * without this the dot would light up and never clear down here. The key format
 * and the per-account scoping are copied from it verbatim — change one, change
 * both.
 *
 * It writes on mount rather than after the request list loads, and writes
 * `Date.now()` rather than the newest request's timestamp: "I opened this page
 * at T" is the same claim, and doing it synchronously means the write always
 * lands before `useNavAlerts`'s own fetch resolves. `Math.max` against what is
 * already stored keeps a skewed clock from moving the mark backwards. Fails
 * quiet in Safari private mode, like the original.
 */
function useMarkFriendsSeen(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;
    const key = `platemaps:nav-seen:${userId}:friends`;
    try {
      const seen = Number(window.localStorage.getItem(key)) || 0;
      window.localStorage.setItem(key, String(Math.max(seen, Date.now())));
    } catch {
      /* ignore */
    }
  }, [userId]);
}

export function PhoneFriendsScreen() {
  const { account, isSignedIn, loading } = useAuth();

  /* The nav-variant switcher travels in `?nav=` and every link on the screen has
     to carry it or the first tap drops you back to the default. */
  const nav = useQueryParams().get("nav");
  const to = (href: string) => (nav ? `${href}?nav=${nav}` : href);

  /* Every link to a public profile from here tags `from=friends` so that
     page's back link can read "← Friends" instead of guessing. */
  const profileHref = (id: string) => {
    const params = new URLSearchParams({ from: "friends" });
    if (nav) params.set("nav", nav);
    return `/m/u/${id}?${params.toString()}`;
  };

  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [query, setQuery] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** Whose remove-confirm bubble is open — one at a time. */
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* This week | All time, for the one account on lib/forMeGate.ts' leaderboard-
     nudge list. Everyone else never fetches the weekly numbers, never sees the
     switch and gets the all-time board exactly as before. If the weekly
     numbers fail to load, the board falls back to all-time without a switch. */
  const weeklyAccess = useLeaderboardNudgeAccess();
  const weekly = useFriendsWeekly(weeklyAccess);
  const [period, setPeriod] = useState<Period>("week");
  const weeklyData = weekly.status === "ready" ? weekly.data : null;
  const weeklyPending = weeklyAccess && (weekly.status === "idle" || weekly.status === "loading");
  const board = useMemo(() => {
    if (!weeklyData || period !== "week" || !friends || !account) return null;
    const pts = new Map(weeklyData.thisWeek.map((p) => [p.id, p.points]));
    return {
      friends: friends.map((f) => ({ ...f, points: pts.get(f.id) ?? 0 })),
      you: { id: account.id, name: account.name, avatarUrl: account.avatarUrl, points: pts.get(account.id) ?? 0 },
    };
  }, [weeklyData, period, friends, account]);

  useMarkFriendsSeen(account?.id);

  const load = useCallback(() => {
    if (!isSignedIn) return;
    Promise.all([
      fetch("/api/friends/list").then((r) => r.json()),
      fetch("/api/friends").then((r) => r.json()),
    ])
      .then(([list, pending]) => {
        setFriends(list.friends ?? []);
        setIncoming(pending.incoming ?? []);
        setOutgoing(pending.outgoing ?? []);
      })
      .catch(() => {
        setFriends([]);
        setError("Couldn't load your friends. Check your connection.");
      });
  }, [isSignedIn]);

  useEffect(load, [load]);

  async function respond(requestId: string, action: "accept" | "decline") {
    setBusyId(requestId);
    try {
      const res = await fetch("/api/friends/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      if (!res.ok) throw new Error("failed");
      setIncoming((prev) => prev.filter((r) => r.id !== requestId));
      // An accept adds someone to the ranking, so it has to be re-read.
      if (action === "accept") {
        load();
        void askForPushInContext();
      }
    } catch {
      setError("Couldn't answer that request.");
    } finally {
      setBusyId(null);
    }
  }

  /* A confirm bubble, not a browser confirm(): removing someone is quiet and
     irreversible from this side — they'd have to be requested again — and a
     native dialog on a phone is a modal you dismiss without reading. The
     bubble points at the row, so you can see whom you're removing. Tapping
     Remove again while it's open closes it rather than confirming, so a
     double-tap can't remove anybody. */
  function askRemove(userId: string) {
    setConfirmingId((cur) => (cur === userId ? null : userId));
  }

  /* Not optimistic: the row (and the bubble anchored to it) stays, buttons
     disabled, until the server answers — then the row goes. */
  async function remove(userId: string) {
    if (busyId) return;
    setBusyId(userId);
    try {
      const res = await fetch("/api/friends", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) throw new Error("failed");
      setFriends((prev) => (prev ? prev.filter((f) => f.id !== userId) : prev));
    } catch {
      setError("Couldn't remove that friend.");
    } finally {
      setBusyId(null);
      setConfirmingId(null);
    }
  }

  /* The number is what is waiting on *you*; sent requests do not count. */
  const waiting = incoming.length;

  const requestsButton = (
    <button
      type="button"
      onClick={() => setSheetOpen(true)}
      aria-haspopup="dialog"
      className={`relative flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-semibold text-zinc-900 before:absolute before:left-0 before:h-6 before:w-px before:bg-[#46371940] ${FOCUS}`}
    >
      Requests
      {waiting > 0 && (
        <span className="font-mono text-sm font-bold leading-none text-[#7f2e0a]">
          {waiting}
          <span className="sr-only"> waiting on you</span>
        </span>
      )}
    </button>
  );

  const searching = query.trim() !== "";

  return (
    /* No title on screen (Calvin, 2026-12-22): the search bar is the top of the page,
       already where it holds on scroll. The heading stays for screen readers. */
    <div className="min-h-dvh pb-7 pt-[max(0px,8px_-_env(safe-area-inset-top,0px))]">
      <h1 className="sr-only">Friends</h1>

      {error && (
        <p role="alert" className="mx-4 mb-4 rounded-2xl bg-white px-4 py-3 text-sm text-zinc-700">
          {error}
        </p>
      )}

      {/* Three states, and the session has to resolve before the second and
          third can be told apart. Unlabelled skeletons say "wait" without
          committing to an answer. */}
      {loading ? (
        <div className="flex flex-col gap-2 px-4 pt-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-[74px] w-full rounded-2xl" />
          ))}
          <span className="sr-only">Loading</span>
        </div>
      ) : !isSignedIn ? (
        <div className="mx-4 mt-2 rounded-2xl bg-white px-6 py-12 text-center">
          {/* Cream disc: the mark is supplied artwork that carries its own cream
              background, so any other fill shows as a rectangle behind it. */}
          <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#F7F4EC]">
            <BrandMark className="h-10 w-auto" />
          </span>
          <p className="font-display text-lg font-semibold text-zinc-900">
            Sign in to see your friends
          </p>
          <p className="mx-auto mt-1.5 max-w-[16rem] text-sm text-zinc-500">
            Friends&apos; plates get their own feed, and you can leave each other notes.
          </p>
          <Link
            href={to("/m/account")}
            className={`mt-6 inline-flex min-h-11 items-center rounded-full bg-pm-orange px-6 text-sm font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] ${FOCUS}`}
          >
            Sign in
          </Link>
          {/* Signing in is the primary action, but a logged-out visitor still
              needs a way off this screen that isn't a dead end. */}
          <p className="mt-3 text-sm text-zinc-500">
            Or{" "}
            <Link href={to("/m/feed")} className="underline decoration-zinc-300 underline-offset-2">
              browse the public feed
            </Link>{" "}
            without an account.
          </p>
        </div>
      ) : (
        <>
          <PhoneFindFriends
            viewerId={account?.id ?? ""}
            friends={friends ?? []}
            friendIds={friends?.map((f) => f.id) ?? []}
            incomingIds={incoming.map((r) => r.userId)}
            outgoingIds={outgoing.map((r) => r.userId)}
            onSent={load}
            query={query}
            onQueryChange={setQuery}
            trailing={requestsButton}
          />

          {/* Invite a friend, 15 points each: gated inside the card (lib/forMeGate.ts isReferralUser). */}
          {!searching && <ReferralCard tree="phone" className="mx-4 mt-3" />}

          {/* Group Challenges first, above the ranking: Calvin only, renders nothing for anyone else. */}
          {!searching && <PhoneGroupsSection to={to} />}

          {/* While a search is open the ranking steps aside so results own the screen. */}
          {!searching &&
            (friends === null ? (
              <div className="mt-4 flex flex-col gap-2 px-4" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="skeleton h-[74px] w-full rounded-2xl" />
                ))}
                <span className="sr-only">Loading</span>
              </div>
            ) : friends.length === 0 ? (
              <section className="mx-4 mt-6" aria-label="Your friends">
                <h2 className="font-display pb-2.5 text-[20px] font-semibold tracking-tight text-zinc-900">
                  Your friends
                </h2>
                <div className="rounded-2xl bg-white px-4 py-4">
                  <p className="font-display text-lg font-semibold text-zinc-900">No friends yet</p>
                  <p className="mt-1 text-sm text-zinc-500">
                    Search a name above, or tap someone in{" "}
                    <Link
                      href={to("/m/feed")}
                      className={`rounded-sm underline decoration-zinc-300 underline-offset-2 ${FOCUS}`}
                    >
                      the feed
                    </Link>
                    .
                  </p>
                </div>
              </section>
            ) : (
              account && (
                weeklyPending ? null : (
                <PhoneFriendsLeaderboard
                  friends={board?.friends ?? friends}
                  you={board?.you ?? account}
                  period={
                    weeklyData
                      ? { value: period, onChange: setPeriod, scope: period === "week" ? `wk:${weeklyData.weekStart}` : "all" }
                      : undefined
                  }
                  profileHref={profileHref}
                  accountHref={to("/m/account")}
                  onAskRemove={askRemove}
                  onConfirmRemove={remove}
                  confirmingId={confirmingId}
                  onCancelConfirm={(id) => setConfirmingId((cur) => (cur === id ? null : cur))}
                  busyId={busyId}
                />
                )
              )
            ))}

          {!searching && account && (
            <p className="mt-6 px-4 text-xs leading-relaxed text-pm-grey-text">
              <Link
                href={profileHref(account.id)}
                className={`rounded-sm underline decoration-zinc-300 underline-offset-2 ${FOCUS}`}
              >
                See your public profile
              </Link>{" "}
              — what these people see when they look you up.
            </p>
          )}

          {sheetOpen && (
            <PhoneRequestsSheet
              incoming={incoming}
              outgoing={outgoing}
              busyId={busyId}
              onRespond={respond}
              onClose={() => setSheetOpen(false)}
              profileHref={profileHref}
            />
          )}
        </>
      )}
    </div>
  );
}
