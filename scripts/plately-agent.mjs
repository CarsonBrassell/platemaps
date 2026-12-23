/**
 * The waiting room between Ask Plately (local dev only) and a Haiku agent in Claude Code. See lib/platelyLocalAgent.ts.
 *
 *   node scripts/plately-agent.mjs                    wait for a craving, print it
 *   node scripts/plately-agent.mjs <id> '<json>'      answer that one, then wait for the next
 *
 * Prints one JSON line per craving, or IDLE after 90 quiet seconds (a longer wait gets moved to the background and nobody reads it).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "node_modules", ".cache", "plately-agent");
mkdirSync(DIR, { recursive: true });
const [id, json] = process.argv.slice(2);

if (id) {
  if (!/^[0-9a-f]{12}$/.test(id)) { console.log("BAD ID"); process.exit(1); }
  try { JSON.parse(json); } catch { console.log("NOT JSON, answer this id again"); process.exit(1); }
  const out = path.join(DIR, `${id}.a.json`);
  // A question that already timed out has no reader, so its answer is dropped rather than left behind.
  if (existsSync(path.join(DIR, `${id}.q.json`))) { writeFileSync(`${out}.tmp`, json); renameSync(`${out}.tmp`, out); }
}

const until = Date.now() + 90_000;
let touched = 0;
while (Date.now() < until) {
  if (Date.now() - touched > 1000) { writeFileSync(path.join(DIR, "alive"), ""); touched = Date.now(); }
  const next = readdirSync(DIR).find((f) => f.endsWith(".q.json") && f !== `${id}.q.json`);
  if (next) {
    writeFileSync(path.join(DIR, "alive"), "");
    console.log(readFileSync(path.join(DIR, next), "utf8"));
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 100));
}
console.log("IDLE");
