/**
 * SAMPLE ONLY. The matching behind "Ask Platey", run on invented restaurants so the interaction can be reviewed
 * before it is wired to the real tables. The rules are the ones the real version must keep:
 *  - EXACT: a named cuisine keeps only that cuisine's group, a named dish keeps only places where that dish is
 *    central to the menu (the same idea as `centrality` in discoverFunnel.ts), never a place with one stray item.
 *  - Questions only when more than TARGET places are left, at most MAX_QUESTIONS, each one picked because it
 *    actually splits what is left (options that remove nobody are not offered).
 *  - Unknown is not a match.
 */
import { SPICY_RE } from "@/lib/dishWords";
import { milesBetween } from "@/lib/geo";
import { flavorsIn } from "@/lib/flavorWheelLive";

export const TARGET = 5;
export const MAX_QUESTIONS = 4;
export const CENTER = { lat: 32.7415, lng: -117.1297 };

/** `priced` is false when the menu prints no price and `price` is only a guess, which is never shown. */
export type SampleItem = { name: string; section: string; price: number; priced?: boolean };
export type SamplePlace = {
  id: string; name: string; lat: number; lng: number; cuisine: string; group: string; band: "$" | "$$" | "$$$";
  plate: number | null; /** Outside stars (Yelp/Google blend) and how many reviews stand behind them; used only where there is no PlateMaps score. */ stars?: number | null; reviews?: number | null; hood: string; menu: SampleItem[]; mi: number;
  /** Weekly close/open in minutes of the day, null when the hours were never fetched (~55% of real places). */
  hours: { open: number; close: number } | null;
  /** "quick" counter/takeout-first or "sit" sit-down, null when we can't tell. Unknown passes every filter. */
  style: "quick" | "sit" | null;
  /** Dishes on the menu with no meat or fish in them. */
  veg: number;
  /** Real places only: every cuisine and tag on the restaurant, as one line of text. */
  tags?: string;
};

const VEG_RE = /(margherita|caprese|burrata|ricotta|pesto|veggie|falafel|hummus|baba|tabbouleh|bean and cheese|elote|chips and guac|grilled cheese|mac and cheese|saag|naan|roti|tofu|soondubu|bibimbap|japchae|garlic knots|mozzarella|fries|onion rings|caesar salad|white pie|cannoli|tiramisu|arancini|spring rolls|summer rolls|pad see ew|basil fried rice|pineapple fried rice|green curry|red curry|panang|gnocchi|penne arrabbiata|alfredo|chile relleno)/i;
const MEAT_RE = /(chicken|beef|pork|steak|bacon|pepperoni|sausage|ham|meatball|lamb|veal|ribs?|carnitas|asada|pastor|birria|shrimp|salmon|tuna|fish|calamari|clam|vongole|oyster|lobster|branzino|katsu|tonkotsu|bolognese|carbonara|bulgogi|galbi|shawarma|gyro|supreme|hawaiian|club|reuben|meatloaf|dragon|rainbow|scampi|ceviche|poke|supreme)/i;
export const isVegDish = (name: string) => VEG_RE.test(name) && !MEAT_RE.test(name);

