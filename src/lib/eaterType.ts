import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";

/**
 * The eight PlateMaps eater types: strongest flavor group × Explorer/Regular.
 *
 * **The group is read off the person's flavor wheel** (Calvin, 2026-11-29),
 * not off a second, smaller tagger. Until then this file ran dish names
 * through the ten-flavor tagger in lib/flavor.ts and took whichever group
 * scored above zero, so one weak "crispy" on an order of egg rolls made a
 * person with eight savory plates "The Enthusiast", whose reading opens with
 * "Your sweet tooth". The wheel already says what somebody leans toward,
 * flavor by flavor, against an ordinary menu; the type is now a summary of
 * that picture and can never contradict it.
 *
 * Pure: the caller hands in the wheel and the person's own post rows. The
 * tuning below was done against the 13 accounts that had a wheel on the day
 * (probe script, not kept); every number is a named constant so it can move
 * as the corpus grows.
 */

export type Group = "Indulgent" | "Heat & fire" | "Fresh" | "Deep & savory";

export type EaterType = {
  key: string;
  name: string;
  emoji: string;
  /** Two sentences: what their wheel leans toward (the evidence), then the reading. */
  read: string;
  group: Group;
  explorer: boolean;
  /** The wheel flavors that put them in `group`, strongest first: up to three. */
  because: string[];
  /** A second group that ran the first one close, when there is one. */
  streak: Group | null;
};

/**
 * Which wheel flavor belongs to which group, and how much it counts.
 *
 * Every one of the wheel's 41 flavors is in exactly one group, so nothing a
 * person leans toward is ignored. The weight is how much the flavor says
 * about the *group*: 1 for the ones that are unmistakable (dessert is
 * indulgent, char is fire), less for the ones that turn up everywhere.
 * Cheese, Creamy and Rich sit at 0.8 for that reason: against a menu nearly
 * everybody who posts leans toward them (a burrito is "rich", a latte is
 * "creamy"), and at full weight Indulgent swallowed five of the eight typed
 * accounts, including two whose wheels are plainly about smoke and heat.
 * Carbs and Bread, dough are the staples under most plates and count least.
 *
 * Chili heat sits with smoke, char and meat, not with the acquired tastes
 * (regrouped 2026-11-30 after the research in
 * probe/personality-types/reports/). That matches the wheel's own "Heat and
 * smoke" family, and it puts the one flavor with a replicated personality
 * finding behind it (people who like chili heat score somewhat higher on
 * sensation seeking) under the type whose reading is about intensity. The
 * fourth group is what is left: the deep, savory and grown-into flavors.
 */
export const GROUP_FLAVORS: Record<Group, Record<string, number>> = {
  Indulgent: {
    Sweet: 1, Dessert: 1, Buttery: 1, Fried: 1,
    Cheese: 0.8, Creamy: 0.8, Rich: 0.8, Crispy: 0.8, Premium: 0.8,
    Drinks: 0.6, Brunch: 0.6, Nutty: 0.6,
    Carbs: 0.5, "Bread, dough": 0.5,
  },
  "Heat & fire": {
    Spicy: 1, "Sweet heat": 1, Smoky: 1, Charred: 1, "Low and slow": 1, Braised: 1, "Red meat": 1,
    Meat: 0.8, Cured: 0.8,
    Poultry: 0.6,
  },
  Fresh: {
    "Fresh, light": 1, Greens: 1, Herbs: 1, Citrus: 1, Sour: 1, "Pickled, tangy": 1, "Raw fish": 1,
    Fruity: 0.8, Seafood: 0.8,
  },
  "Deep & savory": {
    Fermented: 1, Offal: 1, "Warm spice": 1,
    Bitter: 0.8, "Garlic, onion": 0.8, Brothy: 0.8, "World foods": 0.8,
    "Pasta, noodles": 0.6, Pasta: 0.6, Noodles: 0.6,
  },
};

/** The wheel's seven families, by flavor: how many of them a person leans into is a breadth signal. */
const FAMILIES: readonly (readonly string[])[] = [
  ["Spicy", "Smoky", "Sweet heat", "Charred", "Warm spice"],
  ["Cheese", "Creamy", "Buttery", "Rich", "Nutty", "Premium"],
  ["Meat", "Cured", "Poultry", "Offal", "Red meat", "Low and slow", "Braised"],
  ["Brunch", "Crispy", "Garlic, onion", "Pasta, noodles", "Pasta", "Noodles", "Bread, dough", "Carbs", "Fried", "Brothy", "World foods"],
  ["Bitter", "Herbs", "Fruity", "Pickled, tangy", "Greens", "Fresh, light", "Fermented", "Citrus", "Sour"],
  ["Raw fish", "Seafood"],
  ["Sweet", "Drinks", "Dessert"],
];

/**
 * Flavors most people have to grow into. Leaning toward them is the wheel's
 * own sign of an explorer. Spicy, world cuisines and seafood lead the list
 * because those are the foods that separate adventurous eaters from cautious
 * ones most sharply in the food-neophobia research (Jaeger et al. 2021,
 * 8,906 adults in five countries).
 */
