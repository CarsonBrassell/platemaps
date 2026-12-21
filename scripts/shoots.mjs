// Content-shoot scheduler: the half that runs on Calvin's laptop.
//
// The team marks their free times in the app (/m/shoots) after a daily push.
// Claude, in a session on this machine, reads the answers and books:
//
//   npm run shoots -- status [days]                every open shoot, who answered, and
//                                                  everyone's replies from the last few days (default 4)
//   npm run shoots -- book <shoot> <YYYY-MM-DD> <HH:MM> [minutes]
//                                                  book it (LA time) and push everyone on it
//   npm run shoots -- reopen <shoot>               drop the booking, push "needs a new time"
//   npm run shoots -- cancel <shoot>               cancel, push "is off"
//   npm run shoots -- done <shoot>                 mark it shot (no push)
//   npm run shoots -- add "<title>" <user,user> [--due YYYY-MM-DD] [--length 90]
//   npm run shoots -- history <shoot>              its full history
//   npm run shoots -- team [<username> on|off]     list or change who is on the team
//   npm run shoots -- notify                       send queued pushes now
//
// Pushes are not sent from here: that would need Apple's push key on this
// laptop. A booking is written with push_pending, then this script calls the
// live /api/cron/shoots?run=notify with CRON_SECRET (from .env.local), which
// sends it. Without CRON_SECRET the push still goes out at the next daily
// cron. APP_URL overrides https://platemaps.com.
import { sql } from "./sql-client.mjs";
import { SHOOT_TZ, dayLabel, formatBooking, laToday } from "../src/lib/shootSlots.ts";

const [cmd, ...args] = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** "2026-12-20" + "10:30" in Los Angeles -> the instant. */
function laInstant(day, hhmm) {
  const [y, m, d] = day.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  const offsetAt = (t) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: SHOOT_TZ,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
        .formatToParts(new Date(t))
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return new Date(t);
}

async function findShoot(id) {
  if (!id) fail("Which shoot? Give its id (npm run shoots -- status lists them).");
  const rows = await sql`SELECT * FROM shoots WHERE id = ${id}`;
  if (!rows.length) fail(`No shoot "${id}".`);
  return rows[0];
}

async function event(shootId, kind, detail, push) {
  await sql`
    INSERT INTO shoot_events (shoot_id, kind, detail, push_pending)
    VALUES (${shootId}, ${kind}, ${detail}, ${push})
  `;
}

