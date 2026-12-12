/**
 * Plate and restaurant labels for feed search - pure, no database.
 *
 * Three vocabularies live in the database (posts.category, posts.traits,
 * restaurants.occasions; NULL = not labeled). A search that names one of them
 * ("sandwich", "drinks", "healthy", "date night") returns every labeled match
 * and ONLY those; rows that were never labeled still fall back to word
 * matching (see `searchFeedPosts`, `scoreOf`).
 *
 * `LABEL_QUERIES` maps what a person types to the labels it means.
 * `guessPlateCategory` labels a new post on publish from its dish name.
 */

export const PLATE_CATEGORIES = [
  "sandwich", "burger", "pizza", "taco", "burrito", "salad", "bowl", "pasta", "noodles", "soup",
  "sushi", "poke", "seafood", "chicken", "wings", "steak", "bbq", "breakfast", "bagel", "pastry",
  "dessert", "ice cream", "coffee", "matcha", "tea", "boba", "smoothie", "juice", "cocktail",
  "beer", "wine", "soda", "appetizer", "side", "fries", "other",
] as const;

export const PLATE_TRAITS = [
  "healthy", "indulgent", "vegetarian", "vegan", "spicy", "sweet", "comfort", "shareable",
  "light", "hearty", "breakfast", "late night", "cheap", "fancy",
] as const;

export const RESTAURANT_OCCASIONS = [
  "date night", "special occasion", "groups", "casual", "quick bite", "late night", "happy hour",
  "drinks", "brunch", "coffee and study", "family", "views", "upscale", "cheap eats", "healthy",
  "dessert stop", "takeout", "sports bar", "outdoor seating",
] as const;

export type PlateLabels = {
  categories?: readonly string[];
  traits?: readonly string[];
  occasions?: readonly string[];
};

const DRINK_CATEGORIES = ["coffee", "matcha", "tea", "boba", "smoothie", "juice", "cocktail", "beer", "wine", "soda"];
const BREAKFAST: PlateLabels = { categories: ["breakfast", "bagel"], traits: ["breakfast"], occasions: ["brunch"] };
const SWEETS: PlateLabels = { categories: ["dessert", "ice cream", "pastry"] };
const CHEAP: PlateLabels = { traits: ["cheap"], occasions: ["cheap eats"] };
const FANCY: PlateLabels = { traits: ["fancy"], occasions: ["upscale", "special occasion"] };
const DATE: PlateLabels = { occasions: ["date night"] };

/** Plural spellings the category name alone does not give. */
const PLURALS: Readonly<Record<string, string>> = {
  sandwich: "sandwiches",
  pastry: "pastries",
  "ice cream": "ice creams",
  poke: "pokes",
};

const own = (): Record<string, PlateLabels> => {
  const out: Record<string, PlateLabels> = {};
  for (const c of PLATE_CATEGORIES) {
    if (c === "other") continue;
    out[c] = { categories: [c] };
    out[PLURALS[c] ?? (c.endsWith("s") ? c : `${c}s`)] = { categories: [c] };
  }
  return out;
};

/**
 * Lowercase phrase (1-3 words) -> the labels it means. Matched like the
 * neighborhood and food phrases: the longest phrase first.
 */