const ACQUIRED = ["Spicy", "World foods", "Seafood", "Raw fish", "Offal", "Fermented", "Bitter", "Pickled, tangy", "Warm spice", "Sour"];

/** Fewer plates with a dish name than this and there is no type yet (the wheel unlocks at the same count). */
export const MIN_TYPE_PLATES = 5;
/** The winning group needs one flavor the wheel is at least this sure of (the wheel's third number; 2 = clearly). */
const SURE = 1.5;
/**
 * A flavor is named in the reading only if it pulls at least this share of
 * the group's strongest flavor. The reading used to list a group's top three
 * whatever they were, so one bowl of pho put "broth" beside the noodles that
 * had actually decided a Loyalist's type. (A two-plate minimum was tried for
 * the same complaint and taken out the same day: the hand-built snapshots
 * keep only six flavors per plate, so counting plates undercounts them.)
 */
const NAMED_AT = 0.3;
/** A group's score is its three strongest flavors, weighted like this, so one spike cannot carry it alone. */
const TOP_WEIGHTS = [0.5, 0.3, 0.2];
/** The runner-up is named as a streak when it reaches this share of the winner. */
const STREAK_AT = 0.8;
/** Explorer at or above this, Regular below. Five signals, each 0 to 1, averaged. */
const EXPLORER_AT = 0.65;

/**
 * [explorer, regular] per group. No reading names a flavor: the evidence
 * sentence in front of it does that, from the wheel.
 *
 * The names are borrowed from the Enneagram (types 7, 2, 8, 9, 4, 1, 5, 6 in
 * the order below) and the readings are written in its voice, as play. They
 * are not findings: the app has measured what a person eats, never their
 * personality, and nothing here may say or imply otherwise. The Enneagram's
 * own food material is about bingeing and restriction and is not used.
 */
const TYPES: Record<Group, [Kind, Kind]> = {
  Indulgent: [
    { key: "enthusiast", name: "The Enthusiast", emoji: "🍩", read: "You go wherever the good stuff is and rarely the same place twice. You chase joy, and life's too short for a boring plate." },
    { key: "nurturer", name: "The Nurturer", emoji: "🥞", read: "You eat the way you love: warm, generous, no pretense. People feel at home around you." },
  ],
  "Heat & fire": [
    { key: "challenger", name: "The Challenger", emoji: "🌶️", read: "You go straight for the heat and the flame. You go after intensity and never back down from it." },
    { key: "devotee", name: "The Devotee", emoji: "🍖", read: "You know your fire and you keep it lit. You're steady, easy company, and you know quality the second you taste it." },
  ],
  Fresh: [
    { key: "individualist", name: "The Individualist", emoji: "🍋", read: "You hunt bright plates in places most people walk past. You see the world a little differently, and you'd rather be original than safe." },
    { key: "purist", name: "The Purist", emoji: "🥗", read: "Clean flavors done right, every time. You hold yourself to high standards and actually live by them." },
  ],
  "Deep & savory": [
    { key: "investigator", name: "The Investigator", emoji: "🔥", read: "You order the thing nobody else at the table will, because you're curious to the core. You want to know how things work, then master them." },
    { key: "loyalist", name: "The Loyalist", emoji: "🍜", read: "Deep, savory, familiar: you value what's real and lasting, and the people you trust can always count on you." },
  ],
};
type Kind = { key: string; name: string; emoji: string; read: string };

/** How a wheel flavor is said inside a sentence. The comma names would read as two flavors in a list. */
const SAID: Record<string, string> = {
  "Pasta, noodles": "noodles",
  Pasta: "pasta",
  Noodles: "noodles",
  "Garlic, onion": "garlic",
  "Bread, dough": "bread",
  "Pickled, tangy": "pickled and tangy",
  "Fresh, light": "light plates",
  "Low and slow": "low-and-slow barbecue",
  Premium: "the premium cuts",
  Brothy: "broth",
  Fried: "fried food",
  Crispy: "crunch",
};
const STREAK_SAID: Record<Group, string> = {
  Indulgent: "an indulgent",
  "Heat & fire": "a heat-and-fire",
  Fresh: "a fresh",
  "Deep & savory": "a deep, savory",
};

/** What the type needs from a post. Oldest first. Extra columns on the row are ignored. */
export type EaterRow = {
  dish_name: string | null;
  restaurant_id: string | null;
  cuisine: string | null;
};

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const foldDish = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const listed = (names: string[]) => {
  const l = names.map((n) => SAID[n] ?? n.toLowerCase());
  return l.length <= 1 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
};

/**
 * Each group's score on this wheel, strongest first, with the flavors behind it.
 *
 * A flavor's pull is its wheel score (how far above an ordinary menu dish the
 * person sits) times how sure the wheel is of it, capped at "clearly", times
 * the group weight. Leans away count as nothing: a type is what you go
 * toward. The group score is its three strongest pulls at 0.5 / 0.3 / 0.2.
 *
 * `flavors` is what the reading may name: the pulls the wheel at least leans
 * on (sure of 1 or more) that reach `NAMED_AT` of the group's strongest, so a
 * faint third flavor is not listed beside the one that decided the type.
 *
 * Exported for the probe scripts and for anything that wants to show the
 * working; the app reads `eaterTypeOf`.
 */
