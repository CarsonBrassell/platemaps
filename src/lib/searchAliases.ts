import { LABEL_QUERIES, type PlateLabels } from "@/lib/plateLabels";

/**
 * Forgiving-match vocabulary for feed search — pure, no database. Turns the
 * words of a query into "terms" that both the SQL candidate match
 * (`searchFeedPosts`) and the TS scorer (`feedSearchRank`) read, so the two
 * agree on what a word can match:
 *
 * - exact:    the word itself (quality 1.0), or the whole phrase for a food
 *             phrase like "fried chicken"
 * - aliases:  San Diego neighborhood nicknames -> the neighborhood strings
 *             stored on `restaurants.neighborhood` (quality 1.0)
 * - stems:    the singular / plural form of the word (quality 0.9)
 * - synonyms: FOOD_SYNONYMS — other words for the same food, matched
 *             everywhere the word is, plus cuisine-only words (quality 0.9)
 * - fuzzy:    the word, matched by trigram similarity on short fields (0.6)
 *
 * Long free text (captions, comments) matches whole words only; the short
 * fields (dish and restaurant names, cuisine, neighborhood, author) match
 * substrings. A synonym starting with "=" is a whole word even in the short
 * fields ("=sub" must not hit "Subway Sublime").
 */

/** Match quality per kind of hit; a word's score is tier weight x quality. */
export const MATCH_QUALITY = { exact: 1, alias: 1, stem: 0.9, synonym: 0.9, fuzzy: 0.6 } as const;

/**
 * Floor for a fuzzy hit: pg_trgm `strict_word_similarity` (whole-word extents,
 * so "view" no longer reaches "Vietnamese") in SQL, `strictWordSimilarity` in
 * TS. 0.44 catches a one-letter slip in a 5+ letter word (chiken, buritto,
 * cesar, mexcan, bugers, piza, sandwhich) without joining different real words.
 */
export const FUZZY_MIN_SIMILARITY = 0.44;

/** Words shorter than this are never stemmed or fuzzy-matched ("pho" must not hit "photo"). */
export const MIN_FORGIVING_LENGTH = 4;

/**
 * Nickname (lowercase, words joined by one space) -> real neighborhoods, as
 * stored (checked against SELECT DISTINCT neighborhood FROM restaurants).
 * Multi-word keys are matched as a phrase before single words.
 */
export const NEIGHBORHOOD_ALIASES: Readonly<Record<string, readonly string[]>> = {
  pb: ["Pacific Beach"],
  ob: ["Ocean Beach"],
  mb: ["Mission Beach"],
  utc: ["UTC", "University City"],
  "university city": ["University City", "UTC"],
  gaslamp: ["Gaslamp"],
  "gas lamp": ["Gaslamp"],
  "gaslamp quarter": ["Gaslamp"],
  hillcrest: ["Hillcrest"],
  lj: ["La Jolla"],
  "la jolla": ["La Jolla"],
  convoy: ["Kearny Mesa"],
  "convoy street": ["Kearny Mesa"],
  "kearny mesa": ["Kearny Mesa"],
  downtown: ["Gaslamp", "East Village", "Cortez Hill", "Little Italy", "Marina"],
  "east village": ["East Village"],
  "north park": ["North Park"],
  "south park": ["South Park"],
  "little italy": ["Little Italy"],
  "del mar": ["Del Mar"],
  "normal heights": ["Normal Heights"],
  "barrio logan": ["Barrio Logan"],
  "point loma": ["Point Loma"],
  "pacific beach": ["Pacific Beach"],
  "ocean beach": ["Ocean Beach"],
  "mission beach": ["Mission Beach"],
  "chula vista": ["Chula Vista"],
  "old town": ["Old Town"],
  "liberty station": ["Liberty Station"],
  "university heights": ["University Heights"],
  "mission valley": ["Mission Valley"],
  "city heights": ["City Heights"],
  "golden hill": ["Golden Hill"],
  "mission hills": ["Mission Hills"],
  "bankers hill": ["Bankers Hill"],
  "mira mesa": ["Mira Mesa"],
  "la mesa": ["La Mesa"],
  "solana beach": ["Solana Beach"],
  "carmel valley": ["Carmel Valley"],
  "rancho bernardo": ["Rancho Bernardo"],
  "imperial beach": ["Imperial Beach"],
  "san ysidro": ["San Ysidro"],
  "national city": ["National City"],
  "el cajon": ["El Cajon"],
  "sorrento valley": ["Sorrento Valley"],
  "scripps ranch": ["Scripps Ranch"],
  "serra mesa": ["Serra Mesa"],
  "linda vista": ["Linda Vista"],
  "bay park": ["Bay Park"],
  "oak park": ["Oak Park"],
  "lemon grove": ["Lemon Grove"],
  "spring valley": ["Spring Valley"],
  "san marcos": ["San Marcos"],
  "college area": ["College Area"],
  sdsu: ["College Area"],
  encinitas: ["Encinitas", "Cardiff"],
  carlsbad: ["Carlsbad"],
  coronado: ["Coronado"],
  oceanside: ["Oceanside", "South Oceanside"],
  escondido: ["Escondido"],
};

