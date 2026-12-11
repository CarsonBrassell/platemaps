/*
 * Asserts the weekly friends board's window and the bubble's decisions
 * (src/lib/weekWindow.ts, src/lib/leaderboardNudge.ts).
 *
 *   npm run nudges:check
 *
 * No framework, no database, no network: the week math across both clock
 * changes, every Monday and daily case with its copy, the one-per-day and
 * mute rules, and the gate pinned in the source (Calvin only).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide, order, scenarioNudge, DEV_SCENARIOS } from "../src/lib/leaderboardNudge.ts";
import { formatCountdown, laDayKey, previousWeekStart, weekEnd, weekStart } from "../src/lib/weekWindow.ts";

let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};
const iso = (d) => d.toISOString();

/* --- the week ----------------------------------------------------------- */
t("a December Wednesday's week opens Monday 00:00 PST (08:00Z)", () => {
  const now = new Date("2026-12-09T20:00:00Z"); /* Wed 12:00 PST */
  assert.equal(iso(weekStart(now)), "2026-12-07T08:00:00.000Z");
  assert.equal(iso(weekEnd(now)), "2026-12-14T08:00:00.000Z");
  assert.equal(iso(previousWeekStart(now)), "2026-11-30T08:00:00.000Z");
});
t("Sunday 23:59:59 is still the old week, Monday 00:00:00 the new", () => {
  assert.equal(iso(weekStart(new Date("2026-12-14T07:59:59Z"))), "2026-12-07T08:00:00.000Z");
  assert.equal(iso(weekStart(new Date("2026-12-14T08:00:00Z"))), "2026-12-14T08:00:00.000Z");
});
t("the week across spring-forward is 167h, midnights stay Los Angeles midnights (2026-03-08)", () => {
  const now = new Date("2026-03-10T18:00:00Z");
  assert.equal(iso(weekStart(now)), "2026-03-09T07:00:00.000Z"); /* PDT already */
  const before = new Date("2026-03-04T18:00:00Z");
  assert.equal(iso(weekStart(before)), "2026-03-02T08:00:00.000Z"); /* PST */
  assert.equal(iso(weekEnd(before)), "2026-03-09T07:00:00.000Z");
  assert.equal((weekEnd(before) - weekStart(before)) / 3600000, 167);
});
t("the week across fall-back is 169h (2026-11-01)", () => {
  const now = new Date("2026-10-28T18:00:00Z");
  assert.equal((weekEnd(now) - weekStart(now)) / 3600000, 169);
});
t("the Los Angeles day, not the UTC day", () => {
  assert.equal(laDayKey(new Date("2026-12-09T05:00:00Z")), "2026-12-08");
});
t("countdown units", () => {
  assert.equal(formatCountdown((6 * 86400 + 23 * 3600 + 5) * 1000), "6d 23h");
  assert.equal(formatCountdown((5 * 3600 + 12 * 60) * 1000), "5h 12m");
  assert.equal(formatCountdown(42 * 60 * 1000 + 10000), "42m 10s");
  assert.equal(formatCountdown(-5), "0m 0s");
});

/* --- the decisions ------------------------------------------------------ */
const P = (id, name, points) => ({ id, name, points });
const WS = "2026-12-07T08:00:00.000Z";
const NOW = Date.parse("2026-12-09T20:00:00Z");
const END = Date.parse("2026-12-14T08:00:00Z");
const base = (thisWeek, lastWeek = []) => ({ youId: "you", thisWeek, lastWeek, weekStart: WS, weekEnd: END, now: NOW });
const snap = (orderIds, points) => ({ mondayFor: WS, snap: { week: WS, order: orderIds, points } });