export function groupScores(wheel: FlavorWheel["wheel"]): { group: Group; score: number; flavors: string[]; sure: boolean }[] {
  const at = new Map(wheel.map(([n, s, z]) => [n, { s, z }]));
  return (Object.keys(GROUP_FLAVORS) as Group[])
    .map((group) => {
      const members = GROUP_FLAVORS[group];
      const pulls = Object.entries(members)
        .map(([f, w]) => {
          const v = at.get(f);
          return { f, z: v?.z ?? 0, pull: v ? w * Math.max(0, v.s) * clamp(v.z / 2) : 0 };
        })
        .sort((a, b) => b.pull - a.pull)
        .slice(0, TOP_WEIGHTS.length);
      const top = pulls[0]?.pull ?? 0;
      return {
        group,
        score: pulls.reduce((a, p, i) => a + TOP_WEIGHTS[i] * p.pull, 0),
        flavors: pulls.filter((p) => p.pull > 0 && p.z >= 1 && p.pull >= NAMED_AT * top).map((p) => p.f),
        sure: Object.keys(members).some((f) => {
          const v = at.get(f);
          return !!v && v.s > 0 && v.z >= SURE;
        }),
      };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * How widely a person ranges, 0 to 1: three signals from where and what they
 * post, two from the wheel itself.
 *
 * - new places: the share of posts at a restaurant they had not posted before
 *   (half or fewer is 0, nine in ten is 1);
 * - variety: how rarely they post the same dish again (a fifth of plates
 *   being repeats is 0);
 * - cuisines: different cuisines per restaurant visited;
 * - families: how many of the wheel's seven families they lean into (three
 *   or fewer is 0, six is 1);
 * - acquired tastes: how many of the flavors people grow into (offal,
 *   fermented, raw fish, bitter and the like) the wheel leans toward.
 *
 * The old score also counted distance travelled and how rare each dish was.
 * Distance read 1.0 for most accounts, because one post from another city
 * saturates it, so it separated nobody. And the old total was shrunk toward
 * 0.5 and then cut at 0.5, which changes nothing: all seven of the most
 * active accounts came out Explorer.
 */
export function explorerScore(wheel: FlavorWheel["wheel"], rows: readonly EaterRow[]): number {
  let visits = 0, firsts = 0;
  const places = new Map<string, EaterRow>();
  for (const r of rows) {
    if (!r.restaurant_id) continue;
    visits++;
    if (!places.has(r.restaurant_id)) { firsts++; places.set(r.restaurant_id, r); }
  }
  const cuisines = new Set([...places.values()].map((r) => r.cuisine).filter(Boolean));
  const dishes = rows.filter((r) => r.dish_name?.trim()).map((r) => foldDish(r.dish_name!));
  const repeats = dishes.length - new Set(dishes).size;
  const leans = new Set(wheel.filter(([, s, z]) => s > 0 && z >= 1).map(([n]) => n));
  const families = FAMILIES.filter((fam) => fam.some((f) => leans.has(f))).length;
  const acquired = ACQUIRED.filter((f) => leans.has(f)).length;
  const signals = [
    visits ? clamp((firsts / visits - 0.5) / 0.4) : 0.5,
    dishes.length ? clamp(1 - repeats / dishes.length / 0.2) : 0.5,
    places.size ? clamp(cuisines.size / places.size / 0.6) : 0.5,
    clamp((families - 3) / 3),
    clamp(acquired / 4),
  ];
  return signals.reduce((a, b) => a + b, 0) / signals.length;
}

/**
 * The person's type, or null when the wheel cannot support one yet.
 *
 * Null when there is no wheel, when they have fewer than `MIN_TYPE_PLATES`
 * named plates, or when the strongest group has no flavor the wheel is sure
 * of. "No type yet" is a true answer; a type read off one plate is not.
 */
export function eaterTypeOf(wheel: FlavorWheel["wheel"] | null | undefined, rows: readonly EaterRow[]): EaterType | null {
  if (!wheel || wheel.length === 0) return null;
  if (rows.filter((r) => r.dish_name?.trim()).length < MIN_TYPE_PLATES) return null;

  const [first, second] = groupScores(wheel);
  if (!first || first.score <= 0 || !first.sure || first.flavors.length === 0) return null;

  const explorer = explorerScore(wheel, rows) >= EXPLORER_AT;
  const streak = second && second.score >= STREAK_AT * first.score ? second.group : null;
  const kind = TYPES[first.group][explorer ? 0 : 1];
  const evidence = `Your wheel leans ${listed(first.flavors)}${streak ? `, with ${STREAK_SAID[streak]} streak` : ""}.`;
  return { ...kind, read: `${evidence} ${kind.read}`, group: first.group, explorer, because: first.flavors, streak };
}