/** What a food word or phrase also matches. */
export type FoodSynonym = {
  /** Other words / phrases for it; matched in every field the typed word is. */
  any: readonly string[];
  /** Cuisine words; matched only against the cuisine fields. */
  cuisine: readonly string[];
};

const food = (any: readonly string[], cuisine: readonly string[] = []): FoodSynonym => ({
  any,
  cuisine,
});

const CHICKEN = food(["chicken tenders", "=tender", "=tenders", "chicken strips", "chicken fingers"], ["chicken"]);
const WINGS = food(["wing", "wings", "buffalo wings"], ["chicken"]);
const SUBS = food(["=sub", "=subs", "hoagie", "hoagies", "grinder", "sandwich"], ["sandwiches", "sandwich", "deli"]);
const SANDWICH = food(
  ["=sub", "=subs", "hoagie", "panini", "torta", "banh mi", "=blt", "club sandwich", "grilled cheese", "=melt"],
  ["sandwiches", "sandwich", "deli"],
);
/* A drink is the thing ordered, not the kind of place: no cuisine labels here,
   or every plate served at a bar comes back for "drinks". */
const COCKTAIL = food(
  ["cocktail", "margarita", "martini", "old fashioned", "spritz", "mojito", "mai tai"],
  [],
);
const DRINK = food(
  [...COCKTAIL.any, "cocktail", "latte", "matcha", "mocha", "coffee", "espresso", "cappuccino", "cold brew", "americano", "chai", "=tea", "boba", "smoothie", "juice", "lemonade", "horchata", "agua fresca", "=beer", "=wine", "sangria", "mimosa", "=soda", "milkshake", "=shake"],
  [],
);
const BRUNCH = food(
  ["brunch", "breakfast", "pancake", "waffle", "omelette", "omelet", "benedict", "french toast", "chilaquiles"],
  ["brunch", "breakfast"],
);
const BURGER = food(["cheeseburger", "smash", "smashburger", "slider"], ["burger"]);
const PIZZA = food(["slice", "=pie", "margherita", "pepperoni", "pizzeria"], ["pizza"]);
const DESSERT = food(
  ["=cake", "cookie", "brownie", "gelato", "tiramisu", "churro", "cheesecake", "pastry", "pudding"],
  ["dessert", "bakery"],
);
const NOODLES = food(
  ["=noodle", "=noodles", "ramen", "=pho", "phở", "udon", "soba", "lo mein", "chow mein", "pad thai"],
  ["noodle", "ramen"],
);
const TACO = food(["taco", "al pastor", "carne asada", "carnitas", "birria"], ["taco", "taqueria"]);
const BURRITO = food(["burrito"], ["burrito", "taqueria"]);
const VEGAN = food(["plant-based", "plant based", "veggie"], ["vegan", "vegetarian"]);
const BBQ = food(["bbq", "barbecue", "brisket", "=ribs", "pulled pork", "smokehouse"], ["bbq", "barbecue"]);
const SEAFOOD = food(["fish", "shrimp", "lobster", "crab", "oyster", "poke", "ceviche"], ["seafood", "fish", "poke"]);
const DELI = food(["sandwich", "pastrami", "=sub", "=subs"], ["deli", "sandwiches"]);
const FRIED_CHICKEN = food(
  ["wing", "wings", "hot chicken", "=tenders", "=tender", "karaage", "crispy chicken", "chicken sandwich"],
  ["chicken"],
);

/**
 * Food word or phrase (lowercase, 1-3 words) -> what else it should find.
 * Matched like NEIGHBORHOOD_ALIASES: a phrase before its single words, and a
 * neighborhood phrase wins a tie. The typed phrase stays an exact match, and
 * the words of a phrase are NOT required separately ("fried chicken" does not
 * need "fried" on its own). Keep the lists tight: every entry is a word that
 * should make a post a good answer to the typed one, nothing broader.
 */
