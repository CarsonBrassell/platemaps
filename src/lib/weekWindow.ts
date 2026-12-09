/**
 * The calendar week the friends board runs on: Monday 00:00 to Sunday 23:59:59
 * in America/Los_Angeles, because PlateMaps is a San Diego product.
 *
 * Not the same thing as the site-wide board's "week" (lib/db.ts windowBounds),
 * which is a rolling seven days back from now. A rolling window has no moment
 * at which somebody wins it, and the weekly nudges need one, so this one is a
 * real week with a start, an end and a result.
 *
 * Pure and dependency-free (Intl only) so the server route, the browser and
 * scripts/check-weekly-nudges.mjs all compute the same instants. Daylight
 * saving is handled by asking Intl what the wall clock reads, never by
 * assuming an offset: a week that crosses a clock change is 167 or 169 hours
 * long and every boundary still lands on a Los Angeles midnight.
 */
export const WEEK_TZ = "America/Los_Angeles";

type Wall = { y: number; m: number; d: number; h: number; mi: number; s: number; dow: number };

const WALL = new Intl.DateTimeFormat("en-US", {
  timeZone: WEEK_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  weekday: "short",
});

const DOW: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

/** What a clock on the wall in Los Angeles reads at this instant. `dow` is 0 for Monday. */
function wallAt(date: Date): Wall {
  const parts: Record<string, string> = {};
  for (const p of WALL.formatToParts(date)) parts[p.type] = p.value;
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    h: Number(parts.hour) % 24,
    mi: Number(parts.minute),
    s: Number(parts.second),
    dow: DOW[parts.weekday] ?? 0,
  };
}

/** The instant a Los Angeles wall clock reads midnight on this date. Day overflow is normalised. */
function laMidnight(y: number, m: number, d: number): Date {
  const target = Date.UTC(y, m - 1, d, 0, 0, 0);
  let guess = target;
  /* Two passes settle it across a clock change: the first corrects by the
     offset at the guess, the second by the offset at the corrected instant. */
  for (let i = 0; i < 2; i++) {
    const w = wallAt(new Date(guess));
    const wallAsUtc = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
    guess = target - (wallAsUtc - guess);
  }
  return new Date(guess);
}

/** Monday 00:00 Los Angeles of the week containing `now`. */
export function weekStart(now: Date = new Date()): Date {
  const w = wallAt(now);
  return laMidnight(w.y, w.m, w.d - w.dow);
}

/** The first instant of the week after the one containing `now`: the board's reset. */
export function weekEnd(now: Date = new Date()): Date {
  const w = wallAt(now);
  return laMidnight(w.y, w.m, w.d - w.dow + 7);
}

/** Monday 00:00 of the week before the one containing `now`. */
export function previousWeekStart(now: Date = new Date()): Date {
  const w = wallAt(now);
  return laMidnight(w.y, w.m, w.d - w.dow - 7);
}

/** "2026-12-08" for the Los Angeles calendar day containing `now`. */
export function laDayKey(now: Date = new Date()): string {
  const w = wallAt(now);
  return `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}

/** "6d 23h", "5h 12m" or "42m 10s": time left in plain units, two at most. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds}s`;
}
