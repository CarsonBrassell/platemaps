"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useAuth } from "./auth";

/**
 * The one source of truth for the notification center and every unread
 * count that mirrors it: the bell on the feed and profile, and the count on
 * the nav's Profile slot (phone and web). One module-level store, so two
 * badges on screen at once read the same rows and drop together when a row
 * is read — they cannot disagree.
 *
 * Read state lives server-side (`/api/notifications` returns it), so phone
 * and web agree on the same account. A row is unread while its newest event
 * is newer than BOTH:
 * - `seenAt` — the legacy "everything before this is read" floor
 *   (`users.notifications_seen_at`), now written only by "Mark all read";
 * - `reads[key]` — when that one row was last clicked (`notification_reads`).
 * Upvotes are grouped per plate, so the row's time is its newest upvote: a
 * fresh upvote on a plate you already read makes the row unread again.
 *
 * Clicking a row marks it read optimistically (the count drops at once), then
 * POSTs. Merely opening the center no longer reads anything.
 */

/* Local mirrors of ActivityEvent / FriendRequestSummary (src/lib/db.ts) —
   db.ts is server-only and importing it would pull the Neon driver into the
   browser bundle. */
export type NotificationActivity = {
  id: string;
  kind: "comment" | "heart" | "upvote";
  createdAt: string;
  actorName?: string;
  postId: string;
  postRestaurant?: string;
  postRestaurantId?: string;
  postDishName?: string;
  postThumbUrl?: string;
  text?: string;
};
type FriendReq = { id: string; userId: string; name: string; createdAt: string };
type Payload = {
  activity: NotificationActivity[];
  requests: FriendReq[];
  seenAt: string | null;
  /** Row key → ISO time it was last read. Missing on an older server. */
  reads?: Record<string, string>;
};

export type NotificationRow = {
  key: string;
  kind: "comment" | "heart" | "upvote" | "friend";
  at: string;
  who?: string;
  text: string;
  postId?: string;
  /** The plate's first photo, shown at the right of the row. */
  thumbUrl?: string;
  /** Upvote rows only: the plate's name for the "Upvoted by" sheet. */
  subject?: string;
  unread: boolean;
  requestId?: string;
};

function plateName(a: NotificationActivity) {
  return a.postDishName ?? a.postRestaurant ?? "plate";
}

type State = {
  userId: string | null;
  data: Payload | null;
  /** Optimistic reads not yet confirmed by a reload, epoch ms per key. */
  localReads: Record<string, number>;
  /** Optimistic "mark all read", epoch ms. */
  localFloor: number;
  /** Newest row time on show when the bell was last opened, epoch ms. The
   *  count badges only count rows newer than this; the rows themselves stay
   *  unread until clicked. Per device (localStorage), like the plate acks. */
  bellAt: number;
  /** Friend requests answered here; gone from the list at once. */
  dismissed: ReadonlySet<string>;
};

const EMPTY: State = {
  userId: null,
  data: null,
  localReads: {},
  localFloor: 0,
  bellAt: 0,
  dismissed: new Set(),
};

const bellKey = (userId: string) => `platemaps:bell-opened:${userId}`;
/* localStorage throws in Safari private mode; a count that comes back is a
   fine failure, a crashed header is not. */
function readBellAt(userId: string): number {
  try {
    return Number(window.localStorage.getItem(bellKey(userId))) || 0;
  } catch {
    return 0;
  }
}

let state: State = EMPTY;
const listeners = new Set<() => void>();