t("ties put you first, then name", () => {
  assert.deepEqual(order([P("a", "Amy", 5), P("you", "Zed", 5), P("b", "Bo", 5)], "you").map((p) => p.id), ["you", "a", "b"]);
});
t("Monday, lost: names the winner, your rank, the countdown token", () => {
  const last = [P("you", "Calvin Lensink", 6), P("c", "Carson Brassell", 14), P("m", "Maya Ortiz", 11), P("j", "Jordan Pike", 9)];
  const { nudge, memory } = decide(base([], last), { mondayFor: "old" });
  assert.equal(nudge.kind, "monday");
  assert.equal(nudge.line1, "Carson won the week");
  assert.equal(nudge.line2, "You finished #4 · new week {cd} left");
  assert.equal(nudge.tone, "lose");
  assert.equal(memory.mondayFor, WS);
});
t("Monday, won", () => {
  const last = [P("you", "Calvin", 16), P("m", "Maya", 12)];
  const { nudge } = decide(base([], last), null);
  assert.equal(nudge.line1, "You won the week");
  assert.equal(nudge.line2, "Defend it · {cd} left");
  assert.equal(nudge.tone, "win");
  assert.ok(nudge.crown);
});
t("Monday shows once, and is not muted by Mute", () => {
  const last = [P("you", "Calvin", 6), P("c", "Carson", 14)];
  const first = decide(base([], last), { muted: true });
  assert.ok(first.nudge, "muted users still get Monday results");
  const again = decide(base([], last), first.memory);
  assert.equal(again.nudge, null);
});
t("a week nobody scored in has no Monday bubble", () => {
  assert.equal(decide(base([], [P("you", "A", 0), P("c", "Carson", 0)]), null).nudge, null);
});
t("no friends or no activity: nothing", () => {
  assert.equal(decide(base([P("you", "Calvin", 9)], [P("you", "Calvin", 9)]), null).nudge, null);
  assert.equal(decide(base([P("you", "A", 0), P("c", "Carson", 0)]), snap(["you", "c"], { you: 0, c: 0 })).nudge, null);
});
t("took #1 beats everything", () => {
  const { nudge } = decide(
    base([P("you", "Calvin", 13), P("c", "Carson", 11), P("m", "Maya", 9)]),
    snap(["c", "you", "m"], { c: 11, you: 8, m: 9 }),
  );
  assert.equal(nudge.line1, "You took #1 from Carson");
  assert.equal(nudge.tone, "win");
});
t("passed you: points, not plates", () => {
  const { nudge } = decide(
    base([P("m", "Maya", 12), P("c", "Carson", 11), P("you", "Calvin", 8)]),
    snap(["m", "you", "c"], { m: 12, you: 8, c: 6 }),
  );
  assert.equal(nudge.line1, "Carson passed you");
  assert.equal(nudge.line2, "You're #3 · 4 points to pass Carson");
  assert.ok(!/plate/i.test(nudge.line2));
});
t("friend took #1 from friend", () => {
  const { nudge } = decide(
    base([P("m", "Maya", 14), P("j", "Jordan", 13), P("you", "Calvin", 5)]),
    snap(["j", "m", "you"], { j: 12, m: 10, you: 5 }),
  );
  assert.equal(nudge.line1, "Maya took #1 from Jordan");
});
t("striking distance", () => {
  const { nudge } = decide(
    base([P("m", "Maya", 12), P("you", "Calvin", 6), P("c", "Carson", 4)]),
    snap(["m", "you", "c"], { m: 9, you: 6, c: 4 }),
  );
  assert.equal(nudge.line1, "6 points from #1");
});
t("last place with under a day left", () => {
  const s = { ...base([P("m", "Maya", 20), P("c", "Carson", 9), P("you", "Calvin", 3)]), now: END - 5 * 3600000 };
  const { nudge } = decide(s, snap(["m", "c", "you"], { m: 18, c: 9, you: 3 }));
  assert.equal(nudge.line1, "Last place at midnight");
  assert.equal(nudge.line2, "Carson is 6 points ahead · {cd}");
});
t("any other change still gets a bubble: who gained most", () => {
  const { nudge } = decide(
    base([P("m", "Maya", 20), P("c", "Carson", 9), P("you", "Calvin", 3)]),
    snap(["m", "c", "you"], { m: 18, c: 9, you: 3 }),
  );
  assert.equal(nudge.kind, "daily");
  assert.equal(nudge.line1, "Maya gained 2 points");
  assert.equal(nudge.line2, "You're #3 · 7 points to pass Carson");
});
t("your own gain while #1", () => {
  const { nudge } = decide(base([P("you", "Calvin", 30), P("m", "Maya", 12)]), snap(["you", "m"], { you: 22, m: 12 }));
  assert.equal(nudge.line1, "You gained 8 points");
  assert.equal(nudge.line2, "You're #1 · 18 points ahead of Maya");
  assert.equal(nudge.tone, "win");
});
t("a change after today's bubble is still news tomorrow", () => {
  const today = laDayKey(new Date(NOW));
  const prev = { ...snap(["m", "you"], { m: 12, you: 6 }), dailyDay: today };
  const later = decide(base([P("m", "Maya", 17), P("you", "Calvin", 6)]), prev);
  assert.equal(later.nudge, null);
  assert.deepEqual(later.memory.snap, prev.snap, "baseline held");
  const tomorrow = decide({ ...base([P("m", "Maya", 17), P("you", "Calvin", 6)]), now: NOW + 86400000 }, later.memory);
  assert.equal(tomorrow.nudge.line1, "Maya gained 5 points");
});
t("unchanged since the snapshot: nothing", () => {
  const { nudge } = decide(base([P("m", "Maya", 12), P("you", "Calvin", 6)]), snap(["m", "you"], { m: 12, you: 6 }));
  assert.equal(nudge, null);
});
t("one bubble a day, and Mute stops dailies", () => {
  const people = [P("m", "Maya", 12), P("c", "Carson", 11), P("you", "Calvin", 8)];
  const prev = snap(["m", "you", "c"], { m: 12, you: 8, c: 6 });
  const shown = decide(base(people), prev);
  assert.ok(shown.nudge);
  assert.equal(decide(base(people), { ...prev, dailyDay: laDayKey(new Date(NOW)) }).nudge, null);
  assert.equal(decide(base(people), { ...prev, muted: true }).nudge, null);
});
t("a new week has no daily baseline", () => {
  const people = [P("m", "Maya", 12), P("you", "Calvin", 8)];
  const { nudge } = decide(base(people, [P("m", "Maya", 0), P("you", "Calvin", 0)]), { mondayFor: WS, snap: { week: "older", order: ["you", "m"], points: {} } });
  assert.equal(nudge, null);
});
t("every dev scenario produces its bubble", () => {
  const want = {
    "monday-lost": "Carson won the week",
    "monday-won": "You won the week",
    passed: "Carson passed you",
    took1: "You took #1 from Carson",
    friend1: "Maya took #1 from Jordan",
    close: "6 points from #1",
    last: "Last place at midnight",
  };
  for (const name of DEV_SCENARIOS) assert.equal(scenarioNudge(name)?.line1, want[name], name);
  assert.equal(scenarioNudge("nope"), null);
});