const BASE_LABEL_QUERIES: Readonly<Record<string, PlateLabels>> = {
  ...own(),
  // Groups of categories.
  drink: { categories: DRINK_CATEGORIES },
  drinks: { categories: DRINK_CATEGORIES },
  beverage: { categories: DRINK_CATEGORIES },
  beverages: { categories: DRINK_CATEGORIES },
  cocktails: { categories: ["cocktail", "beer", "wine"] },
  alcohol: { categories: ["cocktail", "beer", "wine"] },
  booze: { categories: ["cocktail", "beer", "wine"] },
  beers: { categories: ["beer"] },
  wines: { categories: ["wine"] },
  margarita: { categories: ["cocktail"] },
  margaritas: { categories: ["cocktail"] },
  martini: { categories: ["cocktail"] },
  martinis: { categories: ["cocktail"] },
  latte: { categories: ["coffee"] },
  lattes: { categories: ["coffee"] },
  espresso: { categories: ["coffee"] },
  "cold brew": { categories: ["coffee"] },
  "bubble tea": { categories: ["boba"] },
  "milk tea": { categories: ["boba"] },
  dessert: SWEETS,
  desserts: SWEETS,
  sweets: SWEETS,
  "sweet treat": SWEETS,
  "sweet treats": SWEETS,
  "fried chicken": { categories: ["chicken", "wings"] },
  chicken: { categories: ["chicken", "wings"] },
  wing: { categories: ["wings"] },
  noodle: { categories: ["noodles"] },
  sub: { categories: ["sandwich"] },
  subs: { categories: ["sandwich"] },
  hoagie: { categories: ["sandwich"] },
  hoagies: { categories: ["sandwich"] },
  "deli sandwich": { categories: ["sandwich"] },
  "deli sandwiches": { categories: ["sandwich"] },
  bowl: { categories: ["bowl", "poke"] },
  bowls: { categories: ["bowl", "poke"] },
  starter: { categories: ["appetizer"] },
  starters: { categories: ["appetizer"] },
  appetizers: { categories: ["appetizer"] },
  breakfast: BREAKFAST,
  brunch: BREAKFAST,
  // Traits.
  healthy: { traits: ["healthy"] },
  health: { traits: ["healthy"] },
  "healthy food": { traits: ["healthy"] },
  clean: { traits: ["healthy", "light"] },
  light: { traits: ["healthy", "light"] },
  veggie: { traits: ["vegetarian", "vegan"] },
  vegetarian: { traits: ["vegetarian", "vegan"] },
  vegan: { traits: ["vegan"] },
  spicy: { traits: ["spicy"] },
  hot: { traits: ["spicy"] },
  cheap: CHEAP,
  budget: CHEAP,
  "under 10": CHEAP,
  "cheap eats": CHEAP,
  comfort: { traits: ["comfort"] },
  "comfort food": { traits: ["comfort"] },
  fancy: FANCY,
  upscale: FANCY,
  "fine dining": FANCY,
  shareable: { traits: ["shareable"] },
  share: { traits: ["shareable"] },
  apps: { categories: ["appetizer"], traits: ["shareable"] },
  // Occasions.
  "date night": DATE,
  date: DATE,
  "date spot": DATE,
  romantic: DATE,
  anniversary: { occasions: ["date night", "special occasion"] },
  groups: { occasions: ["groups"] },
  group: { occasions: ["groups"] },
  "big group": { occasions: ["groups"] },
  friends: { occasions: ["groups"] },
  "late night": { traits: ["late night"], occasions: ["late night"] },
  "happy hour": { occasions: ["happy hour"] },
  views: { occasions: ["views"] },
  view: { occasions: ["views"] },
  waterfront: { occasions: ["views"] },
  rooftop: { occasions: ["views"] },
  study: { occasions: ["coffee and study"] },
  work: { occasions: ["coffee and study"] },
  laptop: { occasions: ["coffee and study"] },
  family: { occasions: ["family"] },
  kids: { occasions: ["family"] },
  "quick bite": { occasions: ["quick bite"] },
  quick: { occasions: ["quick bite"] },
  fast: { occasions: ["quick bite"] },
  takeout: { occasions: ["takeout"] },
  "take out": { occasions: ["takeout"] },
  "to go": { occasions: ["takeout"] },
  "sports bar": { occasions: ["sports bar"] },
  "game day": { occasions: ["sports bar"] },
  outdoor: { occasions: ["outdoor seating"] },
  outdoors: { occasions: ["outdoor seating"] },
  patio: { occasions: ["outdoor seating"] },
  birthday: { occasions: ["special occasion"] },
  celebration: { occasions: ["special occasion"] },
  casual: { occasions: ["casual"] },
};

/* Detail labels (2026-12-11): main ingredient, the DISH's cuisine, diet, meal,
   how it is made, flavor, temperature, size, craving and drink detail. They
   live in posts.traits beside the first set. */
