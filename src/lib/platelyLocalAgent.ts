import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { TasteSummary } from "@/lib/platelyTaste";

/**
 * Ask Plately's ear with no API key, for trying it out on one computer. A Haiku agent running in Claude Code waits on
 * a folder (`node scripts/plately-agent.mjs`); this drops each craving there and waits for the answer.
 *
 * **Never in production:** it needs a development build AND `PLATELY_LOCAL_AGENT=1`. The answer goes through the same
 * word-list checks as the paid path, so the agent can only ever pick words the app already knows.
 */
const DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "node_modules", ".cache", "plately-agent");
const WAIT_MS = 25_000;
const AWAKE_MS = 45_000; // the waiting script touches `alive` every second; an agent mid-answer goes quiet for a few

export const localAgentOn = () => process.env.NODE_ENV === "development" && process.env.PLATELY_LOCAL_AGENT === "1";

/** The agent's raw JSON text, or null when no agent is awake or it took too long. */
export async function askLocalAgent(prompt: string, text: string, taste: TasteSummary | null): Promise<string | null> {
  if (!localAgentOn()) return null;
  await mkdir(DIR, { recursive: true });
  await writeFile(path.join(DIR, "prompt.txt"), prompt);
  const seen = await stat(path.join(DIR, "alive")).catch(() => null);
  if (!seen || Date.now() - seen.mtimeMs > AWAKE_MS) return null;

  const id = randomBytes(6).toString("hex");
  const q = path.join(DIR, `${id}.q.json`), a = path.join(DIR, `${id}.a.json`);
  await writeFile(`${q}.tmp`, JSON.stringify({ id, craving: text, taste }));
  await rename(`${q}.tmp`, q); // whole or not at all
  try {
    const until = Date.now() + WAIT_MS;
    while (Date.now() < until) {
      const out = await readFile(a, "utf8").catch(() => null);
      if (out !== null) return out;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  } finally {
    await Promise.all([rm(q, { force: true }), rm(a, { force: true })]);
  }
}
