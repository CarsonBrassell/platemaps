import { brandKey, nameKey } from "@/lib/brandName";
import { openIntervals, sdDay } from "@/lib/discoverFunnel";
import { flavorsIn } from "@/lib/flavorWheelLive";
import { milesBetween } from "@/lib/geo";
import { formatMinutes, localMinutes } from "@/lib/openState";
import { MARKETS, type Market } from "@/lib/market";
import { findPlace, inPlace, isEverywhere, missedPlace, placeInText, type Place } from "@/lib/platelyPlace";
import type { Heard, Want } from "@/lib/platelyPrompt";
import { tagsOf, type RealRow } from "@/lib/platelyReal";
import { DISHES, NEAR_RE, isAddOn, isVegDish, meals, parseCravings, type SampleItem, type SamplePlace } from "@/lib/platelySample";
import { singularOf } from "@/lib/searchAliases";

/**
 * The search behind Ask Platey in the real app: what Haiku heard goes in, real restaurants and one honest sentence
 * come out. Pure apart from the menus it asks `env` for, so `scripts/plately-audit.mts` runs this exact code over
 * hundreds of messages. The sample page keeps its own older flow in PlatelyAsk.
 *
 * Three rules (Calvin, 2026-12-23):
 *  - Food always brings something up. When nothing fits everything they asked for, he gives up one thing at a time
 *    (time, price, area, then the food itself for its nearest relative) and says which one.
 *  - Closest first. How well a place fits counts as a few extra miles, so a steakhouse beats a taco shop with one
 *    steak burrito. No ratings and no taste weighting: on hold until Calvin says so.
 *  - Never claim what we do not know. An unknown opening time or a missing price is not a match and is not shown.
 */
export type SearchEnv = {
  rows: readonly RealRow[];
  home: { lat: number; lng: number };
  /** Which city `rows` is. San Diego unless said. */
  market?: Market;
  /** Places whose menus are in hand. `load` adds to it. */
  loaded: Map<string, SamplePlace>;
  /** Every menu this many miles from home is already in `loaded`. */
  complete: number;
  load: (rows: (RealRow & { mi: number })[]) => Promise<void>;
  /** Restaurants anywhere with one of these words on the menu. */
  serving: (words: string[]) => Promise<ReadonlySet<string>>;
  now?: Date;
  /** Shown to them already this visit: an open question asked again brings up the next ones. */
  seen?: ReadonlySet<string>;
};
export type Pick = { p: SamplePlace; dish: string | null; price: number | null; via: "name" | "cuisine" | "menu" | null; tag?: string; away: number };
export type Result = { picks: Pick[]; line: string; place: Place | null; chips: string[]; vague: boolean };

const COUNTY = 75;
const FITS = 5;
const VENUE = /\b(?:yoga|cat cafe|comedy|theat(?:er|re)|cinemas?|bowling|golf|museum|casino)\b/;
const CASUAL = new Set(["Fast Food", "Coffee & Tea", "Bakery & Desserts", "Juice & Smoothies", "Burgers", "Pizza", "Sandwiches"]);
const NOT_DINNER = new Set(["Bars", "Juice & Smoothies", "Restaurant", "Coffee & Tea", "Bakery & Desserts"]);
/** What a weaker fit is worth in miles: the place is known for it, it is really on the menu, one stray item. */
const FAR_FIT = [Infinity, 8, 2, 0];

