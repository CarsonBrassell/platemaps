"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useAuth, useLeaderboardNudgeAccess } from "@/lib/auth";
import { avatarPalette, initials } from "@/lib/format";
import { fetchFriendsWeekly } from "@/lib/friendsWeekly";
import {
  decide,
  muteDaily,
  readMemory,
  scenarioNudge,
  writeMemory,
  type Nudge,
  type Person,
} from "@/lib/leaderboardNudge";
import { formatCountdown, weekEnd } from "@/lib/weekWindow";
import "@/components/leaderboardBubble.css";

/**
 * The weekly-board speech bubble: a small charcoal bubble (orange for a win)
 * just above the bottom nav with its tail on the Friends tab's icon, a red
 * mark on that tab, one line of Fraunces, a mono line with a live countdown
 * to the weekly reset, a rank chip and a close button. On the web's wide
 * layout, where Friends is a header link, the bubble hangs below it instead.
 *
 * It never blocks. The layer is click-through; only the bubble itself takes a
 * tap, and there is no backdrop. Tapping it opens Friends; the × dismisses it;
 * a daily bubble also offers "Mute daily updates" (Monday results never do).
 *
 * What it says and when is lib/leaderboardNudge.ts. It is decided once per
 * page load from the friends' weekly standings against a snapshot in
 * localStorage, and only for the account on lib/forMeGate.ts'
 * leaderboard-nudge list. Anyone else renders nothing, and the weekly
 * endpoint is not even called for them.
 *
 * Development preview: `?lbBubble=monday-lost|monday-won|passed|took1|
 * friend1|close|last` forces a scenario from seeded people on any account.
 * The branch is behind `process.env.NODE_ENV !== "production"`, which the
 * production build replaces with a constant, so it is dead code there.
 */

const TAIL_FRACTION = 0.62;
const BUBBLE_MAX = 292;
const EDGE = 12;
const GAP = 14;

/** Where the Friends tab's icon is on screen right now, if a nav is showing one. */
function findFriendsIcon(): Element | null {
  const found = document.querySelectorAll('[data-nav-icon="friends"], [data-coach="friends"]');
  for (const el of found) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

type Placement = {
  left: number;
  width: number;
  tail: number;
  below: boolean;
  /** `bottom` when the bubble sits above the tab, `top` when it hangs under it. */
  edge: number;
  badge: { left: number; top: number } | null;
};

function Face({ person, you }: { person: Person; you: boolean }) {
  const cls = `lbb-face ${you ? "lbb-face-you" : ""}`;
  return person.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={person.avatarUrl} alt="" className={cls} />
  ) : (
    <span className={`${cls} ${avatarPalette(person.name).avatarBg}`}>{initials(person.name)}</span>
  );
}