const DETAIL_LABEL_QUERIES: Readonly<Record<string, PlateLabels>> = {
  "chicken": { traits: ["chicken"] },
  "beef": { traits: ["beef"] },
  "pork": { traits: ["pork"] },
  "fish": { traits: ["fish"] },
  "shrimp": { traits: ["shrimp"] },
  "seafood": { traits: ["seafood"] },
  "tofu": { traits: ["tofu"] },
  "egg": { traits: ["egg"] },
  "cheese": { traits: ["cheese"] },
  "bacon": { traits: ["bacon"] },
  "steak": { traits: ["steak"] },
  "avocado": { traits: ["avocado"] },
  "potato": { traits: ["potato"] },
  "rice": { traits: ["rice"] },
  "beans": { traits: ["beans"] },
  "mushroom": { traits: ["mushroom"] },
  "eggs": { traits: ["egg"] },
  "cheesy": { traits: ["cheese"] },
  "potatoes": { traits: ["potato"] },
  "mushrooms": { traits: ["mushroom"] },
  "prawns": { traits: ["shrimp"] },
  "carne asada": { traits: ["steak","beef"] },
  "mexican": { traits: ["mexican"] },
  "mexican food": { traits: ["mexican"] },
  "italian": { traits: ["italian"] },
  "italian food": { traits: ["italian"] },
  "japanese": { traits: ["japanese"] },
  "japanese food": { traits: ["japanese"] },
  "chinese": { traits: ["chinese"] },
  "chinese food": { traits: ["chinese"] },
  "thai": { traits: ["thai"] },
  "thai food": { traits: ["thai"] },
  "vietnamese": { traits: ["vietnamese"] },
  "vietnamese food": { traits: ["vietnamese"] },
  "korean": { traits: ["korean"] },
  "korean food": { traits: ["korean"] },
  "indian": { traits: ["indian"] },
  "indian food": { traits: ["indian"] },
  "hawaiian": { traits: ["hawaiian"] },
  "hawaiian food": { traits: ["hawaiian"] },
  "mediterranean": { traits: ["mediterranean"] },
  "mediterranean food": { traits: ["mediterranean"] },
  "american": { traits: ["american"] },
  "american food": { traits: ["american"] },
  "french": { traits: ["french"] },
  "french food": { traits: ["french"] },
  "gluten free": { traits: ["gluten free"] },
  "gf": { traits: ["gluten free"] },
  "dairy free": { traits: ["dairy free"] },
  "high protein": { traits: ["high protein"] },
  "protein": { traits: ["high protein"] },
  "low carb": { traits: ["low carb"] },
  "keto": { traits: ["low carb"] },
  "lunch": { traits: ["lunch"] },
  "dinner": { traits: ["dinner"] },
  "snack": { traits: ["snack"] },
  "snacks": { traits: ["snack"] },
  "late night": { traits: ["late night"] },
  "late night food": { traits: ["late night"] },
  "drunk food": { traits: ["late night"] },
  "fried": { traits: ["fried"] },
  "deep fried": { traits: ["fried"] },
  "grilled": { traits: ["grilled"] },
  "raw": { traits: ["raw"] },
  "baked": { traits: ["baked"] },
  "smoked": { traits: ["smoked"] },
  "savory": { traits: ["savory"] },
  "sweet": { traits: ["sweet"] },
  "sour": { traits: ["sour"] },
  "tangy": { traits: ["sour"] },
  "smoky": { traits: ["smoky","smoked"] },
  "rich": { traits: ["rich"] },
  "fresh": { traits: ["fresh"] },
  "iced": { traits: ["iced","frozen"] },
  "cold": { traits: ["iced","frozen"] },
  "frozen": { traits: ["frozen"] },
  "big portion": { traits: ["big portion","hearty"] },
  "big portions": { traits: ["big portion","hearty"] },
  "huge": { traits: ["big portion","hearty"] },
  "filling": { traits: ["big portion","hearty"] },
  "small plate": { traits: ["small plate"] },
  "small plates": { traits: ["small plate"] },
  "hangover": { traits: ["hangover food"] },
  "hangover food": { traits: ["hangover food"] },
  "hungover": { traits: ["hangover food"] },
  "post workout": { traits: ["post-workout","high protein"] },
  "post-workout": { traits: ["post-workout","high protein"] },
  "gym": { traits: ["post-workout","high protein"] },
  "cozy": { traits: ["cozy","comfort"] },
  "cosy": { traits: ["cozy","comfort"] },
  "treat yourself": { traits: ["treat yourself"] },
  "treat": { traits: ["treat yourself"] },
  "quick": { traits: ["quick"] },
  "caffeine": { traits: ["caffeine"] },
  "caffeinated": { traits: ["caffeine"] },
  "decaf": { traits: ["no caffeine"] },
  "no caffeine": { traits: ["no caffeine"] },
  "alcoholic": { traits: ["alcoholic"] },
  "alcohol": { traits: ["alcoholic"] },
  "booze": { traits: ["alcoholic"] },
  "mocktail": { traits: ["mocktail"] },
  "mocktails": { traits: ["mocktail"] },
  "non alcoholic": { traits: ["mocktail"] },
};

