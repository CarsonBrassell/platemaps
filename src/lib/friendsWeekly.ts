"use client";

import { useEffect, useState } from "react";
import type { Person } from "@/lib/leaderboardNudge";

/**
 * The friends' weekly standings (GET /api/friends/weekly), fetched once and
 * shared. The Friends-tab bubble reads it on app open and the Friends board
 * reads it for its This week view; a short cache means opening Friends right
 * after the bubble costs no second request, and a few seconds later is fresh.
 *
 * Only ever called for the gated account (useLeaderboardNudgeAccess); the
 * endpoint answers `{ enabled: false }` for anyone else and this reads that
 * as "nothing". Every failure is "failed", never a thrown error, and the UI
 * that asked simply draws what it drew before.
 */

export type WeeklyData = {
  youId: string;
  /** Viewer and friends. `points` is this week's. */
  thisWeek: Person[];
  /** The same people with last week's final points. */
  lastWeek: Person[];
  weekStart: string;
  weekEnd: number;
  now: number;
};

export type WeeklyState = { status: "idle" | "loading" | "failed" } | { status: "ready"; data: WeeklyData };

const FRESH_MS = 20_000;
let cached: { at: number; data: WeeklyData } | null = null;
let inflight: Promise<WeeklyData | null> | null = null;

type Wire = {
  enabled?: boolean;
  you?: string;
  now?: string;
  weekStart?: string;
  weekEnd?: string;
  people?: { id: string; name: string; avatarUrl?: string; thisWeek: number; lastWeek: number }[];
};

export function fetchFriendsWeekly(): Promise<WeeklyData | null> {
  if (cached && Date.now() - cached.at < FRESH_MS) return Promise.resolve(cached.data);
  if (inflight) return inflight;
  inflight = fetch("/api/friends/weekly", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<Wire>) : null))
    .then((w) => {
      if (!w || !w.enabled || !w.you || !w.people || !w.weekStart || !w.weekEnd) return null;
      const data: WeeklyData = {
        youId: w.you,
        thisWeek: w.people.map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl, points: p.thisWeek })),
        lastWeek: w.people.map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl, points: p.lastWeek })),
        weekStart: w.weekStart,
        weekEnd: Date.parse(w.weekEnd),
        now: w.now ? Date.parse(w.now) : Date.now(),
      };
      cached = { at: Date.now(), data };
      return data;
    })
    .catch(() => null)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Fetches when `enabled` turns true. `idle` until then, so a screen can tell "not asked" from "loading". */
export function useFriendsWeekly(enabled: boolean): WeeklyState {
  const [state, setState] = useState<WeeklyState>({ status: "idle" });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchFriendsWeekly().then((data) => {
      if (live) setState(data ? { status: "ready", data } : { status: "failed" });
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  /* Enabled but not answered yet is "loading"; derived, not set, so the effect
     never calls setState synchronously. */
  return enabled && state.status === "idle" ? { status: "loading" } : state;
}
