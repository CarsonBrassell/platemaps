/**
 * SAMPLE ONLY. The matching behind "Ask Plately", run on invented restaurants so the interaction can be reviewed
 * before it is wired to the real tables. The rules are the ones the real version must keep:
 *  - EXACT: a named cuisine keeps only that cuisine's group, a named dish keeps only places where that dish is
 *    central to the menu (the same idea as `centrality` in discoverFunnel.ts), never a place with one stray item.
 *  - Questions only when more than TARGET places are left, at most MAX_QUESTIONS, each one picked because it
 *    actually splits what is left (options that remove nobody are not offered).
 *  - Unknown is not a match.
 */
import { milesBetween } from "@/lib/geo";

export const TARGET = 5;
export const MAX_QUESTIONS = 2;
export const CENTER = { lat: 32.7415, lng: -117.1297 };

export type SampleItem = { name: string; section: string; price: number };
export type SamplePlace = {
  id: string; name: string; lat: number; lng: number; cuisine: string; group: string; band: "$" | "$$" | "$$$";
  plate: number | null; hood: string; menu: SampleItem[]; mi: number;
};

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const MENUS: Record<string, { sections: Record<string, string[]>; pasta?: boolean }> = {
  Italian: { sections: { Antipasti: ["Burrata", "Caprese Salad", "Arancini", "Calamari Fritti"], Pasta: ["Spaghetti Carbonara", "Fettuccine Alfredo", "Penne Arrabbiata", "Lasagna Bolognese", "Rigatoni alla Vodka", "Ravioli di Ricotta", "Linguine alle Vongole", "Gnocchi Pesto"], Secondi: ["Chicken Parmigiana", "Veal Marsala", "Branzino"], Dolci: ["Tiramisu", "Cannoli"] } },
  Pizza: { sections: { Starters: ["Garlic Knots", "Caesar Salad", "Mozzarella Sticks"], Pizza: ["Margherita Pizza", "Pepperoni Pizza", "Margherita Pizza Slice", "Sausage and Peppers Pizza", "White Pie Pizza", "Hawaiian Pizza", "Supreme Pizza"], Extras: ["Baked Ziti", "Meatball Sub"] } },
  Mexican: { sections: { Tacos: ["Carne Asada Taco", "Al Pastor Taco", "Fish Taco", "Carnitas Taco", "Birria Taco"], Burritos: ["California Burrito", "Bean and Cheese Burrito", "Carne Asada Burrito"], Plates: ["Enchiladas Rojas", "Chile Relleno", "Fajitas"], Sides: ["Chips and Guac", "Elote"] } },
  American: { sections: { Burgers: ["Classic Cheeseburger", "Bacon Burger", "Mushroom Swiss Burger", "Veggie Burger"], Sandwiches: ["Club Sandwich", "Reuben", "Grilled Cheese"], Sides: ["Fries", "Onion Rings", "Mac and Cheese"], Mains: ["Fried Chicken", "Ribeye Steak", "Meatloaf"] } },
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
  Vietnamese: ["Saigon", "Hanoi", "Lotus", "Pho Real", "Hue"],
  Korean: ["Seoul", "Gangnam", "Kimchi", "Hanok", "Ssam"],
  Indian: ["Taj", "Spice Route", "Mumbai", "Delhi", "Saffron"],
  Mediterranean: ["Olive", "Aegean", "Cedar", "Santorini", "Falafel"],
  Seafood: ["Harbor", "Blue Crab", "Pacific", "Salty", "Captain's"],
};
const LAST: Record<string, string[]> = { Italian: ["Trattoria", "Osteria", "Kitchen", "Cucina"], Pizza: ["Pizzeria", "Slice House", "Pie Co."], Mexican: ["Taqueria", "Cantina", "Cocina"], American: ["Grill", "Diner", "Burger Co.", "Tavern"], Japanese: ["Ramen", "Sushi", "Izakaya"], Thai: ["Thai", "Noodle House"], Chinese: ["Wok", "Kitchen", "Garden"], Vietnamese: ["Pho", "Noodle Bar"], Korean: ["BBQ", "Kitchen"], Indian: ["Tandoor", "Curry House"], Mediterranean: ["Grill", "Cafe"], Seafood: ["Fish House", "Oyster Bar"] };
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
      for (const [section, items] of Object.entries(spec.sections)) {
        let pool = [...items];
        if (cuisine === "Italian" && !pastaKitchen && section === "Pasta") pool = pool.slice(0, 1);
        if (cuisine === "Italian" && !pastaKitchen && section === "Antipasti") pool = ["Margherita Pizza", "Pepperoni Pizza", "Garlic Knots", ...pool];
        if (cuisine === "Pizza" && section === "Extras" && r() < 0.5) pool = ["Spaghetti and Meatballs"];
        const take = Math.max(1, Math.round(pool.length * (0.6 + r() * 0.4)));
        pool.sort(() => r() - 0.5).slice(0, take).forEach((name) => menu.push({ name, section, price: Math.round((8 + r() * 14) * 2) / 2 + (cuisine === "Italian" ? 4 : 0) }));
      }
      const a = r() * 6.283, d = Math.sqrt(r()) * 0.052;
      const lat = CENTER.lat + Math.sin(a) * d * 0.85, lng = CENTER.lng + Math.cos(a) * d * 1.1;
      const priceAvg = menu.reduce((s, m) => s + m.price, 0) / menu.length;
      out.push({
        id: `s${n++}`, name: `${FIRST[cuisine][Math.floor(r() * FIRST[cuisine].length)]} ${LAST[cuisine][Math.floor(r() * LAST[cuisine].length)]}`,
        lat, lng, cuisine, group: GROUP[cuisine], band: priceAvg < 14 ? "$" : priceAvg < 20 ? "$$" : "$$$",
        plate: r() < 0.55 ? Math.round(62 + r() * 32) : null, hood: HOODS[Math.floor(r() * HOODS.length)], menu,
        mi: milesBetween(CENTER, { lat, lng }),
      });
    }
  }
  return out;
}

