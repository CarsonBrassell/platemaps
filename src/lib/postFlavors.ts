import { AX, LABEL } from "@/lib/tryNext";
import { sql } from "@/lib/sqlClient";

/**
 * The "Doesn't look right?" path on a post card: the author describes the dish
 * in a sentence or two, a small model turns that into the 41 flavor scores, and
 * the row is kept in `post_flavor_notes` (one per post, upserted).
 *
 * Dish facts only. The model is told to score what is on the plate, never what
 * the person likes. Without ANTHROPIC_API_KEY this returns null and the route
 * answers 503, which is also how the UI knows to hide the button.
 *
 * Cost: roughly 700 input + 250 output tokens per recalculation, a small
 * fraction of a cent on Haiku.
 */

const MODEL = "claude-haiku-5-5";

const AXIS_NOTES: Record<string, string> = {
  spicy: "chili heat",
  sweet: "sugar, honey, sweet sauces",
  sour: "vinegar, lemon, tamarind sharpness",
  pasta: "Italian-style pasta, mac and cheese, lasagna, gnocchi",
  bitter: "char, coffee, bitter greens",
  smoky: "smoked or wood-fired flavor",
  rich: "fatty, heavy, indulgent",
  crispy: "crisp or crunchy texture",
  meat: "any meat",
  redmeat: "beef, lamb, pork",
  poultry: "chicken, duck, turkey",
  seafood: "fish and shellfish, cooked",
  rawfish: "sashimi, crudo, ceviche",
  offal: "organ meats, tripe, tongue",
  sweetheat: "sweet and spicy together",
  dessert: "a dessert",
  citrus: "lime, lemon, orange",
  funky: "fermented: kimchi, fish sauce, miso",
  allium: "garlic and onion forward",
  cheese: "cheese",
  lowslow: "slow-cooked or barbecued",
  braised: "braised or stewed",
  brothy: "soup or broth",
  warmspice: "cinnamon, cumin, curry spices",
  herbs: "fresh herbs: basil, cilantro, mint",
  carbs: "rice, potato, starch",
  drinks: "a beverage",
  brunch: "breakfast or brunch food",
  creamy: "cream, custard, smooth sauces",
  charred: "grilled marks, blistering",
  fresh: "light, fresh, raw vegetables",
  fried: "deep or pan fried",
  buttery: "butter, ghee",
  nutty: "nuts, sesame, tahini",
  pickled: "pickles, tangy brine",
  premium: "luxury ingredients",
  fruity: "fruit",
  greens: "leafy greens and vegetables",
  noodles: "Asian-style noodles: ramen, pho, pad thai, udon, lo mein (never pasta)",
  bread: "bread, dough, pastry",
  cured: "charcuterie, cured or dried meats",
};

function systemPrompt(): string {
  const axes = AX.map((k, i) => `${i}. ${LABEL[k] ?? k}: ${AXIS_NOTES[k] ?? k}`).join("\n");
  return [
    "You score one dish on 41 flavor axes, each from 0 (absent) to 10 (dominant).",
    "Judge the dish only: its ingredients, cooking method and texture, as described. Never judge quality or anyone's taste.",
    "Use 0 for anything the description gives no reason to expect. Be sparing: most dishes score above 3 on only a handful of axes.",
    "Axes, in order:",
    axes,
    `Reply with JSON only, no prose: {"s":[41 numbers in the order above]}`,
  ].join("\n");
}

/** 41 scores in AX order, or null (no key, bad reply, API error). */
export async function scoreDescription(
  dishName: string,
  restaurantName: string,
  description: string,
): Promise<number[] | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 400,
        temperature: 0,
        system: systemPrompt(),
        messages: [
          {
            role: "user",
            content: `Dish: ${dishName || "(unnamed)"}\nRestaurant: ${restaurantName || "(unknown)"}\nDescription: ${description}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: { type: string; text?: string }[] };
    const text = data.content?.find((c) => c.type === "text")?.text ?? "";
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as { s?: unknown };
    if (!Array.isArray(parsed.s) || parsed.s.length !== AX.length) return null;
    const out: number[] = [];
    for (const v of parsed.s) {
      if (typeof v !== "number" || !Number.isFinite(v)) return null;
      out.push(Math.min(10, Math.max(0, v)));
    }
    return out;
  } catch {
    return null;
  }
}

export async function saveFlavorNote(postId: string, description: string, s: number[]): Promise<void> {
  await sql`INSERT INTO post_flavor_notes (post_id, description, s, updated_at)
    VALUES (${postId}, ${description}, ${s}, now())
    ON CONFLICT (post_id) DO UPDATE SET description = EXCLUDED.description, s = EXCLUDED.s, updated_at = now()`;
}

export async function getFlavorNote(
  postId: string,
): Promise<{ description: string; s: number[]; updatedAt: string } | null> {
  const rows = await sql`SELECT description, s, updated_at FROM post_flavor_notes WHERE post_id = ${postId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    description: r.description as string,
    s: (r.s as (number | string)[]).map(Number),
    updatedAt: new Date(r.updated_at as string).toISOString(),
  };
}

/** Drop the author's cached Try next picks so the new scores are read on the next view. */
export async function dropTryNextCache(userId: string): Promise<void> {
  try {
    await sql`DELETE FROM try_next_cache WHERE user_id = ${userId}`;
  } catch {
    /* no cache table yet */
  }
}
