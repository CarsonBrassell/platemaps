import Anthropic from "@anthropic-ai/sdk";
import { spendOk } from "@/lib/spendGuard";

/**
 * Looks at a photo before it is stored. Posts must be food; avatars only have
 * to be safe. Server-only: the key never reaches a client.
 *
 * Failure policy: unsafe or not-food is refused. If the check itself breaks
 * (API down, timeout) the upload is refused with a try-again message rather
 * than letting an unchecked photo through. If ANTHROPIC_API_KEY is not set at
 * all the check is skipped with a loud log, so a missing env var cannot take
 * posting down — set the key in Vercel to turn the filter on.
 */
export type PhotoVerdict =
  | { ok: true }
  | { ok: false; reason: "not_food" | "unsafe" | "unavailable"; message: string };

const MODEL = "claude-haiku-5-5";

const PROMPT = `You are the photo gate for a restaurant and food app. Look at the image and answer with ONLY a JSON object:
{"safe": boolean, "food": boolean}
safe=false if it shows nudity or sexual content, graphic violence or gore, weapons, drugs, self-harm, hate symbols, or anything else dangerous or disturbing.
food=true if the main subject is food or drink: a dish, plate, meal, snack, dessert, beverage, a menu, or food on a restaurant table or counter (people or hands in frame are fine if the food is the point).
food=false for selfies, screenshots, memes, pets, scenery, products and everything else.`;

export async function checkPhoto(
  bytes: Uint8Array,
  kind: "post" | "avatar",
): Promise<PhotoVerdict> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn("[photoModeration] ANTHROPIC_API_KEY not set; photo NOT checked");
    return { ok: true };
  }
  // Cost guard: refused like any other "check unavailable", never waved through.
  if (!(await spendOk("anthropic"))) {
    return {
      ok: false,
      reason: "unavailable",
      message: "We couldn't check that photo just now. Try again in a moment.",
    };
  }
  try {
    const client = new Anthropic({ timeout: 15_000, maxRetries: 1 });
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 40,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: "image/jpeg",
                data: Buffer.from(bytes).toString("base64"),
              },
            },
            { type: "text", text: PROMPT },
          ],
        },
      ],
    });
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const match = text.match(/\{[\s\S]*\}/);
    const verdict = match ? (JSON.parse(match[0]) as { safe?: boolean; food?: boolean }) : null;
    if (!verdict || typeof verdict.safe !== "boolean" || typeof verdict.food !== "boolean") {
      throw new Error("unparseable verdict: " + text.slice(0, 80));
    }
    if (!verdict.safe) {
      return {
        ok: false,
        reason: "unsafe",
        message: "That photo can't be posted on PlateMaps. Photos have to be appropriate for everyone.",
      };
    }
    if (kind === "post" && !verdict.food) {
      return {
        ok: false,
        reason: "not_food",
        message: "PlateMaps is for food. Try a photo of your dish or drink.",
      };
    }
    return { ok: true };
  } catch (error) {
    console.error("[photoModeration] check failed", error);
    return {
      ok: false,
      reason: "unavailable",
      message: "We couldn't check that photo just now. Try again in a moment.",
    };
  }
}
