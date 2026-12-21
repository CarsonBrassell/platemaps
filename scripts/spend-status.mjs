// npm run spend:status            show 1h / 24h usage and any tripped breaker
// npm run spend:reset <service>   switch a tripped service back on now
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL);
const [cmd, service] = [process.argv[2] ?? "status", process.argv[3]];

if (cmd === "reset") {
  if (!service) throw new Error("usage: spend:reset <anthropic|email|sms|blob|blob-bytes>");
  await sql`DELETE FROM spend_breakers WHERE service = ${service}`;
  console.log(`${service}: breaker cleared.`);
} else {
  const usage = await sql`
    SELECT service,
      COALESCE(sum(units) FILTER (WHERE at > now() - interval '1 hour'), 0)::float8 AS last_hour,
      COALESCE(sum(units), 0)::float8 AS last_24h
    FROM spend_events WHERE at > now() - interval '24 hours' GROUP BY service ORDER BY service`;
  console.table(usage);
  const open = await sql`SELECT service, reason, resets_at FROM spend_breakers WHERE resets_at > now()`;
  console.log(open.length ? "TRIPPED:" : "No breaker tripped.");
  if (open.length) console.table(open);
}