/** Minutes since midnight in Los Angeles, the same zone the real open-now logic uses. */
export const laMinutes = (d = new Date()) => { const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d); return +p.find((x) => x.type === "hour")!.value * 60 + +p.find((x) => x.type === "minute")!.value; };
/** true/false, or null when we don't know: unknown is kept, never dropped. */
export const openNow = (p: SamplePlace, now = laMinutes()): boolean | null => {
  if (!p.hours) return null;
  const { open, close } = p.hours;
  return close > open ? now >= open && now < close : now >= open || now < close; // small-hours wraparound
};

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const MENUS: Record<string, { sections: Record<string, string[]>; pasta?: boolean }> = {
  Italian: { sections: { Antipasti: ["Burrata", "Caprese Salad", "Arancini", "Calamari Fritti"], Pasta: ["Spaghetti Carbonara", "Fettuccine Alfredo", "Penne Arrabbiata", "Lasagna Bolognese", "Rigatoni alla Vodka", "Ravioli di Ricotta", "Linguine alle Vongole", "Gnocchi Pesto"], Secondi: ["Chicken Parmigiana", "Veal Marsala", "Branzino"], Dolci: ["Tiramisu", "Cannoli"] } },
  Pizza: { sections: { Starters: ["Garlic Knots", "Caesar Salad", "Mozzarella Sticks"], Pizza: ["Margherita Pizza", "Pepperoni Pizza", "Margherita Pizza Slice", "Sausage and Peppers Pizza", "White Pie Pizza", "Hawaiian Pizza", "Supreme Pizza"], Extras: ["Baked Ziti", "Meatball Sub"] } },
  Mexican: { sections: { Tacos: ["Carne Asada Taco", "Al Pastor Taco", "Fish Taco", "Carnitas Taco", "Birria Taco"], Burritos: ["California Burrito", "Bean and Cheese Burrito", "Carne Asada Burrito"], Plates: ["Enchiladas Rojas", "Chile Relleno", "Fajitas"], Sides: ["Chips and Guac", "Elote"] } },
  American: { sections: { Burgers: ["Classic Cheeseburger", "Bacon Burger", "Mushroom Swiss Burger", "Veggie Burger"], Sandwiches: ["Club Sandwich", "Reuben", "Grilled Cheese"], Sides: ["Fries", "Onion Rings", "Mac and Cheese"], Mains: ["Fried Chicken", "Ribeye Steak", "Meatloaf", "Baby Back Ribs", "BBQ Rib Plate"] } },
  Japanese: { sections: { Ramen: ["Tonkotsu Ramen", "Spicy Miso Ramen", "Shoyu Ramen"], Sushi: ["Salmon Nigiri", "Spicy Tuna Roll", "Dragon Roll", "Rainbow Roll"], Bowls: ["Chicken Katsu Curry", "Teriyaki Bowl"] } },
  Thai: { sections: { Noodles: ["Pad Thai", "Drunken Noodles", "Pad See Ew"], Curries: ["Green Curry", "Red Curry", "Panang Curry"], Rice: ["Basil Fried Rice", "Pineapple Fried Rice"] } },
  Chinese: { sections: { Noodles: ["Chow Mein", "Dan Dan Noodles", "Beef Chow Fun"], Mains: ["Kung Pao Chicken", "Orange Chicken", "Mapo Tofu"], Dumplings: ["Pork Dumplings", "Soup Dumplings"] } },
  Vietnamese: { sections: { Noodle: ["Pho Tai", "Pho Ga", "Bun Bo Hue", "Bun Cha"], Banh: ["Banh Mi Dac Biet", "Banh Mi Chicken"], Rolls: ["Spring Rolls", "Summer Rolls"] } },
  Korean: { sections: { BBQ: ["Bulgogi", "Galbi", "Spicy Pork"], Stews: ["Kimchi Jjigae", "Soondubu"], Rice: ["Bibimbap", "Japchae"] } },
  Indian: { sections: { Curries: ["Chicken Tikka Masala", "Saag Paneer", "Lamb Vindaloo"], Breads: ["Garlic Naan", "Roti"], Rice: ["Chicken Biryani"] } },
  Mediterranean: { sections: { Plates: ["Chicken Shawarma Plate", "Falafel Plate", "Lamb Gyro"], Mezze: ["Hummus", "Baba Ganoush", "Tabbouleh"] } },
  Seafood: { sections: { Raw: ["Oysters", "Ceviche", "Poke Bowl"], Mains: ["Grilled Salmon", "Fish and Chips", "Shrimp Scampi Linguine", "Lobster Roll"] } },
};
const GROUP: Record<string, string> = { Italian: "italian", Pizza: "italian", Mexican: "mexican", American: "american", Japanese: "asian", Thai: "asian", Chinese: "asian", Vietnamese: "asian", Korean: "asian", Indian: "asian", Mediterranean: "med", Seafood: "seafood" };
const COUNTS: [string, number][] = [["Italian", 26], ["Pizza", 14], ["Mexican", 40], ["American", 34], ["Japanese", 18], ["Thai", 12], ["Chinese", 14], ["Vietnamese", 8], ["Korean", 8], ["Indian", 8], ["Mediterranean", 12], ["Seafood", 10]];
const FIRST: Record<string, string[]> = {
  Italian: ["Luca's", "Nonna's", "Casa", "Bella", "Rosa's", "Vinny's", "Little Italy", "Piazza"],
  Pizza: ["Vinny's", "Lucky", "Corner", "Slice of", "Big Tony's", "Mama's", "Brooklyn"],
  Mexican: ["El", "Don", "Casa", "Tio's", "La", "Los Primos", "Rosa's"],
  American: ["Harbor", "Corner", "Old Town", "Sunset", "Big Sam's", "Pacific", "Main Street"],
  Japanese: ["Tokyo", "Sakura", "Koi", "Blue Fin", "Zen", "Kyoto"],
  Thai: ["Siam", "Lotus", "Bangkok", "Jasmine", "Basil"],
  Chinese: ["Golden", "Lucky", "Dragon", "Jade", "Little Wok"],
  Vietnamese: ["Pho Hoa", "Pho Real", "Saigon", "Hanoi", "Lotus", "Pho 79", "Hue"],
  Korean: ["Seoul", "Gangnam", "Kimchi", "Hanok", "Ssam"],
  Indian: ["Taj", "Spice Route", "Mumbai", "Delhi", "Saffron"],
  Mediterranean: ["Olive", "Aegean", "Cedar", "Santorini", "Falafel"],
  Seafood: ["Harbor", "Blue Crab", "Pacific", "Salty", "Captain's"],
};
const LAST: Record<string, string[]> = { Italian: ["Trattoria", "Osteria", "Kitchen", "Cucina"], Pizza: ["Pizzeria", "Slice House", "Pie Co."], Mexican: ["Taqueria", "Cantina", "Cocina"], American: ["Grill", "Diner", "Burger Co.", "Tavern"], Japanese: ["Ramen", "Sushi", "Izakaya"], Thai: ["Thai", "Noodle House"], Chinese: ["Wok", "Kitchen", "Garden"], Vietnamese: ["Pho", "Noodle Bar", "Kitchen"], Korean: ["BBQ", "Kitchen"], Indian: ["Tandoor", "Curry House"], Mediterranean: ["Grill", "Cafe"], Seafood: ["Fish House", "Oyster Bar"] };
const HOODS = ["North Park", "Hillcrest", "University Heights", "South Park", "Normal Heights", "Golden Hill", "Little Italy", "Kensington", "Mission Hills", "East Village"];

/** The sample corpus: 214 places around North Park, the same every load. */
export function samplePlaces(): SamplePlace[] {
  const r = rng(42);
  const out: SamplePlace[] = [];
  let n = 0;
  for (const [cuisine, count] of COUNTS) {
    for (let i = 0; i < count; i++) {
      const spec = MENUS[cuisine];
      // Italian: most are pasta kitchens; a few are pizza-first places with a single pasta item.
      const pastaKitchen = cuisine === "Italian" ? i % 26 < 20 : false;
      const menu: SampleItem[] = [];
      const pm = 0.55 + r() * 1.05; // some kitchens are cheap, some are not
      const nicer = r() < 0.15; // a few are a nicer sit-down dinner
      for (const [section, items] of Object.entries(spec.sections)) {
        let pool = [...items];
        if (cuisine === "Italian" && !pastaKitchen && section === "Pasta") pool = pool.slice(0, 1);
        if (cuisine === "Italian" && !pastaKitchen && section === "Antipasti") pool = ["Margherita Pizza", "Pepperoni Pizza", "Garlic Knots", ...pool];
        if (cuisine === "Pizza" && section === "Extras" && r() < 0.5) pool = ["Spaghetti and Meatballs"];
        const take = Math.max(1, Math.round(pool.length * (0.6 + r() * 0.4)));
        pool.sort(() => r() - 0.5).slice(0, take).forEach((name) => menu.push({ name, section, price: Math.max(4, Math.round((((8 + r() * 12) * pm + (cuisine === "Italian" ? 5 : 0)) * (nicer ? 1.5 : 1) + (nicer ? 8 : 0)) * 2) / 2) }));
      }
      let lat = 0, lng = 0;
      do { // rejection sampling keeps invented places on land: not in the bay, the ocean or Mission Bay
        const a = r() * 6.283, d = Math.sqrt(r());
        lat = CENTER.lat + Math.sin(a) * d * 0.085; lng = CENTER.lng + Math.cos(a) * d * 0.115;
      } while ((lat < 32.714 && lng < -117.143) || lng < -117.236 || (lat > 32.755 && lng < -117.20) || lat < 32.665);
      const priceAvg = menu.reduce((s, m) => s + m.price, 0) / menu.length;
      const openH = [7, 8, 10, 11, 11, 12, 16, 17][Math.floor(r() * 8)], span = [8, 10, 11, 12, 14][Math.floor(r() * 5)];
      const known = r() < 0.45, styleKnown = r() < 0.7;
      out.push({
        hours: known ? { open: openH * 60, close: ((openH + span) % 24) * 60 } : null,
        style: !styleKnown ? null : priceAvg < 13 || (priceAvg < 17 && r() < 0.5) ? "quick" : "sit",
        veg: menu.filter((m) => isVegDish(m.name)).length,
        id: `s${n++}`, name: `${FIRST[cuisine][Math.floor(r() * FIRST[cuisine].length)]} ${LAST[cuisine][Math.floor(r() * LAST[cuisine].length)]}`,
        lat, lng, cuisine, group: GROUP[cuisine], band: priceAvg < 14 ? "$" : priceAvg < 20 ? "$$" : "$$$",
        plate: r() < 0.55 ? Math.round(62 + r() * 32) : null, hood: HOODS[Math.floor(r() * HOODS.length)], menu,
        mi: milesBetween(CENTER, { lat, lng }),
      });
    }
  }
  const seen = new Map<string, number>();
  for (const pl of out) { const k = pl.name; const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); if (n > 1) pl.name = `${k} ${pl.hood}`; }
  const seen2 = new Set<string>();
  for (const pl of out) { let nm = pl.name, i = 2; while (seen2.has(nm)) nm = `${pl.name} #${i++}`; pl.name = nm; seen2.add(nm); }
  return out;
}