const CROWN = (
  <svg className="lbb-crown" viewBox="0 0 32 22" aria-hidden="true">
    <path d="M2 6.5 9 12 16 2l7 10 7-5.5L27.5 20h-23Z" fill="#c9591f" stroke="#232019" strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export function LeaderboardBubble({ href }: { href: string }) {
  const access = useLeaderboardNudgeAccess();
  const { account } = useAuth();
  const pathname = usePathname();
  const [shown, setShown] = useState<{ nudge: Nudge; resetAt: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [place, setPlace] = useState<Placement | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const decided = useRef(false);

  const userId = account?.id ?? null;

  /* Decide once per page load. */
  useEffect(() => {
    if (decided.current) return;
    if (process.env.NODE_ENV !== "production") {
      const forced = new URLSearchParams(window.location.search).get("lbBubble");
      if (forced) {
        decided.current = true;
        const nudge = scenarioNudge(forced);
        /* Deferred a tick, like the real path's fetch, so state is not set inside the effect body. */
        if (nudge) queueMicrotask(() => setShown({ nudge, resetAt: weekEnd().getTime() }));
        return;
      }
    }
    if (!access || !userId) return;
    decided.current = true;
    let live = true;
    fetchFriendsWeekly().then((data) => {
      if (!live || !data) return;
      const { nudge, memory } = decide({ ...data, youId: data.youId, now: Date.now() }, readMemory(userId));
      writeMemory(userId, memory);
      if (nudge) setShown({ nudge, resetAt: data.weekEnd });
    });
    return () => {
      live = false;
    };
  }, [access, userId]);

  /* On the Friends screen itself the bubble has nothing to point at. */
  const onFriends = /^\/(m\/)?friends(\/|$)/.test(pathname);
  if (onFriends && shown) setShown(null);

  /* The countdown: every 20s while days or hours remain, every second in the last hour. */
  const resetAt = shown?.resetAt ?? 0;
  useEffect(() => {
    if (!resetAt) return;
    const step = () => setNow(Date.now());
    step();
    const id = setInterval(step, resetAt - Date.now() < 3_600_000 ? 1000 : 20_000);
    return () => clearInterval(id);
  }, [resetAt]);

  /* Aim the tail at the Friends icon, and keep aiming through resizes. */
  const measure = useCallback(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const box = layer.getBoundingClientRect();
    const icon = findFriendsIcon();
    const width = Math.min(BUBBLE_MAX, box.width - EDGE * 2);
    if (!icon) {
      setPlace({ left: box.width - width - 16, width, tail: width * TAIL_FRACTION, below: false, edge: 78, badge: null });
      return;
    }
    const r = icon.getBoundingClientRect();
    const cx = r.left + r.width / 2 - box.left;
    const below = r.top - box.top < box.height / 2;
    const left = Math.min(Math.max(cx - width * TAIL_FRACTION, EDGE), box.width - width - EDGE);
    const tail = Math.min(Math.max(cx - left - 8, 22), width - 30);
    setPlace({
      left,
      width,
      tail,
      below,
      edge: below ? r.bottom - box.top + GAP : box.bottom - r.top + GAP,
      badge: { left: r.right - box.left - 6, top: r.top - box.top - 4 },
    });
  }, []);

  useLayoutEffect(() => {
    if (!shown) return;
    measure();
    window.addEventListener("resize", measure);
    const settle = window.setTimeout(measure, 400);
    return () => {
      window.removeEventListener("resize", measure);
      window.clearTimeout(settle);
    };
  }, [shown, measure]);

  if (!shown || onFriends) return null;
  const { nudge } = shown;
  const [pre, post] = nudge.line2.split("{cd}");
  const countdown = formatCountdown(shown.resetAt - now);
  const youId = account?.id ?? "you";

  const style = place
    ? ({
        left: place.left,
        width: place.width,
        [place.below ? "top" : "bottom"]: place.edge,
        "--lbb-tail": `${place.tail}px`,
        visibility: "visible",
      } as CSSProperties)
    : ({ visibility: "hidden" } as CSSProperties);

  return (
    <div ref={layerRef} className="lbb-layer">
      {place?.badge && (
        <span aria-hidden="true" className="lbb-badge" style={{ left: place.badge.left, top: place.badge.top }}>
          1
        </span>
      )}
      <div
        role="status"
        className={`lbb ${nudge.tone === "win" ? "lbb-win" : ""} ${place?.below ? "lbb-below" : ""}`}
        style={style}
      >
        <div className="lbb-in">
          <span className="lbb-faces">
            {nudge.crown && CROWN}
            {nudge.faces.map((p) => (
              <Face key={p.id} person={p} you={p.id === youId || p.id === "you"} />
            ))}
          </span>
          <div className="lbb-tx">
            <Link href={href} className="lbb-main" onClick={() => setShown(null)}>
              <span className="lbb-t1">{nudge.line1}</span>
              <span className="lbb-t2">
                {pre}
                {post !== undefined && <b>{countdown}</b>}
                {post}
              </span>
            </Link>
            {nudge.kind === "daily" && (
              <button
                type="button"
                className="lbb-mute"
                onClick={() => {
                  if (userId) muteDaily(userId);
                  setShown(null);
                }}
              >
                Mute daily updates
              </button>
            )}
          </div>
          <span className={`lbb-chip ${nudge.tone === "lose" ? "lbb-chip-red" : ""}`}>
            <span className="sr-only">Your rank </span>#{nudge.rank}
          </span>
          <button type="button" className="lbb-x" aria-label="Dismiss" onClick={() => setShown(null)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