/* --- the gate and the copy, pinned in source ---------------------------- */
const gate = readFileSync(new URL("../src/lib/forMeGate.ts", import.meta.url), "utf8");
const CALVIN = "940561ca-05c8-4010-b8a9-f397235378b9";
t("the gate is Calvin and no one else", () => {
  const from = gate.indexOf("LEADERBOARD_NUDGE_USER_IDS");
  const block = gate.slice(from, gate.indexOf("]);", from));
  const ids = block.match(/"[0-9a-f-]{36}"/g) ?? [];
  assert.deepEqual(ids, [`"${CALVIN}"`]);
});
t("the route checks the gate before querying", () => {
  const route = readFileSync(new URL("../src/app/api/friends/weekly/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf("isLeaderboardNudgeUser") < route.indexOf("getFriendsWeekly("));
});
t("the dev override sits behind a production check", () => {
  const c = readFileSync(new URL("../src/components/LeaderboardBubble.tsx", import.meta.url), "utf8");
  assert.ok(/NODE_ENV !== "production"[\s\S]{0,200}lbBubble/.test(c));
});
t("no 'eater' and no plates in the copy", () => {
  const src = readFileSync(new URL("../src/lib/leaderboardNudge.ts", import.meta.url), "utf8");
  const copy = src.split("\n").filter((l) => /line[12]:/.test(l)).join("\n");
  assert.ok(!/eater/i.test(src) && !/plate/i.test(copy));
});
console.log(`\n${n} checks passed`);
