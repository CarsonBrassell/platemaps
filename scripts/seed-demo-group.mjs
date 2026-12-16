/**
 * Dev-only demo: one sample Group Challenges group with Calvin and up to four
 * of his friends. NOT run automatically. Adds rows to the challenge_group_*
 * tables only; it never touches posts, users or any existing table.
 *
 *   node --env-file=.env.local scripts/seed-demo-group.mjs          # a live round
 *   node --env-file=.env.local scripts/seed-demo-group.mjs --over   # a finished round
 *   node --env-file=.env.local scripts/seed-demo-group.mjs --remove # delete groups it made
 *   node --env-file=.env.local scripts/seed-demo-group.mjs --chat-only # only (re)add sample chat to the existing demo groups
 *
 * The sample chat lives in challenge_group_messages / challenge_group_spot_ins,
 * which cascade from challenge_groups, so --remove cleans it up too.
 */
import { randomUUID } from "node:crypto";
import { sql } from "./sql-client.mjs";

const CALVIN = "940561ca-05c8-4010-b8a9-f397235378b9";
const NAME = "Demo: Taco Tuesday Crew";

const BUBBLE_NAMES = ["Demo: Invite Bubble", "Demo: Bubble Updates", "Demo: Bubble Result"];

if (process.argv.includes("--remove")) {
  await sql`DELETE FROM challenge_groups WHERE name = ${NAME} OR name = ANY(${BUBBLE_NAMES})`;
  console.log("Removed demo groups.");
  process.exit(0);
}

/** About ten messages from the members, two of them spot suggestions (one with a couple of I'm ins). */
async function seedChat(groupId) {
  const members = await sql`
    SELECT user_id AS id FROM challenge_group_members WHERE group_id = ${groupId} AND status = 'joined' ORDER BY joined_at, user_id`;
  const ids = members.map((m) => m.id);
  const others = ids.filter((x) => x !== CALVIN);
  const pick = (i) => (others.length ? others[i % others.length] : CALVIN);
  const spots = await sql`
    SELECT id FROM restaurants WHERE listed AND cuisine ILIKE '%mexican%' ORDER BY sort_order, id LIMIT 2`;
  await sql`DELETE FROM challenge_group_messages WHERE group_id = ${groupId}`;
  const now = Date.now();
  const at = (minsAgo) => new Date(now - minsAgo * 60_000).toISOString();
  const text = [
    [pick(0), "ok the carne asada at that spot in barrio logan was actually insane", 118],
    [pick(1), "you just passed me on points, rude", 112],
    [CALVIN, "not for long, i need one more new spot", 105],
    [pick(1), "same. anything near north park??", 98],
    [pick(2), "tacos tonight? i need the taco challenge", 74],
    [pick(0), "in. leaving around 7", 41],
    [CALVIN, "lol i'm 10 min out", 22],
    [pick(1), "saving you a seat", 9],
  ];
  const made = [];
  for (const [uid, body, mins] of text) {
    const id = randomUUID();
    await sql`INSERT INTO challenge_group_messages (id, group_id, user_id, kind, body, created_at)
              VALUES (${id}, ${groupId}, ${uid}, 'text', ${body}, ${at(mins)})`;
    made.push(id);
  }
  const spotRows = [
    [pick(2), spots[0]?.id, "who wants to go here rn", 70, [pick(2), pick(0)]],
    [pick(0), spots[1]?.id, "new one for the group", 30, []],
  ];
  for (const [uid, rid, note, mins, ins] of spotRows) {
    if (!rid) continue;
    const id = randomUUID();
    await sql`INSERT INTO challenge_group_messages (id, group_id, user_id, kind, body, restaurant_id, created_at)
              VALUES (${id}, ${groupId}, ${uid}, 'spot', ${note}, ${rid}, ${at(mins)})`;
    for (const who of [...new Set(ins)]) {
      await sql`INSERT INTO challenge_group_spot_ins (message_id, user_id) VALUES (${id}, ${who}) ON CONFLICT DO NOTHING`;
    }
  }
  // Calvin last looked three hours ago, so everything from the others reads as new.
  await sql`UPDATE challenge_group_members SET last_read_at = ${at(180)} WHERE group_id = ${groupId} AND user_id = ${CALVIN}`;
  return made.length + spotRows.filter((r) => r[1]).length;
}

if (process.argv.includes("--chat-only")) {
  const groups = await sql`SELECT id FROM challenge_groups WHERE name = ${NAME}`;
  if (!groups.length) {
    console.log("No demo group found. Run without --chat-only first.");
    process.exit(1);
  }
  for (const g of groups) console.log(`Added ${await seedChat(g.id)} chat messages to /m/groups/${g.id}#chat`);
  process.exit(0);
}