/** Both tables, a phrase in both meaning either: `chicken` is the chicken and wings types or anything made with chicken. */
export const LABEL_QUERIES: Readonly<Record<string, PlateLabels>> = (() => {
  const out: Record<string, PlateLabels> = { ...BASE_LABEL_QUERIES };
  for (const [k, v] of Object.entries(DETAIL_LABEL_QUERIES)) {
    const b = out[k];
    out[k] = b ? { ...b, traits: [...new Set([...(b.traits ?? []), ...(v.traits ?? [])])] } : v;
  }
  return out;
})();

/* ---- Labeling a new post ------------------------------------------------ */

/** [category, dish-name pattern], first match wins; order is the precedence. */
const CATEGORY_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["matcha", /matcha/],
  ["boba", /boba|bubble tea|milk tea|tapioca/],
  ["smoothie", /smoothie/],
  ["coffee", /\blatte\b|espresso|cold brew|cappuccino|americano|macchiato|cortado|\bmocha\b|\bcoffee\b|pour[- ]over/],
  ["tea", /\btea\b|\bchai\b/],
  ["cocktail", /margarita|martini|\btini\b|spritz|mojito|old fashioned|negroni|mai tai|cocktail|sangria|mimosa|paloma|sparkling wine|prosecco|champagne|(?<!alla )\bvodka\b|tequila|whiskey|\bbourbon\b/],
  ["juice", /\bjuice\b|refresher|lemonade|agua fresca/],
  ["ice cream", /ice cream|gelato|froyo|frozen yogurt|soft serve|sundae/],
  ["poke", /\bpoke\b/],
  ["pizza", /\bpizza\b|\bslices?\b|margherita|flatbread|calzone/],
  ["beer", /\bbeers?\b|\bipa\b|\blager\b|\bstout\b/],
  ["wine", /\bwine\b|merlot|chardonnay|cabernet|pinot|prosecco/],
  ["soda", /\bsoda\b|\bcoke\b|root beer|\bsprite\b/],
  ["appetizer", /egg rolls?|spring rolls?|edamame|rangoon|ragoon|chips (&|and) (salsa|guac)|bruschetta|\bmeatballs?\b|potstickers?|\bgyoza\b|calamari/],
  ["sandwich", /sandw[a-z]{1,2}ch|\bblt\b|\bclub\b|panini|\btorta\b|\bhoagie|\bsubs?\b|\bsliders?\b|banh mi|\bmelt\b|grilled cheese|\breuben\b|\bpo' ?boy\b/],
  ["burger", /burger/],
  ["burrito", /burrito|crunch ?wrap|\bwrap\b/],
  ["taco", /\btacos?\b|al pastor|adobada|birria|pollo asado|carne asada|carnitas/],
  ["salad", /\bsalad\b|\bcaesar\b|cesare|^(?!.*chicken).*caprese|\bcobb\b|little gem|\bwedge\b/],
  ["pasta", /spaghetti|rigatoni|lasagn|penne|fettuccine|linguine|bucatini|gnocchi|ravioli|carbonara|bolognese|\bpasta\b|mac (and|&|n) cheese|alla vodka|tagliatelle|pappardelle|orecchiette|tortellini|cacio e pepe/],
  ["noodles", /pad see ew|pad thai|lo mein|chow mein|jjajang|udon|\bsoba\b|ramen|drunken noodles|\bnoodles?\b/],
  ["soup", /\bpho\b|phở|\bsoup\b|wonton|broth|chowder|bisque/],
  ["sushi", /sushi|nigiri|sashimi|maki|omakase|(?<!cinnamon |egg |spring )\brolls?\b(?!s)|hand roll/],
  ["wings", /\bwings?\b/],
  ["breakfast", /french toast|pancake|waffle|omelet|omelette|benedict|scramble|\bhash\b|breakfast|huevos|chilaquiles/],
  ["bowl", /\bbowl\b/],
  ["steak", /\bsteak\b|\bfilet\b|ribeye|sirloin|tri[- ]tip|new york strip|\bny strip\b/],
  ["chicken", /chicken|\bpollo\b/],
  ["bbq", /\bbbq\b|\bribs?\b|brisket|pulled pork/],
  ["bagel", /\bbagels?\b/],
  ["pastry", /croissant|muffin|scone|danish|cinnamon roll|pastry|donut|doughnut|bear claw/],
  ["dessert", /cookie|brownie|\bcake\b|cheesecake|tiramisu|churro|\bflan\b|pudding|\bmochi\b|\bpie\b/],
  ["seafood", /shrimp|\bfish\b|salmon|\btuna\b|\bahi\b|\bcrab\b|lobster|oyster|scallop|mahi|ceviche|camaron|halibut|\bcod\b/],
  ["fries", /\bfries\b|frites|tater tots?/],
  ["side", /focaccia|foccacia|garlic bread|texas toast|\bcornbread\b|coleslaw/],
];