/* ---- Reading the sentence ---- */
export const CUISINE_WORDS: Record<string, string> = { italian: "italian", mexican: "mexican", american: "american", asian: "asian", thai: "asian", chinese: "asian", japanese: "asian", korean: "asian", vietnamese: "asian", indian: "asian", mediterranean: "med", greek: "med", seafood: "seafood", pizza: "italian" };
export const DISHES: { word: string; re: RegExp; label: string }[] = [
  { word: "pasta", re: /\b(pasta|spaghetti|fettuccine|penne|lasagna|ravioli|rigatoni|linguine|gnocchi|carbonara)\b/i, label: "pasta" },
  { word: "pizza", re: /\bpizza\b/i, label: "pizza" },
  { word: "taco", re: /\btacos?\b/i, label: "tacos" },
  { word: "burrito", re: /\bburritos?\b/i, label: "burritos" },
  { word: "burger", re: /\b(?:ham|cheese|bacon|turkey|veggie|chicken|double|triple|slider|smash)?burgers?\b/i, label: "burgers" },
  { word: "ramen", re: /\bramen\b/i, label: "ramen" },
  { word: "sushi", re: /\b(sushi|nigiri|roll)\b/i, label: "sushi" },
  { word: "ribs", re: /\bribs?\b/i, label: "ribs" },
  { word: "pho", re: /\b(pho|phở)\b/i, label: "pho" },
  { word: "curry", re: /\bcurry|curries\b/i, label: "curry" },
  { word: "noodle", re: /\b(noodles?|pad thai|chow mein|ramen|pho)\b/i, label: "noodles" },
];
export const dishMatches = (name: string, section: string, word: string) => { const d = DISHES.find((x) => x.word === word); return !!d && (d.re.test(name) || d.re.test(section)); };
export type Parsed = { terms: string[]; cuisine: string | null; cuisineLabel: string | null; dish: string | null; dishLabel: string | null; spicy: boolean; band: string | null;
  /** Set by platelyUnderstand: any dish will do, a neighborhood (stored names) to stay in, menu words to leave out, a diet. */
  any?: boolean; named?: boolean; exact?: string; mods?: string[]; best?: boolean; skip?: string; hood?: string[]; not?: string[]; diet?: "veg" | "vegan" | null };
const STOP = new Set(["i","want","some","the","a","an","near","me","in","at","for","find","get","good","best","food","place","places","to","eat","of","and","with","open","late","cheap","spicy","nearby","around","my","craving","something","restaurant","restaurants",
  "cheep","budget","inexpensive","affordable","yummy","tasty","delicious","great","nice","easy","quick","nearbye","close","here","anything","whatever","somewhere","hungry","that","thats","that's","are","is","im","i'm","really","please","give","show"]);