/* ---- Reading the sentence ---- */
const CUISINE_WORDS: Record<string, string> = { italian: "italian", mexican: "mexican", american: "american", asian: "asian", thai: "asian", chinese: "asian", japanese: "asian", korean: "asian", vietnamese: "asian", indian: "asian", mediterranean: "med", greek: "med", seafood: "seafood", pizza: "italian" };
const DISHES: { word: string; re: RegExp; label: string }[] = [
  { word: "pasta", re: /\b(pasta|spaghetti|fettuccine|penne|lasagna|ravioli|rigatoni|linguine|gnocchi|carbonara)\b/i, label: "pasta" },
  { word: "pizza", re: /\bpizza\b/i, label: "pizza" },
  { word: "taco", re: /\btacos?\b/i, label: "tacos" },
  { word: "burrito", re: /\bburritos?\b/i, label: "burritos" },
  { word: "burger", re: /\bburgers?\b/i, label: "burgers" },
  { word: "ramen", re: /\bramen\b/i, label: "ramen" },
  { word: "sushi", re: /\b(sushi|nigiri|roll)\b/i, label: "sushi" },
  { word: "pho", re: /\bpho\b/i, label: "pho" },
  { word: "curry", re: /\bcurry|curries\b/i, label: "curry" },
  { word: "noodle", re: /\b(noodles?|pad thai|chow mein|ramen|pho)\b/i, label: "noodles" },
];
export type Parsed = { cuisine: string | null; cuisineLabel: string | null; dish: string | null; dishLabel: string | null; spicy: boolean; band: string | null };
export function parseCraving(q: string): Parsed {
  const s = q.toLowerCase();
  let cuisine: string | null = null, cuisineLabel: string | null = null;
  for (const [w, g] of Object.entries(CUISINE_WORDS)) if (new RegExp(`\\b${w}\\b`).test(s)) { cuisine = g; cuisineLabel = w[0].toUpperCase() + w.slice(1); break; }
  const dish = DISHES.find((d) => d.re.test(s)) ?? null;
  return { cuisine, cuisineLabel, dish: dish?.word ?? null, dishLabel: dish?.label ?? null, spicy: /\bspicy\b/.test(s), band: /\b(cheap|budget|inexpensive)\b/.test(s) ? "$" : null };
}

/** How central a dish is to a place: the share of its menu that is the dish, or a whole section named for it. */
export function dishCentral(p: SamplePlace, word: string): { ok: boolean; best: SampleItem | null } {
  const d = DISHES.find((x) => x.word === word)!;
  const hit = p.menu.filter((m) => d.re.test(m.name) || d.re.test(m.section));
  const sectionNamed = p.menu.some((m) => d.re.test(m.section) && m.section.toLowerCase().includes(word) && p.menu.filter((x) => x.section === m.section).length >= 3);
  const ok = hit.length >= 3 && (sectionNamed || hit.length / p.menu.length >= 0.25);
  return { ok, best: hit.sort((a, b) => b.price - a.price)[0] ?? null };
}

export type Question = { id: "distance" | "price" | "cuisine"; ask: string; options: { label: string; value: string; count: number }[] };
export const pickQuestion = (left: SamplePlace[], asked: string[], parsed: Parsed): Question | null => {
  if (!parsed.cuisine && !parsed.dish && !asked.includes("cuisine")) {
    const by = new Map<string, number>();
    for (const p of left) by.set(p.group, (by.get(p.group) ?? 0) + 1);
    const names: Record<string, string> = { italian: "Italian", mexican: "Mexican", american: "American", asian: "Asian", med: "Mediterranean", seafood: "Seafood" };
    return { id: "cuisine", ask: "What kind of food are you feeling?", options: [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([g, c]) => ({ label: names[g] ?? g, value: g, count: c })) };
  }
  if (!asked.includes("distance")) {
    const opts = [1, 2, 3].map((m) => ({ label: `${m} mi`, value: String(m), count: left.filter((p) => p.mi <= m).length })).filter((o) => o.count > 0 && o.count < left.length);
    if (opts.length >= 2) return { id: "distance", ask: "How far will you go?", options: opts };
  }
  if (!asked.includes("price")) {
    const opts = (["$", "$$", "$$$"] as const).map((b) => ({ label: b, value: b, count: left.filter((p) => p.band === b).length })).filter((o) => o.count > 0 && o.count < left.length);
    if (opts.length >= 2) return { id: "price", ask: "What are you spending?", options: opts };
  }
  return null;
};
export const rankPlaces = (rows: SamplePlace[]) => [...rows].sort((a, b) => (b.plate ?? 55) - b.mi * 2 - ((a.plate ?? 55) - a.mi * 2));