/** Cuisine-led fallbacks, tried only when the dish name alone said nothing. */
const CUISINE_FALLBACKS: ReadonlyArray<readonly [RegExp, string, RegExp]> = [
  [/^mexican$/, "taco", /asada|carnitas|pastor|\bpollo\b|\bcarne\b|adobada|\bbaja\b/],
  [/^pizza$/, "pizza", /\bpie\b|supreme|pepperoni|veggie|build your own|margherita|\bbbq\b/],
];

const SANDWICH_CUISINE = /^(sandwiches|sandwich|deli)$/;

/**
 * The category a new plate most likely belongs to, from its dish name (and
 * the restaurant's cuisine as a tiebreak), or null when nothing clearly
 * matches - null is fine, search falls back to words.
 */
export function guessPlateCategory(
  dishName: string | null | undefined,
  restaurantCuisine?: string | null,
): string | null {
  const name = (dishName ?? "").toLowerCase().trim();
  if (!name) return null;
  const cuisine = (restaurantCuisine ?? "").toLowerCase().trim();
  let found: string | null = null;
  for (const [category, re] of CATEGORY_RULES) {
    if (re.test(name)) {
      found = category;
      break;
    }
  }
  if (!found) {
    for (const [cuisineRe, category, nameRe] of CUISINE_FALLBACKS) {
      if (cuisineRe.test(cuisine) && nameRe.test(name)) return category;
    }
    return null;
  }
  // A pizza place's own pies and flavors stay pizza.
  if (/^pizza$/.test(cuisine) && (found === "bbq" || (found === "dessert" && /\bpie\b/.test(name)))) return "pizza";
  // A bare "bowl" is the house dish of the place it is on.
  if (found === "bowl" && /^vietnamese$/.test(cuisine)) return "soup";
  if (found === "bowl" && /^hawaiian$/.test(cuisine)) return "poke";
  // A plain protein on a sandwich shop's menu is a sandwich.
  if (SANDWICH_CUISINE.test(cuisine) && ["steak", "chicken", "seafood", "bbq"].includes(found)) {
    return "sandwich";
  }
  return found;
}