const CHEAP_RE = /\b(cheap|cheep|budget|inexpensive|affordable)\b/;
/** They already said how far: "near me", "nearby", "close by". */
export const NEAR_RE = /\b(near ?bye?|near me|close ?by|close to me|around here)\b/i;
let VOCAB: string[] | null = null;
const vocab = () => VOCAB ??= [...new Set([
  ...Object.keys(CUISINE_WORDS), ...DISHES.flatMap((d) => [d.word, d.label]),
  ...Object.values(MENUS).flatMap((m) => Object.values(m.sections).flat()).flatMap((n) => n.toLowerCase().split(/[^a-z]+/)),
].filter((w) => w.length >= 3 && !STOP.has(w)))];
function editDistance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
/** "phoo", "pasat", "italain": a word we don't know, one or two letters off a word we do, is read as that word. */
/** Words real menus carry. Set by platelyUnderstand when the places load: a real word is never "corrected" into another ("salmon" into "saloon"). */
const FOOD_WORDS = /^(salmon|shrimp|steak|chicken|brisket|oysters?|lobster|crab|calamari|tuna|bagels?|croissants?|sandwich(?:es)?|salad|wings?|nachos?|quesadillas?|burritos?|tacos?|fries|soup|stew|curry|kebabs?|falafel|hummus|gyros?|waffles?|pancakes?|omelet|benedict|bowls?|sushi|sashimi|ramen|noodles?|dumplings?|gelato|sorbet|dessert|cheesecake|donuts?|muffins?|pastry|pastries|bakery|coffee|latte|boba|smoothie|hotdogs?|sliders?|tamales?|enchiladas?|empanadas?|ceviche|poke|gnocchi|risotto|lasagna|calzone|tiramisu|paella|tapas|mimosas?|margaritas?|cocktails?|burgers?|cheeseburgers?|hamburgers?)$/i;
let PROTECT: ReadonlySet<string> = new Set();
export const protectWords = (w: ReadonlySet<string>) => { PROTECT = w; };
function fixSpelling(s: string) {
  const V = vocab();
  return s.split(/([^a-z']+)/).map((tok) => {
    if (tok.length < 4 || !/^[a-z']+$/.test(tok) || STOP.has(tok) || PROTECT.has(tok) || PROTECT.has(tok.replace(/s$/, "")) || FOOD_WORDS.test(tok) || V.includes(tok) || V.includes(tok.replace(/s$/, ""))) return tok;
    const lim = tok.length >= 7 ? 2 : 1; let best: string | null = null, bd = 9;
    for (const w of V) { if (w[0] !== tok[0] || Math.abs(w.length - tok.length) > lim) continue; const e = editDistance(tok, w); if (e <= lim && e < bd) { best = w; bd = e; } }
    return best ?? tok;
  }).join("");
}
const fold = (q: string) => q.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0111/g, "d").toLowerCase();

export function parseCraving(q: string): Parsed {
  const s = fixSpelling(fold(q));
  let cuisine: string | null = null, cuisineLabel: string | null = null;
  for (const [w, g] of Object.entries(CUISINE_WORDS)) if (new RegExp(`\\b${w}\\b`).test(s)) { cuisine = g; cuisineLabel = w[0].toUpperCase() + w.slice(1); break; }
  const dish = DISHES.find((d) => d.re.test(s)) ?? null;
  const known = new Set([...Object.keys(CUISINE_WORDS)]);
  const words = s.split(/[^a-z0-9']+/).filter((w) => w.length > 2 && !STOP.has(w) && !known.has(w));
  const terms = dish ? [] : words;
  // The dish word they really typed, when it is one specific food inside a group ("lasagna" in pasta): the group is not enough.
  const typed = dish ? words.find((w) => dish.re.test(w) && w.replace(/s$/, "") !== dish.word && !w.replace(/s$/, "").endsWith(dish.word) && w !== dish.label && !GENERIC_IN_GROUP.has(w)) : undefined;
  // Words that say WHICH one ("garlic" noodles, "kimchi" fried rice): all of them must be in the dish too.
  const mods = dish ? words.filter((w) => !dish.re.test(w) && !MOD_SKIP.has(w) && !DESCRIPTORS.has(w)) : [];
  return { terms, cuisine, cuisineLabel, dish: dish?.word ?? null, dishLabel: dish?.label ?? null, spicy: /\bspicy\b/.test(s), band: CHEAP_RE.test(s) ? "$" : null, ...(typed ? { exact: typed.replace(/s$/, "") } : {}), ...(mods.length ? { mods } : {}) };
}

/** "pho or some ribs" is two cravings, and either one is a hit. Splits on "or" and keeps what each side asks for. */
export function parseCravings(q: string): Parsed[] {
  const clean = q.replace(/\s+/g, " ").trim().slice(0, 120);
  const parts = clean.split(/\s+or\s+|\s*[\/|]\s*/i).map((x) => x.trim()).filter(Boolean);
  const alts: Parsed[] = [];
  for (const part of parts) alts.push(...splitPart(part));
  const seen = new Set<string>();
  const out = alts.filter((a) => (a.cuisine || a.dish || a.terms.length) && !seen.has(altLabel(a)) && seen.add(altLabel(a)));
  return out.length ? out.slice(0, 4) : [parseCraving(clean)];
}
/** "pho and ribs", "tacos, pizza", "italian and thai": two different dishes or cuisines in one breath are two cravings. */
function splitPart(part: string): Parsed[] {
  const s = fixSpelling(fold(part));
  let hit = DISHES.filter((d) => d.re.test(s));
  if (hit.length > 1) hit = hit.filter((d) => d.word !== "noodle");
  if (hit.length >= 2) return hit.map((d) => parseCraving(hit.filter((o) => o !== d).reduce((t, o) => t.replace(new RegExp(o.re.source, "gi"), " "), s)));
  if (hit.length === 0) {
    const groups = new Map<string, string[]>();
    for (const [w, g] of Object.entries(CUISINE_WORDS)) if (new RegExp(`\\b${w}\\b`).test(s)) groups.set(g, [...(groups.get(g) ?? []), w]);
    if (groups.size >= 2) return [...groups.entries()].map(([g]) => parseCraving([...groups.entries()].filter(([o]) => o !== g).flatMap(([, ws]) => ws).reduce((t, w) => t.replace(new RegExp(`\\b${w}\\b`, "g"), " "), s)));
  }
  return [parseCraving(part)];
}
export const altLabel = (a: Parsed) => a.dishLabel ?? (a.terms.join(" ") || a.cuisineLabel || "that");

const DISH_CUISINES: Record<string, string[]> = { pasta: ["Italian"], pizza: ["Pizza", "Italian"], taco: ["Mexican"], burrito: ["Mexican"], burger: ["American"], ribs: ["American", "Korean"], ramen: ["Japanese"], sushi: ["Japanese"], pho: ["Vietnamese"], curry: ["Indian", "Thai", "Japanese"], noodle: ["Thai", "Chinese", "Vietnamese", "Japanese", "Korean"] };

/**
 * Does this place really serve the craving? Three independent signals, any one is enough, because each fails alone
 * (a place can be NAMED for the dish and list it under "Noodles"; a Vietnamese kitchen's pho can be two lines of a
 * short menu; a long menu with one stray item should still NOT count):
 *   name     the dish is in the restaurant's name ("Pho Hoa")
 *   cuisine  the cuisine IS the dish's home and the menu has at least one
 *   menu     two or more dishes of it making up a real share of the menu, or a section named for it
 * Free words we don't know ("birria", "dumplings") are searched the same way across name, cuisine and every dish.
 */
/** Upgrades, add-ons, sides and party trays ("Ramen noodle (Upgrade) $1") are menu lines, not the dish someone is craving. */
export const isAddOn = (m: SampleItem) => /\b(cook ?books?|gift ?cards?|merch\w*|t-?shirts?|apparel|hats?|mugs?|stickers?|books?|retail|gift certificates?|e-?gift)\b/i.test(m.name + " " + m.section) || /\b(upgrade|add[- ]?ons?|extras?|substitut\w*|side of|extra order|party|catering|trays?)\b/i.test(m.name) || /\b(add[- ]?ons?|extras?|sides?|upgrades?|modifiers?|catering|party)\b/i.test(m.section);

/** The dishes of this place that answer one craving: the named dish, or the free words, never add-ons. */
/** One test for "is this menu line the dish they asked for": the dish (or all its words), the specific word they typed, every modifier. Used by fit, by the dish shown, and by ranking, so they cannot disagree. */
export function itemTest(a: Parsed): ((m: SampleItem) => boolean) | null {
  const d = a.dish ? DISHES.find((x) => x.word === a.dish) ?? null : null;
  const core = a.terms.length > 1 && a.terms.some((t) => !DESCRIPTORS.has(t)) ? a.terms.filter((t) => !DESCRIPTORS.has(t)) : a.terms;
  const word = (t: string) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ ([a-z]{2,})s$/i, " $1s?").replace(/ /g, "[\\s&']+(?:and\\s+|n\\s+)?")}`, "i"); // "fish tacos" matches "Fish Taco"
  const termRes = core.map(word), exact = a.exact ? word(a.exact) : null, mods = (a.mods ?? []).map(word);
  if (!d && !termRes.length) return null;
  const alt = new RegExp(`\\b(veggie|vegan|vegetarian|impossible|beyond|plant[- ]based|gluten[- ]free${a.dish === "burger" ? "|turkey|chicken|salmon|tuna|ahi|lamb|bison|turkey" : ""})\\b`, "i"); // a plain burger is beef
  const asksAlt = !!a.diet || (a.terms.concat(a.mods ?? [])).some((t) => alt.test(t));
  return (m) => {
    const txt = (r: RegExp) => r.test(m.name) || r.test(m.section);
    if (d ? !(d.re.test(m.name) || d.re.test(m.section)) : !termRes.every(txt)) return false;
    const nm = (r: RegExp) => r.test(m.name); // the word that says WHICH one must be in the dish's own name ("Fish Taco", not a shrimp taco in the Fish section)
    if (exact && !nm(exact)) return false;
    if (mods.length && !mods.every(nm)) return false;
    return asksAlt || !alt.test(m.name); // a plain ask never shows the veggie or gluten-free version
  };
}
/** "fish tacos": when some dishes carry the phrase in their own name, only those count (a shrimp taco under a Fish section does not). */
export function nameFirst(items: SampleItem[], a: Parsed): SampleItem[] {
  const ph = a.terms.filter((t) => / /.test(t)); if (!ph.length) return items;
  const res = ph.map((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s&']+(?:and\\s+|n\\s+)?").replace(/([a-z]{3})s$/i, "$1s?")}`, "i"));
  const named = items.filter((m) => res.every((r) => r.test(m.name)));
  return named.length ? named : items;
}
export function matchedItems(p: SamplePlace, a: Parsed): SampleItem[] {
  const out = matchedItemsAny(p, a);
  // "spicy wings": only the wings the menu itself calls hot (name or section), not every wing on it.
  return a.spicy && out.length ? out.filter((m) => SPICY_RE.test(m.name) || SPICY_RE.test(m.section)) : out;
}
function matchedItemsAny(p: SamplePlace, a: Parsed): SampleItem[] {
  const test = itemTest(a); if (!test) return [];
  const d = a.dish ? DISHES.find((x) => x.word === a.dish) : null;
  const all = p.menu.filter((m) => !isAddOn(m) && test(m));
  const named = d ? all.filter((m) => d.re.test(m.name)) : all;
  return nameFirst(named.length ? named : all, a); // a line called a burger beats a steak sandwich that only sits in the Burgers section
}