export const FOOD_SYNONYMS: Readonly<Record<string, FoodSynonym>> = {
  "fried chicken": FRIED_CHICKEN,
  wings: WINGS,
  wing: WINGS,
  tenders: CHICKEN,
  tender: CHICKEN,
  "hot chicken": food(["nashville", "spicy chicken"], ["chicken"]),
  sub: SUBS,
  subs: SUBS,
  hoagie: SUBS,
  hoagies: SUBS,
  sandwich: SANDWICH,
  sandwiches: SANDWICH,
  deli: DELI,
  delis: DELI,
  pasta: food(
    ["spaghetti", "penne", "rigatoni", "fettuccine", "linguine", "lasagna", "ravioli", "gnocchi", "carbonara", "bolognese", "mac and cheese"],
    ["italian"],
  ),
  noodles: NOODLES,
  noodle: NOODLES,
  cocktails: COCKTAIL,
  cocktail: COCKTAIL,
  drinks: DRINK,
  drink: DRINK,
  brunch: BRUNCH,
  breakfast: BRUNCH,
  burger: BURGER,
  burgers: BURGER,
  pizza: PIZZA,
  pizzas: PIZZA,
  "ice cream": food(["gelato", "soft serve", "sundae", "froyo"], ["ice cream", "dessert"]),
  dessert: DESSERT,
  desserts: DESSERT,
  boba: food(["bubble tea", "milk tea"], ["boba", "bubble tea"]),
  coffee: food(["latte", "espresso", "cappuccino", "cold brew", "americano", "mocha"], ["coffee"]),
  bbq: BBQ,
  barbecue: BBQ,
  sushi: food(["nigiri", "sashimi", "omakase", "maki", "sushi roll", "hand roll"], ["sushi"]),
  ramen: food(["tonkotsu", "shoyu", "tantanmen"], ["ramen"]),
  tacos: TACO,
  taco: TACO,
  burrito: BURRITO,
  burritos: BURRITO,
  salad: food(["caesar", "cesare", "cesar", "caprese", "cobb", "=wedge", "chopped", "arugula", "kale", "burrata", "greens", "insalata", "ensalada"], ["salad", "salads"]),
  salads: food(["caesar", "cesare", "cesar", "caprese", "cobb", "=wedge", "chopped", "arugula", "kale", "burrata", "greens", "insalata", "ensalada"], ["salad", "salads"]),
  seafood: SEAFOOD,
  steak: food(["ribeye", "filet", "sirloin", "tri tip", "porterhouse"], ["steakhouse", "steak"]),
  vegan: VEGAN,
  vegetarian: VEGAN,
  mexican: food(["taco", "burrito", "quesadilla", "enchilada", "tamale", "birria"], ["taqueria", "taco"]),
  italian: food(["pasta", "pizza", "lasagna", "risotto", "gnocchi", "tiramisu"], ["pizza"]),
  chinese: food(["dim sum", "dumpling", "chow mein", "kung pao", "fried rice", "lo mein", "wonton", "=bao"], ["dim sum", "szechuan", "sichuan", "cantonese"]),
  indian: food(["curry", "tikka", "masala", "naan", "biryani", "samosa", "tandoori", "paneer", "dosa"], []),
  thai: food(["pad thai", "tom yum", "green curry", "red curry", "pad see ew", "papaya salad", "drunken noodles"], []),
  japanese: food(["sushi", "ramen", "udon", "tempura", "teriyaki", "katsu", "yakitori", "sashimi", "izakaya", "gyoza"], ["sushi", "ramen"]),
  korean: food(["bibimbap", "bulgogi", "kimchi", "galbi", "japchae", "tteokbokki", "jjigae", "korean fried chicken"], []),
  vietnamese: food(["=pho", "phở", "banh mi", "bánh mì", "vermicelli"], ["pho"]),
};

/** Longest key in NEIGHBORHOOD_ALIASES / FOOD_SYNONYMS, in words. */
const MAX_PHRASE_WORDS = 3;

export type SearchTerm = {
  /** Substrings that count as an exact hit (the word, or the phrase). */
  exact: string[];
  /** Neighborhood targets (lowercase) when the word or phrase is a nickname. */
  aliases: string[];
  /** Singular / plural spellings of the word, other than itself. */
  stems: string[];
  /** FOOD_SYNONYMS `any`: other words for it (substring in short fields, whole word in long text). */
  synonyms: string[];
  /** FOOD_SYNONYMS `any` entries marked "=": whole words in every field. */
  wholeSynonyms: string[];
  /** FOOD_SYNONYMS `cuisine`: matched against the cuisine fields only. */
  cuisineSynonyms: string[];
  /** The word to fuzzy-match, or null when it is too short, a phrase, a nickname or not plain letters. */
  fuzzy: string | null;
  /**
   * Set when the phrase is a LABEL_QUERIES key ("drinks", "healthy", "date
   * night"): a post that carries one of these labels matches outright, and one
   * labeled for that kind without a hit does not match on words at all.
   */
  labels?: { categories: string[]; traits: string[]; occasions: string[] };
};

