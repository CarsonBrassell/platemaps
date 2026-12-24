import Anthropic from "@anthropic-ai/sdk";
import { spendOk } from "@/lib/spendGuard";
import { askLocalAgent } from "@/lib/platelyLocalAgent";
import type { Market } from "@/lib/market";
import { promptFor, readAnswer, type Heard } from "@/lib/platelyPrompt";
import { PARSE_UNITS } from "@/lib/platelyCaps";
import type { TasteSummary } from "@/lib/platelyTaste";

/**
 * Ask Platey's ear. Claude Haiku reads what someone typed ("something brothy, pho or ribs", "pasta but make it
 * italian", typos, slang) and says what they want as a short list of alternatives. It never picks restaurants: the
 * matching stays the exact, deterministic search in `platelySample.ts`, so the answer is always checkable. Whatever
 * the model returns is validated against the app's own word lists before it is used. The one exception is `reply`, a
 * short plain sentence in Platey's own words, shown only to the person who typed.
 *
 * Server-only: the key never reaches a client. No key means `null`, and the caller falls back to the local parser.
 * Cost: see platelyCaps.ts. The client skips the call for a plain food ("tacos"). No retries: a retry is a second bill.
 */
const MODEL = "claude-haiku-5-5";

export async function parseWithHaiku(text: string, taste: TasteSummary | null = null, market: Market = "sd"): Promise<Heard | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  // The app-wide cost guard counts every paid call and trips by itself on an abnormal spike. Refused, never waved through.
  if (!(await spendOk("anthropic", PARSE_UNITS))) { console.error("[plately-ai] refused by the spend guard"); return null; }
  try {
    const client = new Anthropic({ timeout: 8_000, maxRetries: 0 });
    const res = await client.messages.create({
      model: MODEL, max_tokens: 700, thinking: { type: "disabled" }, // on by default, and it would use up max_tokens before the answer
      system: promptFor(market),
      messages: [{ role: "user", content: `${taste ? `<taste>likes: ${taste.likes.join(", ") || "none yet"}; avoids: ${taste.dislikes.join(", ") || "none yet"}</taste>\n` : ""}<craving>${text.slice(0, 120).replace(/[<>]/g, " ")}</craving>` }],
    });
    const out = res.content.find((c) => c.type === "text");
    const heard = out && out.type === "text" ? readAnswer(out.text) : null;
    if (!heard) console.error("[plately-ai] reply had no JSON");
    return heard;
  } catch (e) {
    // Only the kind of failure and its HTTP status: never the typed text.
    console.error("[plately-ai] failed:", e instanceof Error ? e.name : "unknown", (e as { status?: number })?.status ?? "no status");
    return null;
  }
}

/** The same question put to a Haiku agent on this computer: no key and no bill. Development only. */
export async function parseWithLocalAgent(text: string, taste: TasteSummary | null = null, market: Market = "sd"): Promise<Heard | null> {
  try {
    const out = await askLocalAgent(promptFor(market), text.slice(0, 120).replace(/[<>]/g, " "), taste);
    return out ? readAnswer(out) : null;
  } catch {
    return null;
  }
}