async function notify() {
  const secret = process.env.CRON_SECRET;
  const base = (process.env.APP_URL ?? "https://platemaps.com").replace(/\/$/, "");
  if (!secret) {
    console.log("CRON_SECRET is not in .env.local, so the push is queued and goes out at the next daily cron.");
    return;
  }
  try {
    const res = await fetch(`${base}/api/cron/shoots?run=notify`, { headers: { Authorization: `Bearer ${secret}` } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) console.log(`Push not sent now (${res.status}); it stays queued for the next daily cron.`);
    else console.log(`Pushes sent: ${body.queued ?? 0} update(s).`);
  } catch (error) {
    console.log(`Could not reach ${base} (${error.message}); the push stays queued for the next daily cron.`);
  }
}

/**
 * `snapshot`: the schedule as JSON documents for the galaxy's "Shoot schedule"
 * section (collections `team` and `shoots` in the PlateMaps galaxy web
 * artifact). Claude writes them there with the artifact database tools after
 * a status check or a booking. Team, open and booked shoots, and shoots done
 * in the last 30 days; each person's latest reply from the last 7 days.
 */
async function snapshot() {
  const today = laToday();
  const team = await sql`
    SELECT u.id, btrim(u.name) AS name,
           EXISTS (SELECT 1 FROM push_devices d WHERE d.user_id = u.id) AS push,
           c.asked_at, c.answered_at,
           r.body AS reply, r.created_at AS reply_at
      FROM users u
      LEFT JOIN team_checkins c ON c.user_id = u.id
      LEFT JOIN LATERAL (
        SELECT body, created_at FROM team_replies t
         WHERE t.user_id = u.id AND t.created_at > now() - interval '7 days'
         ORDER BY created_at DESC LIMIT 1
      ) r ON true
     WHERE u.is_team
     ORDER BY lower(btrim(u.name))`;
  const shoots = await sql`
    SELECT s.id, s.title, s.idea_ref, s.status, s.due_date::text AS due_date, s.length_min,
           s.booked_start, s.booked_end, s.updated_at,
           coalesce(array_agg(btrim(u.name) ORDER BY lower(btrim(u.name))) FILTER (WHERE u.id IS NOT NULL), '{}') AS crew
      FROM shoots s
      LEFT JOIN shoot_people sp ON sp.shoot_id = s.id
      LEFT JOIN users u ON u.id = sp.user_id
     WHERE s.status IN ('open', 'booked') OR (s.status = 'done' AND s.updated_at > now() - interval '30 days')
     GROUP BY s.id
     ORDER BY s.booked_start NULLS LAST, s.due_date NULLS LAST, s.created_at`;
  const day = (at) => (at ? new Date(at).toLocaleDateString("en-CA", { timeZone: SHOOT_TZ }) : null);
  const out = {
    synced: new Date().toISOString(),
    today,
    team: team.map((t) => ({
      name: t.name,
      push: t.push,
      askedToday: day(t.asked_at) === today,
      answeredToday: day(t.answered_at) === today,
      reply: t.reply ?? null,
      replyAt: t.reply_at ? new Date(t.reply_at).toISOString() : null,
    })),
    shoots: shoots.map((s) => ({
      id: s.id,
      title: s.title,
      ideaRef: s.idea_ref ?? null,
      status: s.status,
      dueDate: s.due_date,
      dueLabel: s.due_date ? dayLabel(s.due_date) : null,
      lengthMin: s.length_min,
      booked: s.booked_start ? formatBooking(new Date(s.booked_start), new Date(s.booked_end)) : null,
      bookedStart: s.booked_start ? new Date(s.booked_start).toISOString() : null,
      crew: s.crew,
    })),
  };
  console.log(JSON.stringify(out, null, 2));
}

async function status() {
  const days = Math.max(1, Math.min(30, Number(args[0]) || 4));
  const today = laToday();
  const shoots = await sql`
    SELECT id, title, to_char(due_date, 'YYYY-MM-DD') AS due, length_min, status, booked_start, booked_end, updated_at
      FROM shoots WHERE status IN ('open', 'booked')
     ORDER BY due_date NULLS LAST, created_at
  `;
  const people = await sql`
    SELECT sp.shoot_id, u.id, u.name, c.answered_at
      FROM shoot_people sp
      JOIN users u ON u.id = sp.user_id AND u.is_team
      LEFT JOIN team_checkins c ON c.user_id = u.id
     ORDER BY lower(u.name)
  `;
  const replies = await sql`
    SELECT user_id, body, created_at FROM team_replies
     WHERE created_at > now() - (${days} || ' days')::interval
     ORDER BY created_at
  `;
  const at = (v) =>
    new Date(v).toLocaleString("en-US", { timeZone: SHOOT_TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  console.log(`Now in LA: ${at(new Date())}. Replies shown from the last ${days} day(s).\n`);
  if (!shoots.length) console.log("No open or booked shoots.");
  for (const s of shoots) {
    const crew = people.filter((p) => p.shoot_id === s.id);
    console.log(`${s.title}  [${s.id}]  ${s.status.toUpperCase()}  ${s.length_min} min${s.due ? `  due ${dayLabel(s.due)}` : ""}`);
    if (s.status === "booked") console.log(`  Booked: ${formatBooking(new Date(s.booked_start), new Date(s.booked_end))}`);
    for (const p of crew) {
      const answered = p.answered_at ? laToday(new Date(p.answered_at)) : null;
      const when = !answered ? "never answered" : answered === today ? "answered today" : `last answered ${dayLabel(answered)}`;
      console.log(`  @${p.name.toLowerCase()} (${when})`);
      const theirs = replies.filter((r) => r.user_id === p.id);
      if (!theirs.length) console.log("    (no replies in this window)");
      for (const r of theirs) console.log(`    ${at(r.created_at)}: "${r.body.replace(/\s+/g, " ")}"`);
    }
    if (s.status === "booked") {
      const since = new Date(s.updated_at);
      const changed = crew.filter((p) => replies.some((r) => r.user_id === p.id && new Date(r.created_at) > since));
      if (changed.length) {
        console.log(`  ! Replied after it was booked, check they can still make it: ${changed.map((p) => "@" + p.name.toLowerCase()).join(", ")}`);
      }
    }
    console.log("");
  }
  console.log("Book with: npm run shoots -- book <shoot> <YYYY-MM-DD> <HH:MM> [minutes]   (LA time, 24h)");
}

switch (cmd) {
  case "status":
  case undefined:
    await status();
    break;

  case "book": {
    const [id, day, time, minutes] = args;
    const shoot = await findShoot(id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || !/^\d{1,2}:\d{2}$/.test(time ?? "")) {
      fail("Usage: npm run shoots -- book <shoot> <YYYY-MM-DD> <HH:MM> [minutes]   (LA time, 24h)");
    }
    const length = minutes ? Number(minutes) : shoot.length_min;
    if (!Number.isInteger(length) || length < 15 || length > 600) fail("Minutes must be 15–600.");
    const start = laInstant(day, time);
    const end = new Date(start.getTime() + length * 60000);
    const when = formatBooking(start, end);
    await sql`
      UPDATE shoots SET status = 'booked', booked_start = ${start.toISOString()}, booked_end = ${end.toISOString()},
                        updated_at = now()
       WHERE id = ${shoot.id}
    `;
    // Calvin, 2026-12-19: nobody hears about a shoot except on its day. A booking
    // for a later day is silent; the 8am check-in that day tells them.
    const sameDay = laToday(start) === laToday();
    await event(shoot.id, "booked", when, sameDay);
    console.log(`Booked ${shoot.title}: ${when}${sameDay ? "" : " (no push: they hear about it at 8am that day)"}`);
    if (sameDay) await notify();
    break;
  }

  case "reopen":
  case "cancel":
  case "done": {
    const shoot = await findShoot(args[0]);
    const nextStatus = cmd === "reopen" ? "open" : cmd === "cancel" ? "cancelled" : "done";
    if (nextStatus === "open") {
      await sql`UPDATE shoots SET status = 'open', booked_start = NULL, booked_end = NULL, updated_at = now() WHERE id = ${shoot.id}`;
    } else {
      await sql`UPDATE shoots SET status = ${nextStatus}, updated_at = now() WHERE id = ${shoot.id}`;
    }
    const kind = cmd === "reopen" ? "reopened" : cmd === "cancel" ? "cancelled" : "done";
    // Only a shoot booked for today has anyone expecting it, so only that one
    // is worth a push when it moves or is called off.
    const wasToday = shoot.status === "booked" && shoot.booked_start && laToday(new Date(shoot.booked_start)) === laToday();
    const push = cmd !== "done" && wasToday;
    await event(shoot.id, kind, args.slice(1).join(" ") || null, push);
    console.log(`${shoot.title}: ${nextStatus}.${cmd !== "done" && !push ? " (no push: it wasn't booked for today)" : ""}`);
    if (push) await notify();
    break;
  }

  case "add": {
    const [title, users] = args;
    if (!title || !users) fail('Usage: npm run shoots -- add "<title>" <user,user> [--due YYYY-MM-DD] [--length 90] [--idea <galaxy idea id>]');
    const flag = (name) => {
      const i = args.indexOf(name);
      return i === -1 ? null : args[i + 1];
    };
    const due = flag("--due");
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) fail("--due must be YYYY-MM-DD.");
    const length = Number(flag("--length") ?? 90);
    const names = users.split(",").map((n) => n.trim().replace(/^@/, "").toLowerCase()).filter(Boolean);
    const found = await sql`SELECT id, name FROM users WHERE is_team AND lower(btrim(name)) = ANY(${names})`;
    const missing = names.filter((n) => !found.some((f) => f.name.trim().toLowerCase() === n));
    if (missing.length) fail(`Not on the team: ${missing.map((n) => "@" + n).join(", ")}. Add them with: npm run shoots -- team <username> on`);
    const id = `s_${crypto.randomUUID().slice(0, 8)}`;
    const idea = flag("--idea");
    await sql`INSERT INTO shoots (id, title, idea_ref, due_date, length_min) VALUES (${id}, ${title}, ${idea}, ${due}, ${length})`;
    for (const f of found) await sql`INSERT INTO shoot_people (shoot_id, user_id) VALUES (${id}, ${f.id})`;
    await event(id, "created", `${found.length} people`, false);
    console.log(`Added ${title} [${id}] for ${found.map((f) => "@" + f.name.toLowerCase()).join(", ")}. They're asked at the next morning push.`);
    break;
  }

  case "history": {
    const shoot = await findShoot(args[0]);
    const rows = await sql`
      SELECT e.created_at, e.kind, e.detail, u.name FROM shoot_events e
      LEFT JOIN users u ON u.id = e.user_id
      WHERE e.shoot_id = ${shoot.id} ORDER BY e.created_at
    `;
    console.log(`${shoot.title} [${shoot.id}]`);
    for (const r of rows) {
      const at = new Date(r.created_at).toLocaleString("en-US", { timeZone: SHOOT_TZ });
      console.log(`  ${at}  ${r.kind}${r.name ? ` by @${r.name.toLowerCase()}` : ""}${r.detail ? `  ${r.detail}` : ""}`);
    }
    break;
  }

  case "team": {
    const [username, state] = args;
    if (!username) {
      const rows = await sql`SELECT name FROM users WHERE is_team ORDER BY lower(name)`;
      console.log(rows.length ? rows.map((r) => `@${r.name.toLowerCase()}`).join("\n") : "Nobody is on the team yet.");
      break;
    }
    if (state !== "on" && state !== "off") fail("Usage: npm run shoots -- team <username> on|off");
    const rows = await sql`
      UPDATE users SET is_team = ${state === "on"}
       WHERE lower(btrim(name)) = lower(btrim(${username.replace(/^@/, "")})) RETURNING name
    `;
    if (!rows.length) fail(`No account named "${username}".`);
    console.log(`@${rows[0].name.toLowerCase()} is ${state === "on" ? "on" : "off"} the team.`);
    break;
  }

  case "notify":
    await notify();
    break;

  case "snapshot":
    await snapshot();
    break;

  default:
    fail(`Unknown command "${cmd}". See the top of scripts/shoots.mjs.`);
}
process.exit(0);