/** Singular form of a plural word, or null when it does not look plural. */
export function singularOf(word: string): string | null {
  if (word.length < MIN_FORGIVING_LENGTH) return null;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(?:ss|us|is)$/.test(word)) return null;
  if (/(?:sses|xes|ches|shes|zes|oes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return null;
}

/** Plural of a singular word ending in a consonant + y ("berry" -> "berries"), else null. */
function pluralOfY(word: string): string | null {
  return word.length >= MIN_FORGIVING_LENGTH && /[^aeiou]y$/.test(word)
    ? `${word.slice(0, -1)}ies`
    : null;
}

const uniq = (list: readonly string[]) => [...new Set(list)];

/**
 * The terms of a query. `words` are already lowercased and split on
 * whitespace. A run of words that is a known nickname ("north park") or food
 * phrase ("fried chicken") becomes one term; any other word is its own term.
 */
export function buildSearchTerms(words: readonly string[]): SearchTerm[] {
  const terms: SearchTerm[] = [];
  let i = 0;
  while (i < words.length) {
    let took = 0;
    for (let n = Math.min(MAX_PHRASE_WORDS, words.length - i); n >= 1; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      const targets = Object.hasOwn(NEIGHBORHOOD_ALIASES, phrase) ? NEIGHBORHOOD_ALIASES[phrase] : undefined;
      if (targets) {
        terms.push({
          // A 2-3 letter nickname ("ob") is noise as a substring ("lobster").
          exact: phrase.length >= MIN_FORGIVING_LENGTH ? [phrase] : [],
          aliases: targets.map((t) => t.toLowerCase()),
          stems: [],
          synonyms: [],
          wholeSynonyms: [],
          cuisineSynonyms: [],
          fuzzy: null,
        });
        took = n;
        break;
      }
      const foodSyn = Object.hasOwn(FOOD_SYNONYMS, phrase) ? FOOD_SYNONYMS[phrase] : undefined;
      const labelDef: PlateLabels | undefined = Object.hasOwn(LABEL_QUERIES, phrase)
        ? LABEL_QUERIES[phrase]
        : undefined;
      if (foodSyn || labelDef) {
        const single = n === 1;
        const stems = single
          ? [singularOf(phrase), pluralOfY(phrase)].filter((s): s is string => !!s)
          : [];
        const known = new Set([phrase, ...stems]);
        const any = uniq(foodSyn?.any ?? []).filter((s) => !known.has(s.replace(/^=/, "")));
        terms.push({
          exact: [phrase],
          aliases: [],
          stems,
          synonyms: any.filter((s) => !s.startsWith("=")),
          wholeSynonyms: any.filter((s) => s.startsWith("=")).map((s) => s.slice(1)),
          cuisineSynonyms: uniq(foodSyn?.cuisine ?? []),
          fuzzy: single && phrase.length >= MIN_FORGIVING_LENGTH && /^[\p{L}]+$/u.test(phrase) ? phrase : null,
          ...(labelDef
            ? {
                labels: {
                  categories: [...(labelDef.categories ?? [])],
                  traits: [...(labelDef.traits ?? [])],
                  occasions: [...(labelDef.occasions ?? [])],
                },
              }
            : {}),
        });
        took = n;
        break;
      }
    }
    if (took) {
      i += took;
      continue;
    }
    const word = words[i];
    const stems = [singularOf(word), pluralOfY(word)].filter((s): s is string => !!s);
    terms.push({
      exact: [word],
      aliases: [],
      stems,
      synonyms: [],
      wholeSynonyms: [],
      cuisineSynonyms: [],
      fuzzy:
        word.length >= MIN_FORGIVING_LENGTH && /^[\p{L}]+$/u.test(word) ? word : null,
    });
    i++;
  }
  return terms;
}

/** `s` as a Postgres ARE / JS-regex-safe literal (escapes every metacharacter). */
function escapeRegex(s: string): string {
  return s.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&");
}

/**
 * Postgres regex (use with `~*`) that finds `phrase` as whole word(s): no
 * letter or digit directly before or after, and any run of whitespace between
 * its words. The SQL twin of `wholeWordRegex`.
 */
export function wholeWordSqlPattern(phrase: string): string {
  const body = phrase.split(/\s+/).filter(Boolean).map(escapeRegex).join("[[:space:]]+");
  return `(^|[^[:alnum:]])${body}($|[^[:alnum:]])`;
}

/** JS twin of `wholeWordSqlPattern`, for already-lowercased text; null for an empty list. */
export function wholeWordRegex(phrases: readonly string[]): RegExp | null {
  if (phrases.length === 0) return null;
  const alt = phrases
    .map((p) => p.split(/\s+/).filter(Boolean).map(escapeRegex).join("\\s+"))
    .join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}\\p{N}])`, "u");
}