function setState(next: State) {
  state = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

let inflight: Promise<void> | null = null;

function load(): Promise<void> {
  const userId = state.userId;
  if (!userId) return Promise.resolve();
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as Payload;
      // Signed out or switched accounts while this was in the air.
      if (state.userId !== userId) return;
      setState({ ...state, data });
    } catch {
      /* offline: keep what we have */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/* One refresher for the whole app, however many badges are mounted: refetch
   when the tab comes back and every two minutes while it is visible, so an
   upvote that lands while you are elsewhere in the app shows up without a
   reload. */
let attached = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const onVisible = () => {
  if (document.visibilityState === "visible") void load();
};
function attach() {
  attached += 1;
  if (attached > 1) return;
  document.addEventListener("visibilitychange", onVisible);
  timer = setInterval(() => {
    if (document.visibilityState === "visible") void load();
  }, 120_000);
}
function detach() {
  attached -= 1;
  if (attached > 0) return;
  document.removeEventListener("visibilitychange", onVisible);
  if (timer) clearInterval(timer);
  timer = null;
}

function buildRows(s: State): NotificationRow[] {
  const data = s.data;
  if (!data) return [];
  const floor = Math.max(data.seenAt ? Date.parse(data.seenAt) || 0 : 0, s.localFloor);
  const reads = data.reads ?? {};
  const isUnread = (key: string, iso: string) => {
    const readAt = Math.max(
      floor,
      reads[key] ? Date.parse(reads[key]) || 0 : 0,
      s.localReads[key] ?? 0,
    );
    return Date.parse(iso) > readAt;
  };
  const rows: NotificationRow[] = [];

  for (const r of data.requests) {
    const key = `req:${r.id}`;
    if (s.dismissed.has(key)) continue;
    rows.push({
      key,
      kind: "friend",
      at: r.createdAt,
      who: r.name,
      text: "wants to be friends",
      unread: isUnread(key, r.createdAt),
      requestId: r.id,
    });
  }

  // One row per plate: "Carson and 3 others upvoted your Birria".
  const ups = new Map<string, NotificationActivity[]>();
  for (const a of data.activity) {
    if (a.kind === "upvote") {
      const list = ups.get(a.postId) ?? [];
      list.push(a);
      ups.set(a.postId, list);
      continue;
    }
    rows.push({
      key: a.id,
      kind: a.kind,
      at: a.createdAt,
      who: a.actorName ?? "Someone",
      text:
        a.kind === "comment"
          ? `commented on your ${plateName(a)}${a.text ? `: “${a.text.slice(0, 80)}”` : ""}`
          : `hearted your ${plateName(a)}`,
      postId: a.postId,
      thumbUrl: a.postThumbUrl,
      unread: isUnread(a.id, a.createdAt),
    });
  }
  for (const list of ups.values()) {
    // Newest first from the server, so list[0] is the latest upvoter — and
    // its time is the row's time, which is what re-opens a read row.
    const first = list[0];
    const n = list.length;
    const others =
      n === 1 ? "" : n === 2 ? `and ${list[1].actorName ?? "1 other"} ` : `and ${n - 1} others `;
    const key = `up:${first.postId}`;
    rows.push({
      key,
      kind: "upvote",
      at: first.createdAt,
      who: first.actorName ?? "Someone",
      text: `${others}upvoted your ${plateName(first)}`,
      postId: first.postId,
      thumbUrl: first.postThumbUrl,
      subject: plateName(first),
      unread: isUnread(key, first.createdAt),
    });
  }

  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** Mark one row read: the count drops now, the server hears after. */
function markRead(row: NotificationRow) {
  if (!row.unread || !state.userId) return;
  const at = Date.parse(row.at) || Date.now();
  setState({ ...state, localReads: { ...state.localReads, [row.key]: at } });
  void fetch("/api/notifications/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: [{ key: row.key, at: row.at }] }),
  }).catch(() => {});
}

/**
 * Opening the bell spends the count badges (bell and Profile slot) without
 * reading anything: rows stay under "New" until each is clicked. Row times,
 * not Date.now(), for the same clock reason as `markAllRead`.
 */
function acknowledge() {
  const userId = state.userId;
  if (!userId) return;
  const newest = buildRows(state).reduce((m, r) => Math.max(m, Date.parse(r.at) || 0), 0);
  if (newest <= state.bellAt) return;
  setState({ ...state, bellAt: newest });
  try {
    window.localStorage.setItem(bellKey(userId), String(newest));
  } catch {
    /* ignore */
  }
}

/**
 * Opening one of your plates reads every notification about it — the upvote
 * row and each comment/heart row — in one request.
 */
export function markPostRead(postId: string) {
  if (!state.userId) return;
  const rows = buildRows(state).filter((r) => r.unread && r.postId === postId);
  if (rows.length === 0) return;
  const localReads = { ...state.localReads };
  for (const r of rows) localReads[r.key] = Date.parse(r.at) || Date.now();
  setState({ ...state, localReads });
  void fetch("/api/notifications/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: rows.map((r) => ({ key: r.key, at: r.at })) }),
  }).catch(() => {});
}

/** Everything currently listed becomes read. */
function markAllRead() {
  if (!state.userId) return;
  const newest = buildRows(state).reduce((m, r) => Math.max(m, Date.parse(r.at) || 0), 0);
  // The newest listed time, not Date.now(): row times are server clock, and a
  // phone clock running fast would otherwise hide the next upvote locally.
  setState({ ...state, localFloor: newest });
  void fetch("/api/notifications/seen", { method: "POST" }).catch(() => {});
}

/** A friend request answered from the list leaves it (and the count) at once. */
function dismiss(key: string) {
  const dismissed = new Set(state.dismissed);
  dismissed.add(key);
  setState({ ...state, dismissed });
}

export function useNotifications() {
  const { account, isSignedIn } = useAuth();
  const userId = isSignedIn ? (account?.id ?? null) : null;
  const s = useSyncExternalStore(subscribe, () => state, () => EMPTY);

  useEffect(() => {
    if (!userId) return;
    // A different account (or the first badge to mount) starts from nothing,
    // so nobody inherits another account's rows or read marks.
    if (state.userId !== userId) setState({ ...EMPTY, userId, bellAt: readBellAt(userId) });
    if (!state.data) void load();
    attach();
    return detach;
  }, [userId]);

  const rows = useMemo(
    () => (userId && s.userId === userId ? buildRows(s) : []),
    [s, userId],
  );
  const unreadCount = rows.reduce((n, r) => n + (r.unread ? 1 : 0), 0);
  /* What the badges print: unread rows that arrived since the bell was last
     opened. Never more than unreadCount, so reading a row still lowers it. */
  const badgeCount = rows.reduce(
    (n, r) => n + (r.unread && (Date.parse(r.at) || 0) > s.bellAt ? 1 : 0),
    0,
  );

  return {
    signedIn: !!userId,
    loaded: !!userId && s.userId === userId && s.data !== null,
    rows,
    unreadCount,
    badgeCount,
    acknowledge,
    reload: load,
    markRead,
    markAllRead,
    dismiss,
  };
}