/**
 * Friends-tab bubble demos (components/LeaderboardBubble.tsx). Each makes a NEW
 * group led by one of Calvin's friends, so the bubble has something to say:
 *
 *   --invite           a pending invite to Calvin  ("<Friend> invited you to Demo: Invite Bubble")
 *   --updates          a live round that started an hour ago and ends tomorrow ("started", "ends tomorrow")
 *   --result [--me]    a round that just ended, frozen with the friend (or Calvin with --me) as winner
 *
 * "Passed you" and "finished <challenge>" come from real posts, so they are not seeded.
 * After seeding, clear the seen list so the bubble shows again:
 *   localStorage.removeItem("pm-group-bubble-seen:" + <Calvin's id>)  (and the ranks key)
 * --remove deletes all of these groups.
 */
const bubbleMode = ["--invite", "--updates", "--result"].find((f) => process.argv.includes(f));
if (bubbleMode) {
  const [friend] = await sql`
    SELECT u.id, u.name FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ${CALVIN} THEN f.user_b ELSE f.user_a END
    WHERE f.user_a = ${CALVIN} OR f.user_b = ${CALVIN} ORDER BY u.name LIMIT 1`;
  if (!friend) {
    console.log("Calvin has no friends to lead the demo group.");
    process.exit(1);
  }
  const gid = randomUUID();
  const t = Date.now();
  const gname = bubbleMode === "--invite" ? BUBBLE_NAMES[0] : bubbleMode === "--updates" ? BUBBLE_NAMES[1] : BUBBLE_NAMES[2];
  await sql`DELETE FROM challenge_groups WHERE name = ${gname}`;
  const lobby = bubbleMode === "--invite";
  const start = new Date(t - (bubbleMode === "--result" ? 8 * 86_400_000 : 3_600_000)).toISOString();
  const ends = new Date(t + (bubbleMode === "--updates" ? 20 * 3_600_000 : bubbleMode === "--result" ? -3_600_000 : 7 * 86_400_000)).toISOString();
  await sql`
    INSERT INTO challenge_groups (id, name, leader_id, length_days, theme, stake_kind, invite_code, round_started_at, round_ends_at, lobby)
    VALUES (${gid}, ${gname}, ${friend.id}, 7, 'mixed', 'none', ${"demo" + gid.replace(/-/g, "").slice(0, 10)}, ${start}, ${ends}, ${lobby})`;
  await sql`INSERT INTO challenge_group_members (group_id, user_id, status, joined_at) VALUES (${gid}, ${friend.id}, 'joined', ${start})`;
  if (lobby) {
    await sql`INSERT INTO challenge_group_members (group_id, user_id, status, invited_by) VALUES (${gid}, ${CALVIN}, 'invited', ${friend.id})`;
  } else {
    await sql`INSERT INTO challenge_group_members (group_id, user_id, status, joined_at, invited_by) VALUES (${gid}, ${CALVIN}, 'joined', ${start}, ${friend.id})`;
  }
  if (bubbleMode === "--result") {
    const winner = process.argv.includes("--me") ? CALVIN : friend.id;
    await sql`
      INSERT INTO challenge_group_rounds (group_id, round_number, started_at, ends_at, winner_id, final)
      VALUES (${gid}, 1, ${start}, ${ends}, ${winner}, ${JSON.stringify([{ id: winner, points: 20 }])}::jsonb)`;
  }
  console.log(`Created ${gname} led by ${friend.name}: /m/groups/${gid}`);
  process.exit(0);
}

const friends = await sql`
  SELECT CASE WHEN user_a = ${CALVIN} THEN user_b ELSE user_a END AS id FROM friendships
  WHERE user_a = ${CALVIN} OR user_b = ${CALVIN} LIMIT 4`;
const over = process.argv.includes("--over");
const now = Date.now();
const id = randomUUID();
const start = new Date(now - (over ? 15 : 8) * 86_400_000).toISOString();
const ends = new Date(now + (over ? -1 : 6) * 86_400_000).toISOString();
await sql`
  INSERT INTO challenge_groups (id, name, leader_id, length_days, theme, stake_kind, invite_code, round_started_at, round_ends_at)
  VALUES (${id}, ${NAME}, ${CALVIN}, 14, ${"mixed"}, 'chip_in',
          ${"demo" + id.replace(/-/g, "").slice(0, 10)}, ${start}, ${ends})`;
await sql`INSERT INTO challenge_group_members (group_id, user_id, status, joined_at) VALUES (${id}, ${CALVIN}, 'joined', ${start})`;
for (const f of friends) {
  await sql`INSERT INTO challenge_group_members (group_id, user_id, status, joined_at, invited_by)
            VALUES (${id}, ${f.id}, 'joined', ${start}, ${CALVIN}) ON CONFLICT DO NOTHING`;
}
const chatCount = await seedChat(id);
console.log(`Created ${NAME} with ${friends.length} friends and ${chatCount} chat messages: /m/groups/${id}`);