const fold = (s: string) => (/[^\x00-\x7f]/.test(s) ? s.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : s).replace(/[đĐ]/g, "d").replace(/[’']/g, "").toLowerCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ---- Words ---- */
/** One word people use for a family of dishes that menus never call by it. */
const FAMILY: Record<string, string> = {
  pasta: "pasta|spaghetti|fettuccine|fettucine|penne|lasagna|ravioli|rigatoni|linguine|gnocchi|carbonara|bolognese|tortellini|cacio e pepe",
  sushi: "sushi|nigiri|sashimi|maki|temaki|omakase|(?:hand|california|spicy tuna|rainbow|dragon|philadelphia|salmon|tuna|cut) rolls?",
  noodle: "noodles?|pad thai|pad see ew|chow mein|chow fun|lo mein|ramen|udon|soba|pho|japchae",
  curry: "curry|curries|masala|korma|vindaloo|katsu curry", burger: "(?:ham|cheese|smash)?burgers?", soup: "soups?|chowder|pozole|menudo|pho|ramen|bisque",
  steak: "steaks?|ribeye|rib eye|filet mignon|new york strip|sirloin|tomahawk|porterhouse", taco: "tacos?", wing: "wings?|wingettes?", dumpling: "dumplings?|gyoza|potstickers?|pot stickers?|xiao long bao|wontons?|momos?",
  "mac and cheese": "mac[ -]?(?:and|n|&|&amp;)?[ -]?cheese", donut: "donuts?|doughnuts?", boba: "boba|bubble tea|milk tea", beer: "beers?|ipa|lager|pilsner|draft|draught|brewery|brewing", milkshake: "milk ?shakes?|shakes?|malts?", cocktail: "cocktails?|martini|margaritas?|mojito|old fashioned|mimosas?", gyro: "gyros?", salad: "salads?", "ice cream": "ice cream|gelato|soft serve|sundaes?",
  "chicken finger": "chicken (?:fingers?|tenders?|strips?)|tenders", "chicken tender": "chicken (?:fingers?|tenders?|strips?)|tenders",
  "plate lunch": "plate lunch|(?:mini |mix(?:ed)? |regular )?plates?", sandwich: "sandwich(?:es)?|subs?|hoagies?|paninis?|clubs?|blt", "bbq": "bbq|barbecue|barbeque|brisket|pulled pork|burnt ends", crepe: "crepes?|crêpes?", seafood: "seafood|shrimp|salmon|fish|crab|lobster|oysters?|clams?|mussels?|scallops?|calamari",
};
const reCache = new Map<string, RegExp>();
/** The pattern for a menu word, singular or plural, with or without its hyphens. */
function patternOf(word: string): string {
  const w = fold(word).replace(/-/g, " ").trim(), one = singularOf(w.split(" ").pop() ?? w), base = one ? [...w.split(" ").slice(0, -1), one].join(" ") : w;
  const known = FAMILY[base] ?? FAMILY[w]; if (known) return known;
  const y = /[^aeiou ]y$/.test(base) ? base.slice(0, -1) : /[^aeiou ]ies$/.test(base) ? base.slice(0, -3) : null; // "fries" is also "fry"
  const spaced = (x: string) => esc(x).replace(/ (?:and|n|&) /g, " (?:and|n|&) ").replace(/ /g, "[ -]?");
  return y != null ? `${spaced(y)}(?:y|ies|ied)` : `${spaced(base)}(?:s|es|ed)?`;
}
export function wordRe(word: string): RegExp {
  const hit = reCache.get(word); if (hit) return hit;
  const re = new RegExp(`(?<![a-z0-9])(?:${patternOf(word)})(?![a-z0-9])`); reCache.set(word, re); return re;
}
const ACCENTS: Record<string, string> = { a: "aáàâãäåăạảấầẩẫậắằẳẵặ", e: "eéèêëẹẻẽếềểễệ", i: "iíìîïịỉĩ", o: "oóòôõöọỏơớờởỡợốồổỗộ", u: "uúùûüụủũưứừửữự", n: "nñ", c: "cç", d: "dđ" };
/** The same pattern for Postgres, which has to see past the accents and apostrophes `fold` takes off here. */
export const sqlWord = (word: string) => `\\y(?:${patternOf(word).replaceAll("[ -]?", "@").replace(/[aeiouncd]/g, (x) => `[${ACCENTS[x]}]`).replaceAll("@", "['’ -]{0,2}")})\\y`;
const anyRe = (list: readonly string[]) => list.map(wordRe);
/** Menu names that have the word in them and are something else. */
const LOOKALIKE: Record<string, RegExp> = {
  steak: /philly|cheese ?-?steak|rare steak|chicken fried|country fried|soup|salad|salisbury|tofu|noodle|pho|sandwich|taco|burrito|torta|quesadilla|fries|egg|hamburger|chopped|cauliflower|roll|sub\b|bowl|plate \(/,
  "fried chicken": /stir|rice|salad|wrap|burrito|steak|noodle/, margarita: /pizza|flatbread|chicken|\d\d ?(?:'|"|in)|pie\b/, chicken: /chicken fried/, pie: /pizza/, poke: /nacho|fries|burrito|taco/, "hot pot": /stew|clay|tom yum|noodle|rice/, hotpot: /stew|clay|tom yum|noodle|rice/,
  cake: /rice|crab|fish|banh|turnip|radish|scallion/, cubano: /cafe|coffee|espresso/, "lobster roll": /popcorn|tempura|spicy/,
};
const notThat = (word: string, n: string) => LOOKALIKE[singularOf(fold(word)) ?? fold(word)]?.test(n) ?? false;

/* ---- Kitchens ---- */
/** The cuisines on our rows that a spoken one means. `also` is looked for in the tags and the name. */
const TEA = /\b(?:boba|bubble tea|tapioca|tea ?house|teahouse|milk tea)\b| tea\b/;
const KITCHEN: Record<string, { is: string[]; also?: string; not?: RegExp }> = {
  thai: { is: ["Thai"] }, chinese: { is: ["Chinese"], also: "chinese|dim sum|szechuan|sichuan|cantonese" }, japanese: { is: ["Japanese"], also: "japanese|sushi|ramen|izakaya" }, korean: { is: ["Korean"] }, vietnamese: { is: ["Vietnamese"], also: "vietnamese|pho" }, indian: { is: ["Indian"], also: "indian|curry|tandoor\\w*" },
  mexican: { is: ["Mexican"], also: "mexican|taqueria|tacos?" }, italian: { is: ["Italian"], also: "italian|trattoria|ristorante" }, pizza: { is: ["Pizza"], also: "pizza|pizzeria" }, american: { is: ["American", "Burgers", "BBQ", "Sandwiches", "Chicken", "Steakhouse"], also: "american|diner" },
  mediterranean: { is: ["Mediterranean"] }, "middle eastern": { is: ["Mediterranean"], also: "middle eastern|lebanese|persian|turkish|kebab|halal|shawarma" }, seafood: { is: ["Seafood"], also: "seafood|fish|oyster" }, bbq: { is: ["BBQ"], also: "bbq|barbecue|barbeque|smokehouse" }, barbecue: { is: ["BBQ"], also: "bbq|barbecue|barbeque|smokehouse" },
  burger: { is: ["Burgers"], also: "burgers?|hamburger" }, steakhouse: { is: ["Steakhouse"], also: "steak ?houses?|chophouse" }, steak: { is: ["Steakhouse"], also: "steak ?houses?|chophouse" }, breakfast: { is: ["Breakfast & Brunch"], also: "brunch|breakfast restaurant|diner|pancake house" }, brunch: { is: ["Breakfast & Brunch"], also: "brunch|breakfast restaurant" },
  coffee: { is: ["Coffee & Tea"], also: "coffee|cafe|espresso", not: TEA }, cafe: { is: ["Coffee & Tea"], also: "coffee|cafe", not: TEA }, tea: { is: ["Coffee & Tea"], also: "tea house|tea" }, dessert: { is: ["Bakery & Desserts"], also: "dessert|ice cream|gelato|cake shop|creamery" }, bakery: { is: ["Bakery & Desserts"], also: "bakery|panaderia|patisserie" },
  asian: { is: ["Asian", "Chinese", "Japanese", "Thai", "Korean", "Vietnamese"], also: "asian" }, hawaiian: { is: ["Hawaiian"] }, latin: { is: ["Latin American"], also: "latin|peruvian|colombian|salvadoran|cuban" }, "latin american": { is: ["Latin American"], also: "latin|peruvian|colombian|salvadoran|cuban" }, french: { is: ["French"], also: "french|brasserie|creperie" }, african: { is: ["African"], also: "african|ethiopian|eritrean|moroccan" },
  californian: { is: ["American"], also: "californian|farm to table" }, california: { is: ["American"], also: "californian|farm to table" }, vegetarian: { is: ["Vegetarian"], also: "vegetarian|vegan" }, vegan: { is: [], also: "vegan" }, bar: { is: ["Bars"], also: "bar|pub|brewery" }, "fast food": { is: ["Fast Food"], also: "fast food", not: TEA }, chicken: { is: ["Chicken"], also: "chicken" }, sandwich: { is: ["Sandwiches"], also: "sandwich(?:es)?|deli" }, juice: { is: ["Juice & Smoothies"], also: "juice|smoothies?|acai" },
};
const kitchenRe = new Map<string, RegExp>();
const NATIONS = new Set(["Thai", "Chinese", "Japanese", "Korean", "Vietnamese", "Indian", "Mexican", "Italian", "Mediterranean", "Hawaiian", "French", "Latin American", "African"]);
/** 3 it is that kind of kitchen, 2 it is also filed under it, 0 it is not. */
function kitchenFit(cuisine: string, main: string, tags: string, name: string): number {
  const k = KITCHEN[cuisine] ?? KITCHEN[singularOf(cuisine) ?? ""];
  if (k?.not?.test(name) || k?.not?.test(tags.replace(/coffee & tea/g, ""))) return 0;
  if (k?.is.includes(main)) return 3;
  let re = kitchenRe.get(cuisine); if (!re) { re = new RegExp(`(?<![a-z])(?:${k?.also ?? esc(fold(cuisine))})(?![a-z])`); kitchenRe.set(cuisine, re); }
  if (k && k.is.every((x) => NATIONS.has(x)) && NATIONS.has(main) && !name.includes(cuisine)) return re.test(tags) ? 2 : 0; // "CoCoCurry" is Thai
  return re.test(name) ? 3 : re.test(tags) ? (k ? 2 : 3) : 0;
}

/* ---- Diets ---- */
const MEAT = /adobada|barbacoa|birria|carnitas|chorizo|pollo|camaron|pepperoni|sausage|chicken|lamb|goat|beef|pork|bacon|sausage|ham\b|turkey|duck|shrimp|prawn|fish|salmon|tuna|crab|steak|meat|pepperoni|carne|asada|pastor|keema/;
const VEG = /\b(?:chana|chole|palak|saag|dal|daal|dhal|aloo|gobi|bhindi|baingan|malai kofta|veg|margherita|cheese pizza|hummus|eggplant|mushroom)\b/;
const DIET: Record<string, { place: RegExp; dish: RegExp; words: string[] }> = {
  vegan: { place: /\bvegan\b|plant[- ](?:based|power)/, dish: /\bvegan\b|plant[- ]based|\bimpossible\b|\bbeyond\b/, words: ["vegan", "plant based"] },
  vegetarian: { place: /\bvegetarian\b|\bvegan\b/, dish: /\bvegetarian\b|\bvegan\b|\bveggie\b|\bvegetable\b|\btofu\b|\bfalafel\b|\bpaneer\b|\bimpossible\b|\bbeyond\b/, words: ["vegetarian", "veggie", "vegan"] },
  "gluten free": { place: /gluten[- ]?free/, dish: /gluten[- ]?free|\bgf\b/, words: ["gluten free", "gf"] }, "dairy free": { place: /dairy[- ]?free|\bvegan\b/, dish: /dairy[- ]?free|non[- ]?dairy|\bvegan\b|\bsorbet\b/, words: ["dairy free", "vegan", "sorbet"] },
  halal: { place: /\bhalal\b/, dish: /\bhalal\b/, words: ["halal"] }, kosher: { place: /\bkosher\b/, dish: /\bkosher\b/, words: ["kosher"] }, keto: { place: /\bketo\b/, dish: /\bketo\b|low[- ]?carb|lettuce wrap|protein style|bunless|\bnaked\b/, words: ["keto", "low carb", "lettuce wrap"] },
};

/* ---- One place against one want ---- */
const MEATY = /burger|wing|chicken|tender|finger|steak|bacon|hot dog|rib|brisket|sausage|meatball/;
const FAKE = /['‘’"“”](?:chicken|bacon|wings?|beef|steak|sausage|cheese)/i;
type Text = { name: string; tags: string; items: { m: SampleItem; n: string; s: string }[] };
const texts = new WeakMap<SamplePlace["menu"], Text>();
/** The place's words ready to compare, worked out once. */
function textOf(p: SamplePlace): Text {
  let t = texts.get(p.menu);
  if (!t) { t = { name: fold(p.name), tags: fold(p.tags ?? p.cuisine), items: p.menu.filter((m) => !isAddOn(m) && !BULK.test(m.name) && !BULK.test(m.section)).map((m) => ({ m, n: fold(m.name), s: fold(m.section) })) }; texts.set(p.menu, t); }
  return t;
}
type Fit = { strength: number; items: SampleItem[]; via: Pick["via"] };
const NONE: Fit = { strength: 0, items: [], via: null };

/** Dishes that are really that dish come first ("Birria Ramen" is ramen, "Ramen Burrito" is a burrito). */
function dishesOf(items: Text["items"], words: readonly string[]): { all: Text["items"]; real: Text["items"] } {
  const res = anyRe(words), heads = words.map(endsWith), all = items.filter((x) => res.some((r, i) => r.test(x.n) && !notThat(words[i], x.n)));
  return { all, real: all.filter((x) => { const h = headOf(x.n); return heads.some((r) => r.test(h)) || heads.some((r) => r.test(h.replace(PLATED, "").trim())); }) };
}
function fitWant(p: SamplePlace, w: Want): Fit {
  const t = textOf(p); let kitchen = 3;
  if (w.cuisine) {
    kitchen = kitchenFit(w.cuisine, p.cuisine, t.tags, t.name);
    if (!kitchen) return NONE;
    if (!w.words.length) { // its signature dishes prove it is more than a label
      const own = w.like.length ? dishesOf(t.items, w.like) : null, items = own ? (own.real.length ? own.real : own.all) : [];
      if (own && !items.length && t.items.length >= 3 && !KITCHEN[w.cuisine] && !wordRe(w.cuisine).test(t.tags)) return NONE; // "Germán Seafood" is a person
      return { strength: own && !items.length && t.items.length >= 8 ? Math.max(1, kitchen - 1) : kitchen, items: items.map((x) => x.m), via: "cuisine" };
    }
  }
  const res = anyRe(w.words), named = res.some((r) => r.test(t.name)), tagged = res.some((r) => r.test(t.tags)), known = named || tagged, via = named ? "name" : tagged ? "cuisine" : "menu";
  const cap = (n: number) => Math.min(kitchen, n), kind = KIND.test(w.words[0]);
  if (kind && !known && !/all you can eat|happy hour|buffet/.test(w.words[0])) return NONE; // a dish called "Sports Bar" is not one
  const { all, real } = dishesOf(t.items, w.words);
  if (real.length) return { strength: cap(known || real.length >= 3 || real.length / t.items.length >= 0.12 ? 3 : 2), items: real.map((x) => x.m), via };
  if (known && kind) return { strength: cap(3), items: [], via };
  const last = wordRe(w.words[0].split(" ").pop()!), filed = t.items.filter((x) => res.some((r, i) => r.test(x.s) && !notThat(w.words[i], x.n))), sorted = narrow(filed, (x) => last.test(x.n));
  if (filed.length) return { strength: cap(known ? 3 : 2), items: sorted.map((x) => x.m), via };
  if (all.length) return { strength: cap(known ? 2 : 1), items: all.map((x) => x.m), via };
  if (!known) return NONE;
  const near = t.items.filter((x) => last.test(x.n) && !notThat(w.words[0], x.n)); // "Crispy Fried Chicken" whose menu only says "2 pc chicken"
  return near.length || t.items.length < 8 ? { strength: cap(2), items: near.map((x) => x.m), via } : NONE;
}
/** Words for a kind of place, not a dish: no menu item has to say them. */
const KIND = /\b(?:all you can eat|happy hour|rooftop|brewery|brewpub|bar|pub|buffet|truck|deli|diner|cafe|bistro|winery|lounge|bakery|shop|house|market|creamery)\b/;

/* ---- Which dish to show ---- */
const BULK = /^\s*(?:substitute|swap|extra|sub (?:for|egg|with|in))\b|\b(?:order now|hoodie|t-?shirt|mug|add|kits?|jr|junior|senior|toddlers?|take (?:&|and|n) bake|half pound|(?:1\/2|\.5|per) lb|family|party|catering|kids?|childs?|children|serves|feeds|trays?|(?:half|full|small|medium|large) pan|platter for|whole|bulk|packs?|dozen|per pound|by the pound|lb|gift|bottle|frozen|uncooked|meal for)\b/i;
const MAIN = /\b(?:tacos?|burritos?|bowls?|plates?|pizza|pasta|spaghetti|burgers?|cheeseburger|sandwich|curry|ramen|pho|noodles?|chicken|steak|salmon|shrimp|ribs|bbq|roll|combo|platter|kebabs?|kabob|gyro|shawarma|fish|carne|pad thai|enchiladas?|fried rice|teriyaki|omelet\w*|pancakes?|benedict|wrap|club|panini|lasagna|brisket)\b/i;
/** What to show for a kind of kitchen when they named no dish. */
const SHOW: Record<string, RegExp> = {
  breakfast: /\b(?:eggs?|omelet\w*|pancakes?|waffles?|french toast|benedict|breakfast|chilaquiles|huevos|hash|scramble|bagels?)\b/, dessert: /\b(?:ice cream|gelato|cake|cookies?|brownie|pie|churros?|donuts?|sundae|cheesecake|pudding|croissant|cupcakes?|tart)\b/, coffee: /\b(?:latte|coffee|cappuccino|espresso|cold brew|americano|mocha|cortado|matcha)\b/,
  bbq: /\b(?:brisket|ribs?|pulled pork|bbq|tri tip|burnt ends)\b/, steakhouse: /\b(?:steak|ribeye|filet|new york|sirloin|tomahawk|porterhouse|flat iron)\b/, vegan: /\bvegan\b/, chicken: /\bchicken\b/, "fast food": /\b(?:burger|fries|tacos?|nuggets|sandwich|combo)\b/,
};
SHOW.brunch = SHOW.breakfast; SHOW.steak = SHOW.steakhouse; SHOW.barbecue = SHOW.bbq; SHOW.bakery = SHOW.dessert; SHOW.cafe = SHOW.coffee;
/** Served as: "Brisket Plate" is still brisket. */
const PLATED = /\s+(?:plates?|platters?|combos?|combination|dinners?|lunch|specials?|meals?|entrees?|baskets?|orders?|pieces?|pcs?|bowls?|small|medium|large|regular|\d+)$/;
/** Shown only when there is nothing better: not on the menu every day, a side, or a drink. */
const LESSER = /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|lunch|salad|soup of|side|bites|sticks|martini|cocktail|raki|wine|beer|soda|iced tea|lemonade|sampler|gift|dough|breakfast|sauces?)\b/;
/** "Chili Cheese Burger" is a burger; "Cheesy Burger Fries" is fries. */
const headOf = (n: string) => n.split(/\s*(?:[(,|:]| - | w\/| with | and | & | on )/)[0].replace(/[^a-z0-9]+$/, "");
const endsWith = (word: string) => new RegExp(`${wordRe(word).source}$`);
const mid = (items: SampleItem[]) => [...items].sort((a, b) => a.price - b.price || a.name.length - b.name.length)[Math.floor((items.length - 1) / 2)] ?? null;
const narrow = <T,>(list: T[], keep: (x: T) => boolean) => { const k = list.filter(keep); return k.length ? k : list; };
const clean = (s: string) => s.replace(/&quot;/g, "\"").replace(/&(?:#0?39|apos|rsquo);/g, "'").replace(/&amp;/g, "&").replace(/^\s*#?\d{1,3}\s*[.):-]\s*/, "").replace(/\s+/g, " ").trim();

/** Not a meal, whatever it costs. */
const SIP = /\b(?:beer|ipa|lager|pbr|ale|cider|wine|cart|\d+ ?oz|tea|coffee|latte|soda|coke|lemonade|juice|water|radiance|boba|horchata)\b|\d ?%/i;
const DRINK = /coffee|tea|boba|juice|smoothie|latte|beer|bar|wine|cocktail|margarita|dessert|cookie|donut|bakery|horchata|agua|taco|slice|ice|cake|shake/;
/** How many branches each name has. */
const chains = new WeakMap<object, Map<string, number>>();
function chainsOf(rows: readonly RealRow[]): Map<string, number> {
  let m = chains.get(rows);
  if (!m) { m = new Map(); for (const r of rows) { const k = brandKey(r.name, [r.neighborhood]); m.set(k, (m.get(k) ?? 0) + 1); } chains.set(rows, m); }
  return m;
}

/* ---- The search ---- */
/** `n` of a list, evenly spaced through it. */
const spread = <T,>(list: T[], n: number): T[] => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / Math.max(1, n - 1))]));
type Keep = { area: boolean; price: boolean; time: boolean; diet: boolean; also: boolean };
const ALL: Keep = { area: true, price: true, time: true, diet: true, also: true };

/** Kinds of food rather than places on a map: written small, and never put in front of a dish ("dessert gelato"). */
const PLAIN = new Set(["breakfast", "brunch", "dessert", "coffee", "cafe", "tea", "bakery", "seafood", "burger", "pizza", "chicken", "sandwich", "juice", "bar", "fast food", "vegan", "vegetarian", "steak", "steakhouse", "bbq", "barbecue", "soul food", "sushi", "asian fusion"]);
const MANY = /(cafe|box|torta|margarita|slice|croissant|panini|plate|platter|snack|combo|skewer|brownie|flauta|tostada|shake|cocktail|muffin|roll|kabob|shop|place|pancake|gordita|sope|taco|burger|burrito|salad|bowl|sandwich|wing|wrap|bagel|donut|doughnut|pancake|waffle|dumpling|smoothie|crepe|finger|tender|tamale|enchilada|arepa|noodle|rib|oyster|churro|cookie|gyro|kebab|bar|truck|buffet|pub|deli|diner|steak|hot dog|cupcake|house|steakhouse|quesadilla|nacho|milkshake|sub|pastry|brewery|winery|empanada|pupusa|omelette|omelet)$/;
const many = (x: string) => (MANY.test(x) && !/prime rib$|short rib$/.test(x) ? (/[^aeiou]y$/.test(x) ? `${x.slice(0, -1)}ies` : /(?:ch|sh|s|x)$/.test(x) ? `${x}es` : `${x}s`) : x);
const labelOf = (w: Want) => {
  const plain = !!w.cuisine && PLAIN.has(w.cuisine), d = w.words[0] ?? "", c = !w.cuisine ? "" : plain ? w.cuisine.replace("bbq", "BBQ") : w.cuisine.replace(/(^|\s)\p{L}/gu, (x) => x.toUpperCase());
  if (d === "all you can eat") return `all-you-can-eat ${!c ? "food" : plain ? c : `${c} food`}`;
  const dish = many(d).replace(/\bbbq\b/, "BBQ").replace(/^(korean|thai|cuban|chinese|japanese|mexican|indian|greek|french|italian|vietnamese|filipino|hawaiian|nashville|philly|california|jamaican)\b/, (x) => x[0].toUpperCase() + x.slice(1));
  return d ? (c && !plain && !d.includes(w.cuisine!) ? `${c} ${dish}` : dish) : plain ? many(c) : `${c} food`;
};
const list = (x: string[]) => (x.length < 3 ? x.join(" or ") : `${x.slice(0, -1).join(", ")} or ${x[x.length - 1]}`);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What "cheap" means when Haiku did not say: a meal at or under this. */
const CHEAP_MAX = 15;
const BROAD = new Set(["seafood", "dim sum"]); // kinds of food, not one dish
const FILLER = /\b(?:i|we|want|wants?|need|some|a|an|the|get|me|find|craving|food|foods|restaurants?|places?|please|pls)\b/g;
/**
 * Nothing but one dish we know, give or take filler ("tacos", "i want pizza"): plain word matching finds the same places Haiku does.
 * A cuisine is not enough: Haiku knows which dishes stand for it ("greek" should show a gyro, not the omelette).
 */
export function plainCraving(query: string): boolean {
  const left = fold(query).replace(/[^\p{L}\p{N} ]/gu, " ").replace(FILLER, " ").replace(/\s+/g, " ").trim();
  return !!left && !BROAD.has(left) && DISHES.some((d) => left === d.word || left === d.label.toLowerCase());
}

/** Without Haiku: what the plain word matching can tell. */
export function heardFromText(query: string, rows: readonly RealRow[], market: Market = "sd"): Heard {
  const at = placeInText(query, rows, market), rest = at?.rest || query, alts = parseCravings(rest);
  const wants: Want[] = alts.flatMap((a) => { const words = a.dish ? [a.dish] : a.terms; const cuisine = a.cuisineLabel?.toLowerCase() ?? null; return words.length || cuisine ? [{ cuisine, words, like: [] }] : []; });
  const miles = Number(/\b(\d{1,2}(?:\.\d)?)\s*(?:mi|miles?)\b/i.exec(query)?.[1]) || (NEAR_RE.test(query) ? 2 : null);
  return { reply: "", show: true, wants, orElse: [], name: null, avoid: [], diet: [], want: [], maxPrice: alts.some((a) => a.band) ? CHEAP_MAX : null, minPrice: null, openAt: /\bopen now\b/i.test(query) ? "now" : null, miles, place: at?.place.name ?? null, cant: null, also: [], local: false, count: null, alts };
}

export async function searchReal(heard: Heard, query: string, env: SearchEnv, opts: { limit?: number; within?: number } = {}): Promise<Result> {
  let limit = opts.limit ?? heard.count ?? FITS; const now = env.now ?? new Date(), market = env.market ?? "sd";
  const rows = env.rows.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && milesBetween(MARKETS[market].center, r) <= COUNTY);
  // A second word broader than the first ("carne asada" after "carne asada fries") would let anything in: kept only for a wider look.
  const part = (x: string, whole: string) => { const of = new Set(whole.split(" ")), its = x.split(" "); return its.length < of.size && its.every((y) => of.has(y)); };
  const exact = heard.wants.map((w) => ({ ...w, words: w.words.filter((x, i) => i === 0 || (!part(x, w.words[0]) && (KIND.test(w.words[0]) || !KIND.test(x)))) })); // nor a kind of place: "deli" after "pastrami on rye"
  /* Where */
  const said = heard.place && !isEverywhere(heard.place, market) ? heard.place : null;
  const written = heard.name ? null : missedPlace(query, rows, market), guess = said ? findPlace(said, rows, market) : null;
  const wrong = !!guess && !!written && !fold(query).includes(fold(said!)) && ![...written.hoods].some((h) => guess.hoods.has(h)); // "moonshine beach" is not Encinitas
  const place = wrong ? written : said ? guess ?? placeInText(query, rows, market)?.place ?? null : written, overlooked = !said && !!place;
  const strip = !!place && place.hoods.size > 1 && heard.miles == null && milesBetween(env.home, place) < 6; // a long street that starts by them: from their end
  const origin = strip ? env.home : place ?? env.home, miles = opts.within ?? (overlooked && (heard.miles ?? 9) <= 2 ? null : heard.miles);
  const inArea = (r: { lat: number; lng: number; neighborhood?: string | null }) => (miles != null ? milesBetween(origin, r) <= miles : place ? inPlace(place, r) : true);
  const lost = said && !place ? `I don't have ${said} on my map, so these are close to you. ` : "";
  /* When */
  const day = sdDay(now), at = heard.openAt === "now" ? localMinutes(now) : heard.openAt ? Number(heard.openAt.split(":")[0]) * 60 + Number(heard.openAt.split(":")[1]) : null;
  const timeLabel = at == null ? "" : heard.openAt === "now" ? "open now" : `open at ${formatMinutes(at)}`;
  const isOpen = (r: RealRow) => at == null || openIntervals(r.hours, day).some(([a, b]) => (at >= a && at < b) || (heard.openAt !== "now" && at < 300 && at + 1440 >= a && at + 1440 < b));
  /* What not */
  const no = anyRe(heard.avoid);
  const bannedRow = (r: RealRow) => heard.avoid.length > 0 && (heard.avoid.some((a) => KITCHEN[a] && kitchenFit(a, r.cuisine ?? "", "", fold(r.name)) === 3) || no.some((x) => x.test(fold(r.name))));
  const quick = heard.avoid.includes("fast food") || heard.minPrice != null || heard.local, branches = quick ? chainsOf(env.rows) : null;
  const isQuick = (r: RealRow) => CASUAL.has(r.cuisine ?? "") || /fast food|food court|food truck/.test(fold(tagsOf(r))) || /express|taco shop|terrace|drive|to go/.test(fold(r.name)) || (branches!.get(brandKey(r.name, [r.neighborhood])) ?? 0) >= 5;
  const known = (r: RealRow) => market !== "sd" || (r.reviewCount ?? 0) > 5 || r.plateScore?.percent != null;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const chain = heard.local ? chainsOf(env.rows) : null; // "hidden gem", "not a chain"
  const pool = rows.filter((r) => known(r) && !bannedRow(r) && !(quick && isQuick(r)) && !(chain && (chain.get(brandKey(r.name, [r.neighborhood])) ?? 0) >= 3));
  const okItem = (m: SampleItem) => !no.length || !no.some((x) => x.test(fold(m.name)) || x.test(fold(m.section)));
  /* How much */
  const { maxPrice: max, minPrice: min } = heard;
  const typical = (items: SampleItem[]) => mid(narrow(items.filter((m) => m.priced !== false), (m) => !BULK.test(m.name)));
  const priceOk = (p: SamplePlace, items: SampleItem[], named = false) => {
    if (max == null && min == null) return true;
    const t = typical(items); if (!t) return max != null ? p.band === "$" && max >= 12 : p.band === "$$$";
    const each = (ok: (n: number) => boolean) => items.filter((m) => m.priced !== false && ok(m.price) && !BULK.test(m.name) && !SIP.test(m.name)).length;
    if (min != null) { // somewhere nice is a menu full of dishes at that price, not one big platter at a taco shop
      const eats = meals(p).filter((m) => m.priced !== false && m.price < 150 && !/combo|\bmeal\b|pcs?\b|sandwich|burrito|soup|fried rice|breakfast|pancake|drumstick/i.test(m.name)), dear = eats.filter((m) => m.price >= min).length;
      if (eats.length >= 8 && eats.every((m) => m.price >= 18)) return false; // no $12 starter anywhere: delivery prices, not a nice place
      if (!((dear >= 8 && dear / eats.length >= 0.4) || (named && dear >= 5 && t.price >= min)) || CASUAL.has(p.cuisine) || /taco shop|\bpizza\b|express|wings|deli\b|buffet|market|grocery/.test(textOf(p).name)) return false;
    }
    return max == null || t.price <= max || (max <= 10 && each((n) => n <= max) >= 3);
  };

  let diet = heard.diet; const typedText = fold(query);
  type Cand = Fit & { p: SamplePlace; want: number; mi: number; cost: number; like?: Want };
  const judge = (p: SamplePlace, wants: Want[], keep: Keep): Cand | null => {
    const t = textOf(p); let best: Cand | null = null;
    const diets = keep.diet ? diet.map((d) => DIET[d]) : [];
    const dietPlace = diets.every((d) => d.place.test(t.name) || d.place.test(t.tags));
    if (keep.also && heard.also.some((x) => { const re = DIET[x]?.dish ?? wordRe(x); return !re.test(t.name) && !re.test(t.tags) && !t.items.some((i) => re.test(i.n) || re.test(i.s)); })) return null;
    let eaten: SampleItem[] | null = null; const eats = () => (eaten ??= meals(p).filter(okItem));
    const tryWant = (w: Want | null, i: number) => {
      let f: Fit;
      if (w) { f = fitWant(p, w); if (!f.strength) return; if (f.items.length) { const ok = f.items.filter(okItem); if (!ok.length) return; f = { ...f, items: ok }; }
        if (heard.want.length && f.items.length) { const hot = f.items.filter((m) => flavorsIn(`${m.name} ${m.section}`).some((x) => heard.want.includes(x))); f = hot.length ? { ...f, items: hot } : { ...f, strength: 1 }; } }
      else if (heard.want.length) { const hot = eats().filter((m) => flavorsIn(m.name).some((x) => heard.want.includes(x))); if (!hot.length) return; f = { strength: hot.length >= 3 ? 2 : 1, items: hot, via: "menu" }; }
      else { if (NOT_DINNER.has(p.cuisine) || VENUE.test(t.name) || p.group === "sweets" || eats().length < 3) return; f = { strength: 3, items: [], via: null }; }
      if (diets.length && !dietPlace) {
        const meaty = (m: SampleItem) => (diet.includes("vegetarian") || diet.includes("vegan")) && MEAT.test(fold(m.name)) && !/vegan|vegetarian|veggie|plant|impossible|beyond|meatless/.test(fold(m.name));
        const good = (m: SampleItem) => !meaty(m) && diets.every((d) => d.dish.test(fold(m.name)) || d.dish.test(fold(m.section)) || (d === DIET.vegetarian && !MEAT.test(fold(m.name)) && (isVegDish(m.name) || VEG.test(fold(m.name)))) || d.place.test(t.tags));
        let own = (f.items.length ? f.items : p.menu.filter(okItem)).filter(good); if (!own.length && w && !w.words.length) own = p.menu.filter(okItem).filter(good); if (!own.length) return;
        f = { ...f, items: own, strength: Math.min(f.strength, own.length >= 3 ? 2 : 1) };
      } else if (diets.length) f = { ...f, items: narrow(f.items, (m) => diets.every((d) => d.dish.test(fold(m.name)))) };
      if (w?.words.length && !diets.length && MEATY.test(w.words[0]) && !/vegan|veggie|plant|impossible|beyond/.test(typedText) && !heard.also.some((x) => DIET[x])) {
        const meat = (m: SampleItem) => !FAKE.test(m.name) && !DIET.vegan.dish.test(fold(m.name));
        if (DIET.vegan.place.test(t.name) || DIET.vegan.place.test(t.tags) || !f.items.some(meat)) f = { ...f, strength: 1 }; else f = { ...f, items: f.items.filter(meat) };
      }
      const basis = f.items.length ? f.items : eats().length ? eats() : p.menu.filter(okItem);
      if (keep.price && !priceOk(p, basis, !!w?.words.length && f.items.length > 0)) return;
      const mi = milesBetween(origin, p), c: Cand = { ...f, p, want: i, mi, cost: typical(basis)?.price ?? 999 };
      if (!best || c.strength > best.strength) best = c;
    };
    if (wants.length) wants.forEach(tryWant); else tryWant(null, 0);
    return best;
  };
  const served = new Map<string, ReadonlySet<string>>();
  /** Everything that fits, closest first, fetching the menus it still needs. */
  const attempt = async (wants: Want[], keep: Keep): Promise<Cand[]> => {
    const here = pool.filter((r) => (!keep.area || inArea(r)) && (!keep.time || isOpen(r)));
    const run = () => {
      const all = here.flatMap((r) => { const p = env.loaded.get(r.id); const c = p && judge(p, wants, keep); return c ? [c] : []; });
      const drop = !keep.price && (max != null || min != null); // nothing in budget: the nearest thing to the budget leads
      all.sort((a, b) => (drop ? (max != null ? a.cost - b.cost : b.cost - a.cost) : 0) || a.mi + FAR_FIT[a.strength] - b.mi - FAR_FIT[b.strength]);
      const brands = new Set<string>(); // one branch of a chain, the closest
      return all.filter((c) => { const k = brandKey(c.p.name, [c.p.hood]); if (brands.has(k)) return false; brands.add(k); return true; });
    };
    const got = run();
    const wide = opts.within != null && opts.within > env.complete; // past the menus in hand: some from all over the circle
    if (!wide && !place && got.filter((c) => c.strength >= 2 && c.mi <= env.complete).length >= limit) return got;
    const words = [...wants.flatMap((w) => w.words), ...(keep.diet && !wants.length ? diet.flatMap((d) => DIET[d].words) : [])];
    const key = words.join("|"); if (words.length && !served.has(key)) served.set(key, await env.serving(words));
    const ids = served.get(key), res = anyRe(words), kinds = wants.flatMap((w) => (w.cuisine ? [w.cuisine] : []));
    const need = here.filter((r) => {
      if (env.loaded.has(r.id)) return false;
      if (!words.length && !kinds.length) return true;
      const name = fold(r.name), tags = fold(tagsOf(r));
      return !!ids?.has(r.id) || res.some((x) => x.test(name) || x.test(tags)) || kinds.some((k) => kitchenFit(k, r.cuisine ?? "", tags, name) > 0);
    }).map((r) => ({ ...r, mi: milesBetween(origin, r) })).sort((a, b) => a.mi - b.mi);
    need.splice(0, need.length, ...(wide ? spread(need, 60) : need.slice(0, place || miles != null ? 200 : 120)));
    if (!need.length) return got;
    await env.load(need);
    return run();
  };

  /* A restaurant by name */
  const chips: string[] = []; let missingName = "";
  if (heard.name) {
    const k = nameKey(heard.name), near = (x: string) => x === k || (k.length >= 4 && x.startsWith(k)) || (k.length >= 5 && x.includes(k)) || (x.length >= 5 && k.startsWith(x));
    const hits = rows.filter((r) => near(nameKey(r.name))).map((r) => ({ ...r, mi: milesBetween(origin, r) })).sort((a, b) => a.mi - b.mi);
    const mine = narrow(hits, (r) => inArea(r)).slice(0, limit);
    if (mine.length) {
      await env.load(mine.filter((r) => !env.loaded.has(r.id)));
      const picks = mine.map((r): Pick => { const p = env.loaded.get(r.id) ?? bare(r); const c = p.menu.length ? judge(p, heard.wants, { ...ALL, price: false }) : null; const d = p.menu.length ? show(p, c, heard.wants) : null; return { p, dish: d ? clean(d.name) : null, price: d && d.priced !== false ? d.price : null, via: null, away: milesBetween(env.home, r) }; });
      const n = mine[0].name;
      return { picks, place, chips: [heard.name], vague: false, line: `${lost}${picks.length === 1 ? `Found it: ${n}.` : `Found ${picks.length}, closest first.`}${cannot()}` };
    }
    limit = Math.max(limit, FITS);
    missingName = `I don't have ${heard.name} on my map, so here's something like it. `; chips.push(heard.name);
  }

  function bare(r: RealRow): SamplePlace {
    return { id: r.id, name: r.name, lat: r.lat, lng: r.lng, cuisine: r.cuisine ?? "Restaurant", group: "other", band: "$$", plate: r.plateScore?.percent ?? null, hood: r.neighborhood ?? "", menu: [], mi: milesBetween(origin, r), hours: null, style: null, veg: 0, tags: tagsOf(r) };
  }
  function cannot() {
    if (heard.cant) return ` I can't check “${heard.cant}” yet.`;
    return place && !heard.name && /\b(?:blvd|boulevard|ave|avenue|street|road|trolley|exit)\b/i.test(query) ? " I only know the neighborhood, not the exact street." : "";
  }
  /** The dish that answers them: called what they said, in their budget, sold to one person. */
  function show(p: SamplePlace, c: Fit | null, wants: Want[], w?: Want): SampleItem | null {
    let items = c?.items.length ? c.items : narrow(narrow(meals(p), okItem), (m) => MAIN.test(m.name));
    if (!items.length) items = p.menu.filter(okItem);
    items = narrow(items, (m) => !BULK.test(m.name) && !BULK.test(m.section)); items = narrow(items, (m) => m.priced !== false);
    if (max != null) { const under = (m: SampleItem) => m.priced !== false && m.price <= max; if (!items.some(under)) items = [...items, ...p.menu.filter((m) => okItem(m) && !isAddOn(m) && !SIP.test(m.name) && under(m) && m.price >= Math.min(4, max))]; items = narrow(items, under); if (!DRINK.test(w?.words[0] ?? "")) items = narrow(items, (m) => !SIP.test(m.name)); }
    if (min != null) items = narrow(items, (m) => m.price >= min); else items = narrow(items, (m) => m.price <= 45);
    if (!w) for (const x of [...diet, ...heard.also]) if (DIET[x]) items = narrow(narrow(p.menu, (m) => okItem(m) && !isAddOn(m) && !BULK.test(m.name) && m.price >= 5), (m) => DIET[x].dish.test(fold(m.name)) || (x === "vegetarian" && isVegDish(m.name) && !MEAT.test(fold(m.name)))); // the dish shown is one they can eat
    if ([...diet, ...heard.also].some((x) => x === "vegetarian" || x === "vegan") && !w) items = narrow(items, (m) => !MEAT.test(fold(m.name)) || DIET.vegetarian.dish.test(fold(m.name)));
    if (heard.want.length) items = narrow(items, (m) => flavorsIn(m.name).some((x) => heard.want.includes(x)));
    if (w?.words.length || w?.like.length) for (const x of (w.words.length ? w.words : w.like).slice(0, w.words.length ? 1 : 0)) items = narrow(items, (m) => wordRe(x).test(fold(m.name)));
    else if (w?.cuisine) { const re = SHOW[w.cuisine] ?? (FAMILY[w.cuisine] ? wordRe(w.cuisine) : null); if (re) items = narrow(narrow(p.menu, okItem), (m) => re.test(fold(m.name)) && !BULK.test(m.name)); }
    const askedFor = w ? [w.cuisine ?? "", ...w.words, ...w.like].join(" ") : "";
    items = narrow(items, (m) => { const hit = LESSER.exec(fold(m.name)); return !hit || askedFor.includes(hit[0]); });
    if (!DRINK.test(askedFor + (w?.cuisine ?? ""))) items = narrow(items, (m) => m.price >= 4);
    return mid(items);
  }

  /* Everything they asked for, then one thing less at a time */
  const has = { area: miles != null || !!place, price: max != null || min != null, time: at != null, diet: heard.diet.length > 0, also: heard.also.length > 0 };
  const less = (x: Partial<Keep>): Keep => ({ ...ALL, ...x });
  const steps: Keep[] = [ALL, less({ also: false }), less({ price: false }), less({ time: false }), less({ area: false }), less({ area: false, also: false }), less({ area: false, price: false }), less({ area: false, time: false }), less({ area: false, price: false, time: false, also: false })]
    .filter((s, i) => i === 0 || ((opts.within == null || s.area) && (s.price || has.price) && (s.area || has.area) && (s.time || has.time) && (s.also || has.also)));
  if (has.also && has.area) steps.sort((a, b) => Number(b.also) - Number(a.also)); // both foods a little farther beats one of them here
  let loosened = false, wants: Want[] = exact, found: Cand[] = [], used = ALL, swapped = "", dietLost = false;
  for (const s of steps) { found = await attempt(wants, s); used = s; if (found.length) break; }
  const asked = list(heard.wants.map(labelOf));
  // A kind of kitchen AND a dish can be too much to ask of one place: the dish anywhere, then that kitchen without it.
  const both = exact.filter((w) => w.cuisine && w.words.length), signed = heard.wants.filter((w) => !w.words.length && w.like.length);
  const looser: Want[][] = [
    ...(both.length || signed.length ? [[...both.map((w) => ({ cuisine: null, words: w.words, like: [] })), ...signed.map((w) => ({ cuisine: null, words: w.like, like: [] }))]] : []),
    ...(both.length ? [both.map((w) => ({ cuisine: w.cuisine, words: [], like: w.like }))] : []),
    ...(heard.wants.some((w, i) => w.words.length > exact[i].words.length) ? [heard.wants] : []),
  ];
  if (!found.length) for (const l of looser) { for (const s of steps) { used = s; found = await attempt(l, s); if (found.length) break; } if (found.length) { wants = l; loosened = !(l === looser[0] && both.length); break; } }
  let kept = heard.diet;
  if (!found.length && heard.diet.length > 1) for (const d of heard.diet) { diet = [d]; found = await attempt(wants, ALL); if (found.length) { used = ALL; kept = diet; break; } }
  if (!found.length && has.diet) { for (const s of steps) { used = { ...s, diet: false }; found = await attempt(wants, used); if (found.length) { dietLost = true; break; } } }
  if (!found.length && heard.wants.length) {
    for (const w of heard.orElse) { wants = [{ cuisine: KITCHEN[w] ? w : null, words: KITCHEN[w] ? [] : [w], like: [] }]; for (const s of steps) { used = s; found = await attempt(wants, s); if (found.length) break; } if (found.length) { swapped = w; break; } }
    if (!found.length) { wants = []; swapped = "somewhere good to eat"; for (const s of steps) { used = s; found = await attempt([], s); if (found.length) break; } }
  }
  if (!found.length && opts.within == null) { used = { area: false, price: false, time: false, diet: false, also: false }; wants = []; found = await attempt([], used); }

  /* Only one or two: keep them on top and fill up with the closest thing to it, saying so */
  const more: Cand[] = []; let outside = false;
  if (!swapped && found.length < Math.min(3, limit) && !opts.limit) {
    const have = new Set(found.map((c) => brandKey(c.p.name, [c.p.hood])));
    if (has.area && used.area) for (const c of (await attempt(wants, { ...used, area: false })).filter((c) => !have.has(brandKey(c.p.name, [c.p.hood]))).slice(0, limit - found.length)) { have.add(brandKey(c.p.name, [c.p.hood])); more.push({ ...c, want: -1, like: wants[c.want] }); outside = true; }
    if (heard.wants.length && more.length + found.length < limit) for (const w of [...looser, ...heard.orElse.map((x): Want[] => [{ cuisine: KITCHEN[x] ? x : null, words: KITCHEN[x] ? [] : [x], like: [] }])]) {
      const next = (await attempt(w, used)).filter((c) => !have.has(brandKey(c.p.name, [c.p.hood])));
      for (const c of next.slice(0, limit - found.length - more.length)) { have.add(brandKey(c.p.name, [c.p.hood])); more.push({ ...c, want: -1, like: w[c.want] }); }
      if (found.length + more.length >= limit) break;
    }
  }

  /* Up to `limit`, taking turns when they named more than one thing */
  if (!wants.length && !opts.limit) { // nothing named: one of each kind of food before a second of any
    const kinds = new Set<string>(), one: Cand[] = [], again: Cand[] = [];
    if (env.seen?.size && miles == null) { const fresh = found.filter((c) => !env.seen!.has(c.p.id)); if (fresh.length >= limit) found = fresh; }
    for (const c of found) { if (kinds.has(c.p.cuisine)) again.push(c); else { kinds.add(c.p.cuisine); one.push(c); } }
    if (used.price || !has.price) found = [...one.filter((c) => c.mi < (one[0]?.mi ?? 0) + 4), ...again, ...one.filter((c) => c.mi >= (one[0]?.mi ?? 0) + 4)];
  }
  const turns = wants.length > 1 ? wants.map((_, i) => found.filter((c) => c.want === i)) : [found];
  const out: Cand[] = []; for (let k = 0; out.length < limit && k < found.length; k++) for (const t of turns) if (t[k] && out.length < limit) out.push(t[k]);
  if (opts.limit && found.length > limit) { // the slider: his best few, then others spread over the distance
    const best = out.slice(0, FITS), rest = found.filter((c) => !best.includes(c)).sort((a, b) => a.mi - b.mi), n = limit - best.length;
    out.splice(0, out.length, ...best, ...spread(rest, n));
  }
  if (used.price || !has.price) out.sort((a, b) => a.mi - b.mi); // chosen by fit, listed nearest first
  out.push(...more);
  const picks = out.map((c): Pick => { const w: Want | undefined = c.like ?? wants[c.want], d = show(c.p, c, wants, w); return { p: { ...c.p, mi: c.mi }, dish: d ? clean(d.name) : null, price: d && d.priced !== false ? d.price : null, via: c.via, tag: wants.length > 1 && w ? labelOf(w) : undefined, away: milesBetween(env.home, byId.get(c.p.id) ?? c.p) }; });

  /* What he says */
  const where = place ? (miles != null ? `within ${miles} mi of ${place.name}` : (place.hoods.has(place.name) && out.length > 0 && out.every((c) => c.p.hood === out[0].p.hood && place.hoods.has(c.p.hood)) ? `in ${out[0].p.hood}` : `around ${place.name}`)) : miles != null ? `within ${plural(miles, "mile")}` : out.length && out[0].mi > 12 ? (out.length === 1 ? `about ${Math.round(out[0].mi)} miles away` : `, the closest ${Math.round(out[0].mi)} miles away`) : "near you";
  const missed = wants.length > 1 ? wants.filter((w) => !out.some((c) => fitWant(c.p, w).strength)) : [];
  const typed = fold(query), told = missed.filter((w) => w.words.some((x) => typed.includes(x))).map(labelOf); // only what they typed themselves
  const what = [asked && !swapped ? ` for ${list(wants.filter((w) => !missed.includes(w)).map(labelOf))}${used.also && has.also ? ` with ${heard.also.map((x) => (DIET[x] ? `${x} options` : many(x))).join(" and ")}` : ""}` : "", kept.length && !dietLost ? ` with ${kept.join(" and ")} options` : "", used.price && max != null ? ` around $${Math.round(max)} or less` : "", used.time && at != null ? ` ${timeLabel}` : ""].join("");
  const gave: string[] = [];
  if (swapped) gave.push(`I don't see ${asked} on any menu I have, so here's ${swapped === "somewhere good to eat" ? swapped : `the closest thing: ${swapped}`}.`);
  if (loosened) gave.push(`Nothing that's exactly ${asked}, so here's the closest thing.`);
  if (!used.also && has.also) gave.push(`I couldn't find one place with ${list(heard.also.map(many))} too, so these have ${asked || "the rest"}.`);
  const unsure = heard.diet.filter((d) => !kept.includes(d));
  if (dietLost) gave.push(`I can't confirm ${heard.diet.join(" and ")} for that, so ask before you order.`);
  if (!used.area && has.area) gave.push(`Nothing like that ${where}, so these are the closest to ${place ? "it" : "you"}.`);
  if (!used.price && has.price) gave.push(max != null ? `Nothing under $${Math.round(max)}, so these are the cheapest.` : "Nothing that fancy, so these are the nicest.");
  if (!used.time && has.time) gave.push(`I can't tell who's ${timeLabel}, so check the hours first.`);
  const plain = `${plural(picks.length - more.length, "spot")}${what} ${where}${outside ? `, then ${place && more.every((c) => c.mi < 6) ? "more just outside it" : "the closest past that"}` : more.length ? ", then the closest things to it" : ""}.`.replace(" ,", ",");
  const line = [lost || missingName ? "" : gave.length ? "" : plain, lost.trim(), missingName.trim(), ...gave].filter(Boolean).join(" ") + (told.length ? ` No ${list(told)} there.` : "") + (unsure.length && !dietLost ? ` I can't confirm ${unsure.join(" or ")}, so ask them.` : "") + (/allerg/i.test(query) ? " Always tell them about the allergy." : "") + cannot();
  chips.push(...heard.wants.map(labelOf), ...heard.diet, ...(max != null ? [`under $${Math.round(max)}`] : []), ...(at != null ? [timeLabel] : []), ...(place ? [place.name] : []), ...(miles != null ? [`${miles} mi`] : []));
  return { picks, line: picks.length ? line : "I couldn't load any places just now. Try me again in a second.", place, chips: [...new Set(chips)].slice(0, 6), vague: !heard.wants.length && !heard.name && !said && !place && heard.miles == null };
}