export function fitPlace(p: SamplePlace, parsed: Parsed): { ok: boolean; best: SampleItem | null; via: "name" | "cuisine" | "menu" | null } {
  const d = parsed.dish ? DISHES.find((x) => x.word === parsed.dish)! : null;
  const core = parsed.terms.length > 1 && parsed.terms.some((t) => !DESCRIPTORS.has(t)) ? parsed.terms.filter((t) => !DESCRIPTORS.has(t)) : parsed.terms; // "crispy fish sandwich": the fish sandwich is the dish, crispy is how
  const termRes = core.map((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"));
  const test = itemTest(parsed); const matches = (m: SampleItem) => !!test && test(m);
  const hit0 = p.menu.filter((m) => !isAddOn(m) && matches(m) && (!parsed.spicy || SPICY_RE.test(m.name) || SPICY_RE.test(m.section)));
  const hit = nameFirst(d && hit0.some((m) => d.re.test(m.name)) ? hit0.filter((m) => d.re.test(m.name)) : hit0, parsed);
  const best = [...hit].sort((a, b) => b.price - a.price)[0] ?? null;
  const share = hit.length / Math.max(1, p.menu.length);
  const nameHit = d ? d.re.test(p.name) : termRes.some((r) => r.test(p.name));
  const cuisineHit = d ? (DISH_CUISINES[d.word] ?? []).includes(p.cuisine) : termRes.some((r) => r.test(p.cuisine));
  const sectionNamed = d ? p.menu.some((m) => d.re.test(m.section) && p.menu.filter((x) => x.section === m.section).length >= 3) : false;
  // A named food needs the food itself on the menu: a place that only SOUNDS right (its name, its cuisine) is dropped, never shown with some other dish.
  if (!parsed.named && hit.length === 0) return { ok: false, best: null, via: null };
  if (nameHit) return { ok: true, best, via: "name" };
  if (cuisineHit && (hit.length >= 1 || !d)) return { ok: true, best, via: "cuisine" };
  if (!d && hit.length >= 1) return { ok: true, best, via: "menu" }; // a named dish we have no rule for ("birria"): one real menu item is a real hit
  if (hit.length >= 2 && (sectionNamed || share >= 0.15)) return { ok: true, best, via: "menu" };
  return { ok: false, best, via: null };
}
export const dishCentral = (p: SamplePlace, word: string) => fitPlace(p, { terms: [], cuisine: null, cuisineLabel: null, dish: word, dishLabel: null, spicy: false, band: null });

const NOT_A_MEAL = /\b(drinks?|beverages?|beers?|wines?|cocktails?|sodas?|juices?|coffees?|espresso|teas?|boba|smoothies?|shakes?|milk|water|lemonade|desserts?|sweets?|ice cream|sides?|sauces?|dips?|kids?|appetizers?|starters?|snacks?|a la carte|toppings?|merch\w*|gift cards?|bottles?|cans?|draft|happy hour|bakery|pastr\w+|by the (?:pound|slice))\b/i;
/** Dishes someone could call a meal: no drinks, sides, desserts or add-ons. What an open craving ("anything good") is shown and priced by. */
export const meals = (p: SamplePlace): SampleItem[] => p.menu.filter((m) => m.price >= 5 && !isAddOn(m) && !NOT_A_MEAL.test(m.name) && !NOT_A_MEAL.test(m.section));

/** What the craving costs here: the average price of the dishes that matched it (or of the whole menu). */
export function cravingPrice(p: SamplePlace, word: string | null, terms: string[] = []): number {
  const items = (word || terms.length) ? matchedItems(p, { terms, cuisine: null, cuisineLabel: null, dish: word, dishLabel: null, spicy: false, band: null }) : p.menu.filter((m) => !isAddOn(m));
  const use = items.length ? items : p.menu;
  return use.reduce((s, m) => s + m.price, 0) / use.length;
}
export const PRICE_BANDS = [
  { value: "1", label: "$1-10", test: (x: number) => x < 10 },
  { value: "2", label: "$10-20", test: (x: number) => x >= 10 && x < 20 },
  { value: "3", label: "$20-30", test: (x: number) => x >= 20 && x < 30 },
  { value: "4", label: "$30+", test: (x: number) => x >= 30 },
];
export const DISTANCE_STOPS = [
  { value: "1", label: "Near me", miles: 1 },
  { value: "3", label: "2-3 mi", miles: 3 },
  { value: "5", label: "3-5 mi", miles: 5 },
  { value: "99", label: "5+ mi", miles: 99 },
];

export type Question = { id: "distance" | "price" | "cuisine" | "style" | "diet"; ask: string; options: { label: string; value: string; count: number }[] };
/**
 * Carson, 2026-12-23: people found Platey's questions too many, so the only question is how far. Cuisine, price,
 * quick or sit-down and diet are not asked; whatever the person types in the craving itself ("cheap tacos", a cuisine)
 * still counts wherever it did before. Set false to bring the old question set back.
 */
export const ASK_ONLY_MILES = true;

export const pickQuestion = (left: SamplePlace[], asked: string[], parsed: Parsed, priceOf?: (p: SamplePlace) => number): Question | null => {
  if (ASK_ONLY_MILES) {
    if (asked.includes("distance")) return null;
    // The one question is a slider, 0 to 30 miles, starting at 5 (PlatelyAsk draws it). There are no option buttons.
    return { id: "distance", ask: "How far will you go?", options: [] };
  }
  if (!parsed.cuisine && !parsed.dish && parsed.terms.length === 0 && !asked.includes("cuisine")) {
    const by = new Map<string, number>();
    for (const p of left) by.set(p.group, (by.get(p.group) ?? 0) + 1);
    const names: Record<string, string> = { italian: "Italian", mexican: "Mexican", american: "American", asian: "Asian", med: "Mediterranean", seafood: "Seafood" };
    return { id: "cuisine", ask: parsed.terms.length === 0 ? "I didn't catch a dish. What kind of food are you feeling?" : "What kind of food are you feeling?", options: [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([g, c]) => ({ label: names[g] ?? g, value: g, count: c })) };
  }
  if (!asked.includes("price")) {
    const opts = PRICE_BANDS.map((b) => ({ label: b.label, value: b.value, count: left.filter((p) => b.test(priceOf ? priceOf(p) : cravingPrice(p, parsed.dish, parsed.terms))).length })).filter((o) => o.count > 0);
    if (opts.length >= 2) return { id: "price", ask: parsed.dishLabel ? `What do you want to spend on ${parsed.dishLabel}?` : "What do you want to spend?", options: opts };
  }
  // The extra narrowers. Each is offered only if it would really remove somebody, and unknown always passes.
  const n = left.length;
  if (!asked.includes("style")) {
    const quick = left.filter((p) => p.style !== "sit").length, sit = left.filter((p) => p.style !== "quick").length;
    if (quick < n || sit < n) return { id: "style", ask: "Quick bite or a proper sit-down?", options: [{ label: "Quick bite", value: "quick", count: quick }, { label: "Sit-down", value: "sit", count: sit }, { label: "Either", value: "any", count: n }] };
  }
  if (!asked.includes("diet")) {
    const veg = left.filter((p) => p.veg >= 2).length;
    if (veg >= 1 && veg < n) return { id: "diet", ask: "Any dietary needs?", options: [{ label: "Vegetarian options", value: "veg", count: veg }, { label: "No, anything", value: "any", count: n }] };
  }
  if (!asked.includes("distance")) {
    // "Near me" is about a mile, then up to 3, up to 5, and anywhere. Each shows how many places that leaves.
    const opts = DISTANCE_STOPS.map((d) => ({ label: d.label, value: d.value, count: left.filter((p) => p.mi <= d.miles).length })).filter((o) => o.count > 0);
    if (opts.length >= 2) return { id: "distance", ask: "How far will you go?", options: opts };
  }
  return null;
};
/** The person's flavor lean. `likes` and `dislikes` come from their own wheel; `want` is what Haiku thinks this craving calls for. */
export type Taste = { likes: string[]; dislikes: string[]; want: string[] };

/** How well the dishes that answered the craving here suit the person: +1 a liked flavor, -1.2 a disliked one, best dish wins. */
export function flavorPick(p: SamplePlace, alts: Parsed[], taste: Taste | null, inBand?: ((x: number) => boolean) | null): { bias: number; item: SampleItem | null } {
  if (!taste || (!taste.likes.length && !taste.want.length && !taste.dislikes.length)) return { bias: 0, item: null };
  const f = fitAny(p, alts); const a = alts[f.alt >= 0 ? f.alt : 0];
  const d = a?.dish ? DISHES.find((x) => x.word === a.dish) : null;
  const termRes = (a?.terms ?? []).map((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"));
  let items = (d || termRes.length) ? matchedItems(p, a) : p.menu.filter((m) => !isAddOn(m));
  if (inBand && items.some((m) => inBand(m.price))) items = items.filter((m) => inBand(m.price));
  const like = new Set([...taste.likes, ...taste.want]), dis = new Set(taste.dislikes);
  let best = -2; let item: SampleItem | null = null;
  for (const m of items.length ? items : p.menu) {
    const fl = flavorsIn(`${m.name} ${m.section}`);
    const v = fl.filter((x) => like.has(x)).length - 1.2 * fl.filter((x) => dis.has(x)).length;
    if (v > best) { best = v; item = m; }
  }
  return { bias: Math.max(-2, Math.min(3, best)), item: best > 0 ? item : null };
}
export const flavorBias = (p: SamplePlace, alts: Parsed[], taste: Taste | null) => flavorPick(p, alts, taste).bias;

/** Plate score and closeness first, with the person's taste worth 20 points a step: among places that already match exactly, a dish that suits them beats a somewhat better-rated one that does not. */
/** With no PlateMaps score yet, the outside stars stand in: pulled toward 3.8 by how few reviews there are (4.9 off 3 reviews is not 4.9), shown on the same 0-100 scale. No stars at all is a neutral 50. */
export const outsidePercent = (p: SamplePlace) => (p.stars != null && p.stars > 0 ? ((p.stars * (p.reviews ?? 0) + 3.8 * 20) / ((p.reviews ?? 0) + 20) / 5) * 100 : 50);
export const rankPlaces = (rows: SamplePlace[], bias?: (p: SamplePlace) => number, distW = 1.2) => {
  // A PlateMaps score counts for 1.5 a point, and a place that has one beats a place with none at the same number (a null score means fewer than the floor of ratings, so it is never trusted as 55). Distance matters less than it did, because the mile limit already cut out the far ones.
  const k = (p: SamplePlace) => (p.plate != null ? 1.5 * p.plate + 6 : 1.5 * outsidePercent(p)) - p.mi * distW + (bias ? 20 * bias(p) : 0);
  return [...rows].sort((a, b) => k(b) - k(a));
};

const GENERIC_IN_GROUP = new Set(["noodles", "noodle", "rolls", "roll", "curries", "pasta", "pastas", "nigiri", "sashimi"]); // group words that are the group itself
const MOD_SKIP = new Set(["plant", "based", "vegan", "vegetarian", "veggie", "gluten", "free", "dairy", "fries", "fry", "chips", "rings", "side", "sides", "drink", "drinks", "beer", "soda", "shake", "combo", "meal", "but", "friendly", "student", "near", "with", "and", "the", "for", "some", "nothing", "without", "good", "place", "cheap", "cheapest", "budget", "fast", "quick", "late", "night", "open", "kids", "healthy", "filling", "spot", "nearby", "something", "dinner", "lunch", "breakfast", "brunch", "meal", "plate", "bowl", "special", "order", "please", "spots", "places", "restaurant", "restaurants", "downtown", "tonight", "today"]);
const DESCRIPTORS = new Set(["crispy", "grilled", "fried", "classic", "big", "loaded", "fresh", "house", "special", "best", "good", "great", "juicy", "spicy", "hot", "cheesy", "creamy", "homemade", "authentic", "traditional", "delicious"]);
const SPECIFIC_OK = new Set(["asian", "italian", "mexican", "american", "seafood", "pizza", "mediterranean"]); // group names that are also the cuisine
/** Does the place satisfy this one craving (its cuisine, if named, AND its dish or words, if named)? */
const DRINK_RE = /\b(pepsi|coke|coca[- ]cola|sprite|fanta|dr\.? pepper|soda|lemonade|iced tea|bottled|water|juice|beer|wine|margaritas?|cocktails?|coffee|latte|espresso|cappuccino|tea|kombucha|smoothie|shake)\b/i;
const NOT_A_DISH = /\b(out of stock|sold out|unavailable|nalgene|tumbler|bottle|gift ?cards?|cook ?books?|merch\w*|t-?shirts?|hats?|mugs?|stickers?|treats?|dog|pet|tip|donation|fee)\b/i;
const VEGAN_WORD = /\b(vegan|vegetarian|veggie|plant[- ]based|meatless|tofu)\b/i;
/** Is this dish one the menu itself shows as meat-free? Only the dish's own words count, never the restaurant's reputation. */
const meatFree = (m: SampleItem) => (VEGAN_WORD.test(m.name) || VEGAN_WORD.test(m.section) || isVegDish(m.name)) && !MEAT_RE.test(m.name);
/** The menu as this one craving may use it: no add-ons or non-food rows, nothing ruled out, a diet only by dishes that show it, a cheap ask only by dishes that are cheap. */
export function restrictMenu(p: SamplePlace, a: Parsed): SamplePlace {
  const plain = !a.dish && !a.terms.length && !a.cuisine; // anything-asks and moods: a meal, not a drink
  const no = a.not?.length ? new RegExp(`\\b(?:${a.not.join("|")})`, "i") : null, skip = a.skip ? new RegExp(a.skip, "i") : null;
  let menu = p.menu.filter((m) => !isAddOn(m) && !NOT_A_DISH.test(m.name) && !(no && (no.test(m.name) || no.test(m.section))) && !(skip && skip.test(m.section)) && !((plain || a.diet || a.any || a.band === "$") && (DRINK_RE.test(m.name) || /\b(beverages?|drinks?|soda|bar|wine|beer)\b/i.test(m.section))));
  if (a.diet === "veg") menu = menu.filter(meatFree);
  if (a.diet === "vegan") menu = menu.filter((m) => /\b(vegan|plant[- ]based)/i.test(m.name) || /\b(vegan|plant[- ]based)/i.test(m.section)); // only what the menu itself calls vegan
  if (a.band === "$") menu = menu.filter((m) => m.price > 0 && m.price <= CHEAP_MAX);
  return menu.length === p.menu.length ? p : { ...p, menu };
}
/** What "cheap" means for one dish. */
export const CHEAP_MAX = 12;

/** Does the place satisfy this one craving (its cuisine, if named, AND its dish or words, if named)? */
export function fitAlt(p: SamplePlace, a: Parsed): { ok: boolean; best: SampleItem | null; via: "name" | "cuisine" | "menu" | null } {
  const no = { ok: false, best: null, via: null } as const;
  if (a.hood && !a.hood.some((h) => h.toLowerCase() === (p.hood ?? "").toLowerCase())) return no; // a named area is a filter, the slider still limits distance
  if (a.cuisine && p.group !== a.cuisine) return no;
  // "american" is the place's own label (American, Burgers, BBQ, Steakhouse), not the whole group with sandwiches, chicken and brunch.
  if (a.cuisine === "american" && a.cuisineLabel?.toLowerCase() === "american" && !/american|burger|bbq|barbecue|steak/i.test(`${p.cuisine ?? ""}`)) return no;
  // "vietnamese" lumps into the asian group, but a Thai kitchen is not what was asked for: a named cuisine must be the place's own.
  if (a.cuisineLabel && a.cuisineLabel.toLowerCase() !== a.cuisine && !SPECIFIC_OK.has(a.cuisineLabel.toLowerCase())) {
    const w = a.cuisineLabel.toLowerCase();
    if (!(p.cuisine ?? "").toLowerCase().includes(w) && !p.name.toLowerCase().includes(w) && p.menu.filter((m) => m.name.toLowerCase().includes(w)).length < 3) return no;
  }
  const filtered = a.not?.length || a.skip || a.diet || a.band === "$" || a.any;
  const q = filtered ? restrictMenu(p, a) : p;
  if (filtered && !q.menu.length && p.menu.length) return no;
  if (a.not?.length) { const re = new RegExp(`\\b(?:${a.not.join("|")})`, "i"); if (re.test(p.name) || re.test(p.cuisine)) return no; }
  if (a.any && !a.dish && !a.terms.length) {
    if (a.spicy && !q.menu.some((m) => SPICY_RE.test(m.name) || SPICY_RE.test(m.section))) return no; // "something spicy": the menu must say so
    return { ok: q.menu.length > 0 || (!p.menu.length && !a.not?.length && !a.diet && a.band !== "$"), best: null, via: null };
  }
  if (!a.dish && !a.terms.length) return { ok: !!a.cuisine, best: null, via: null };
  let f = fitPlace(q, a);
  // A diet or a price already narrowed the menu to the few dishes that qualify, so one matching dish is enough ("vegan ramen" at a place with one).
  if (!f.ok && (a.diet || a.band === "$" || a.not?.length) && matchedItems(q, a).length >= 1) f = { ok: true, best: matchedItems(q, a).sort((x, y) => x.price - y.price)[0], via: "menu" };
  if (a.band === "$" && f.ok && f.via === "menu" && !f.best) return no;
  return f;
}
/** Does the place satisfy ANY of the cravings? Names which one, so the result can say what it is for. */
export function fitAny(p: SamplePlace, alts: Parsed[]): { ok: boolean; alt: number; best: SampleItem | null; via: "name" | "cuisine" | "menu" | null } {
  for (let i = 0; i < alts.length; i++) { const f = fitAlt(p, alts[i]); if (f.ok) return { ok: true, alt: i, best: f.best, via: f.via }; }
  return { ok: false, alt: -1, best: null, via: null };
}
/** Best N across several cravings, taking turns so each craving the person named is represented. */
/** How much a place IS the dish: named for it, its home cuisine, and how much of its menu is it. Used by every dish search, so a steakhouse with one burger ranks under a burger place. */
export function specialty(p: SamplePlace, alts: Parsed[]): number {
  const f = fitAny(p, alts); if (!f.ok) return 0;
  const a = alts[f.alt]; if (!a.dish && !a.terms.length) return 0;
  const real = p.menu.filter((m) => !isAddOn(m)).length || 1;
  const share = Math.min(1, matchedItems(restrictMenu(p, a), a).length / real / 0.5); // half the menu counts as all of it
  return (f.via === "name" ? 0.6 : f.via === "cuisine" ? 0.25 : 0) + 0.9 * share;
}
export function balancedPick(rows: SamplePlace[], alts: Parsed[], n: number, taste: Taste | null = null): SamplePlace[] {
  const best = alts.some((a) => a.best), w = 1;
  const known = (p: SamplePlace) => (p.stars != null && p.stars > 0 ? ((p.stars * (p.reviews ?? 0) + 3.8 * 150) / ((p.reviews ?? 0) + 150) / 5) * 100 : 70); // many reviews count for more than a slightly higher average
  const spec = (p: SamplePlace) => w * specialty(p, alts) + (best ? (known(p) - outsidePercent(p)) / 8 : 0) + (taste ? flavorBias(p, alts, taste) : 0);
  const distW = best ? 0.5 : 1.2; // "best burgers" is worth a few more minutes' drive
  // "Best burgers": a place must be known for the dish, not merely list one (a steakhouse with a burger, a piano bar).
  if (best && alts.some((a) => a.dish || a.terms.length)) {
    // "Best": known for the dish AND about 4 stars up. Loosen the known-for bar in steps before giving up the stars.
    const want = Math.min(n, 5), star = (p: SamplePlace) => (p.plate != null ? p.plate >= 80 : (p.stars ?? 0) >= 4);
    let done = false;
    for (const bar of [0.7, 0.5, 0.35]) { const core = rows.filter((p) => specialty(p, alts) >= bar); const hi = core.filter(star); if (hi.length >= want) { rows = hi; done = true; break; } }
    if (!done) { const core = rows.filter((p) => specialty(p, alts) >= 0.7); if (core.length >= want) rows = core; }
  }
  if (alts.length < 2) return rankPlaces(rows, spec, distW).slice(0, n);
  const lists = alts.map((_, i) => rankPlaces(rows.filter((p) => fitAny(p, alts).alt === i), spec, distW));
  const out: SamplePlace[] = [];
  for (let k = 0; out.length < n && k < n; k++) for (const l of lists) if (l[k] && out.length < n) out.push(l[k]);
  return out;
}


/**
 * Is what they typed clearly not about food? Only an unmistakable pattern says yes (arithmetic, a greeting, a few
 * trivia stock phrases) and only when no dish or cuisine was found, so a craving with an odd or misspelled food word
 * ("birriaa", "what's good for brunch") always goes to the normal search.
 */
export function offTopicKind(text: string, parsed: Parsed): "math" | "greet" | "other" | null {
  if (parsed.dish || parsed.cuisine) return null;
  const s = text.toLowerCase().trim();
  if (/^[\d\s+\-*/x×÷=().,%^]+$/.test(s) && /\d/.test(s)) return "math";
  if (/\d\s*(?:[+*/×÷^=]|-|x|plus|minus|times|divided by|over)\s*\d/.test(s)) return "math";
  if (/\b(?:calculate|square root|equals|how much is \d|what(?:'s| is) \d)/.test(s)) return "math";
  if (/^(?:hi+|hello+|hey+|yo|sup|howdy|good (?:morning|evening|afternoon)|how are you|what'?s up|thanks?|thank you)[\s!.?]*$/.test(s)) return "greet";
  if (/\b(?:weather|tell me a joke|capital of|president|meaning of life|who are you|your name|what time is it|stock price|homework|write (?:me )?(?:a|an) (?:poem|essay|story))\b/.test(s)) return "other";
  return null;
}

/** The distance slider: 0 to 30 miles, starting at 5. */
export const MILES_MIN = 0, MILES_MAX = 30, MILES_START = 5;
