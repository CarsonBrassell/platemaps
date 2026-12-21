/**
 * Content-shoot scheduling: the dates and times the scheduler shows.
 *
 * The team answers "when are you free this week?" in their own words, and
 * Claude, run by Calvin on his laptop (`npm run shoots -- status`), reads the
 * replies and books (`npm run shoots -- book`). This file only formats: today's
 * date in Los Angeles, a due date, a booked time.
 *
 * Pure and import-free on purpose: `scripts/shoots.mjs` imports this file
 * directly under plain Node, the same way `aspects:preview` imports
 * `aspectScores.ts`, and client components import it too.
 */

export const SHOOT_TZ = "America/Los_Angeles";

const DAY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: SHOOT_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's date in Los Angeles, "YYYY-MM-DD". */
export function laToday(now: Date = new Date()): string {
  return DAY_FORMAT.format(now);
}

/** "2026-12-20" plus n days. Date arithmetic at UTC noon, so DST never shifts it. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isShootDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

/** "Sat, Dec 20" for a calendar date. */
export function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** "Sun, Dec 20, 10:00am–11:30am" for a booked shoot. */
export function formatBooking(start: Date, end: Date): string {
  const day = start.toLocaleDateString("en-US", { timeZone: SHOOT_TZ, weekday: "short", month: "short", day: "numeric" });
  return `${day}, ${formatTimeRange(start, end)}`;
}

/** "3:00pm–4:30pm" in Los Angeles time, for a shoot that is already known to be today. */
export function formatTimeRange(start: Date, end: Date): string {
  const time = (d: Date) =>
    d.toLocaleTimeString("en-US", { timeZone: SHOOT_TZ, hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  return `${time(start)}–${time(end)}`;
}

/** "9:41am" for a message time, or "Dec 18" if it was not today. */
export function messageTime(at: string, now: Date = new Date()): string {
  const d = new Date(at);
  if (laToday(d) === laToday(now)) {
    return d.toLocaleTimeString("en-US", { timeZone: SHOOT_TZ, hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
  }
  return d.toLocaleDateString("en-US", { timeZone: SHOOT_TZ, month: "short", day: "numeric" });
}

/** The longest reply kept. A text, not a letter. */
export const MAX_SHOOT_REPLY = 500;
