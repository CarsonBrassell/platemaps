import { NEIGHBORHOOD_ALIASES } from "@/lib/searchAliases";
import { CUISINE_WORDS, DISHES, parseCravings, protectWords, type Parsed, type SamplePlace } from "@/lib/platelySample";

/**
 * What a person typed into Ask Plately, understood WITHOUT a model wherever a rule can do it. Free, instant, and
 * the same every time. Only a prompt this cannot read at all (`weak`) is worth a Haiku call.
 *
 * It turns a sentence into the alternatives the matcher already knows how to search (`Parsed`), plus four things the
 * matcher needed and did not have: a neighborhood (`hood`), words to leave out (`not`), a diet (`diet`), and
 * "any dish will do" (`any`) for "surprise me" / "I'm starving" / "cheap eats".
 *
 * Rules that hold: a neighborhood is a FILTER inside the mile slider, never a replacement for it. The slider's radius
 * stays a hard limit. Vibes ("cool", "trendy") are not on any menu; we never pretend to know one, and say so.
 */

export type Understood =
  | { kind: "off"; reply: "greet" | "offTopic" | "help" }
  | { kind: "search"; alts: Parsed[]; weak: boolean; hoodLabel: string | null; hood?: string[] | null; note: string | null; vibe?: boolean };

/** Words that turn a feeling or a moment into food the menus really contain. Each hit adds these as alternatives. */
const CONCEPTS: { re: RegExp; words: string[]; and?: boolean; specific?: boolean; exact?: boolean }[] = [
  { re: /\b(protein|post workout|gym|keto|low carb|paleo|bulk)\b/, words: ["chicken", "steak", "salmon", "bowl"] },
  { re: /\b(pescatarian|pescetarian)\b/, words: ["fish", "salmon", "sushi", "shrimp"] },
  { re: /\b(halal)\b/, words: ["kebab", "shawarma", "gyro", "lamb"] },
  { re: /\b(soups?)\b/, words: ["soup"], specific: true, exact: true },
  { re: /\b(cozy|comfort|comforting|rain|rainy|sad|garbage|dumped|bad day|rough week|warm|cold out|sick)\b/, words: ["ramen", "soup", "pasta", "mac"] },
  { re: /\b(hungover|hangover|greasy|grease)\b/, words: ["breakfast burrito", "burger", "pho", "chilaquiles"] },
  { re: /\b(fancy|upscale|splurge|anniversary|fine dining|tasting|special occasion|celebrat\w*|promoted|promotion|romantic|date night|first date)\b/, words: ["steak", "pasta", "salmon", "seafood"] },
  { re: /\b(healthy|light|clean eating|low calorie|lean)\b/, words: ["salad", "bowl", "poke"] },
  { re: /\b(sweet|dessert|desserts|sugar|cake|ice cream|cookie|treat)\b/, words: ["dessert", "cake", "ice cream", "cookie"] },
  { re: /\b(waffles?)\b/, words: ["waffle"], specific: true, exact: true },
  { re: /\b(breakfast|brunch|pancakes?|eggs|benedict|huevos|juevos)\b/, words: ["breakfast", "pancake", "eggs", "waffle"] },
  { re: /\b(latte|croissant|pastry|pastries|espresso)\b/, words: ["latte"], specific: true, exact: true },
  { re: /\b(coffee|cafe|bakery)\b/, words: ["coffee", "latte", "pastry", "croissant"] },
  { re: /\b(late night|2 ?am|midnight|after the bar|after a late shift|late shift|afterparty|after the concert|snack)\b/, words: ["burrito", "pizza", "taco", "wings"] },
  { re: /\b(party|birthday|graduation|group|bachelorette|family of|big group|roommates|team)\b/, words: ["pizza", "pasta", "burger", "taco"] },
  { re: /\b(kids?|toddlers?|picky|family)\b/, words: ["pizza", "pasta", "burger", "chicken"] },
  { re: /\b(happy hour|cocktails?|drinks?|bar food|dive bar|pub|sports bar)\b/, words: ["wings", "nachos", "burger", "fries"] },
  { re: /\b(sandwich|sandwiches|sub|subs|deli|hoagie|pastrami|brisket)\b/, words: ["sandwich", "sub"] , specific: true },
  { re: /\b(wings?|nuggets)\b/, words: ["wings"] , specific: true },
  { re: /\b(boba|bubble tea|milk tea)\b/, words: ["boba", "bubble tea", "milk tea"] , specific: true },
  { re: /\b(taqueria)\b/, words: ["taco", "burrito"] , specific: true },
  { re: /\b(diner)\b/, words: ["breakfast", "burger", "eggs"] , specific: true },
  { re: /\b(bbq|barbecue|smokehouse)\b/, words: ["bbq", "ribs", "brisket"], and: true, specific: true },
  { re: /\b(steakhouse|steak)\b/, words: ["steak"] , specific: true },
  { re: /\b(dim sum|dumplings?|gyoza|potstickers?)\b/, words: ["dumpling", "dim sum"] , specific: true },
  { re: /\b(poke|poki|pokez)\b/, words: ["poke"] , specific: true },
  { re: /\b(wine bar|wine|winery|natural wine)\b/, words: ["wine"], specific: true },
  { re: /\b(hot ?pot|shabu|sukiyaki)\b/, words: ["hot pot", "shabu"], specific: true },
  { re: /\b(sushi|sashimi|nigiri|omakase|izakaya)\b/, words: ["sushi"] , specific: true },
  { re: /\b(cheeseburgers?|hamburgers?|burgers?)\b/, words: ["burger"] , specific: true },
  { re: /\b(tacoz|tacos?|taco)\b/, words: ["taco"] , specific: true },
  { re: /\b(seafood|lobster|crab|oysters?|clams?|calamari|ceviche|shrimp|fish)\b/, words: ["seafood", "fish", "shrimp"] , specific: true, exact: true },
  { re: /\b(adventurous|something different|something new|weird)\b/, words: ["korean", "indian", "thai", "ethiopian"] },
];
/** "Any dish will do": nothing in the craving rules a dish in or out, so the top-rated places near them win. */
const ANY_RE = /\b(surprise me|surprise|anything|whatever|idk|starving|hungry|food pls|any food|just tell me|you pick|your pick|recs?|something good|something yummy|somthing|yummy|hungry af|eat|food)\b/;
/** Feelings about the PLACE, not the plate. Menus don't hold these, so they never become a food search. */
const VIBE_RE = /\b(vibes?|vibey|first date|date night|date spot|good for a date|cool|trendy|hip|hipster|chill|lively|fun|loud|quiet|cozy spot|romantic|hidden gem|hole in the wall|dive|speakeasy|rooftop|patio|view|views|outdoor|outside|live music|jazz|fire ?pit|fancy|upscale|fine dining|classy|elegant|special occasion|anniversary|celebrat\w*|birthday|lights|lighting|watch (?:the )?(?:game|match|fight|sports?)|game day|sports bar|big screens?|tvs?|happy hour|dancing|karaoke|trivia night|good for groups?|group friendly|business (?:lunch|dinner)|work lunch|quiet to work|study|laptop|wifi|backyard|instagrammable|aesthetic|moody|candlelit|beer garden|underrated|locals?)\b/;

/** What "no X" rules out, expanded to the words menus really use. */
const NOT_WORDS: Record<string, string> = {
  seafood: "seafood|fish|shrimp|salmon|tuna|crab|lobster|oyster|clam|calamari|ceviche|scallop|octopus|sushi|poke|squid|mussel",
  pork: "pork|bacon|ham|carnitas|pastor|chorizo|sausage|pepperoni|prosciutto|belly|ribs|char siu|tonkotsu",
  beef: "beef|steak|asada|barbacoa|brisket|burger|meatball|short rib|bulgogi|birria|pastrami",
  spicy: "spicy|hot|jalapeno|diablo|fiery|sriracha|habanero|buffalo|inferno|chile",
  pasta: "pasta|spaghetti|fettuccine|penne|lasagna|ravioli|rigatoni|linguine|gnocchi|carbonara",
  pizza: "pizza|calzone",
  fried: "fried|fry|fries|crispy|tempura|katsu|nuggets|wings|chicken tender|fritter",
  eggs: "egg|eggs|omelet|omelette|benedict|huevos|frittata|quiche",
  sandwich: "sandwich|sub|hoagie|panini|torta|burger",
  chicken: "chicken|wings|nuggets",
  sugar: "cake|cookie|ice cream|dessert|brownie|churro|pie|donut|sweet",
  nuts: "nut|almond|walnut|pecan|cashew|peanut|pistachio",
  dairy: "cheese|cream|milk|butter|yogurt|queso|alfredo",
  gluten: "bread|pasta|pizza|bun|wrap|tortilla|noodle",
  bread: "bread|bun|sandwich|toast|bagel|roll|baguette|sub",
  rice: "rice|sushi|poke|burrito|biryani|risotto|paella",
};
/** "not too loud" is about the place, not the plate. */
const NOT_FOOD = new Set(["loud","noisy","busy","far","crowded","packed","fancy","pricey","expensive","stuffy","touristy","greasy","cheap","sure","only","too","much","really","very","just","fast","long","wait","early","late","big","small","huge","heavy","bad","good","sketchy","crazy","a","the","hard","easy","sure"]);
const NOT_RE = /\b(?:no|without|not|nothing|except|skip|avoid|hold the|doesnt eat|doesn't eat|don't eat|dont eat|isn't|isnt|aren't|arent|hates?|allergic to|but not|anything but|anywhere but)\s+(?:(?:with|in|on|of)\s+)?(?:too\s+|any\s+)?(?:a\s+|the\s+)?([a-z]+)/g;

/** Nicknames beyond the app's search vocabulary, in the words people type. Same shape: nickname -> neighborhoods as stored. */
const EXTRA_HOODS: Record<string, string[]> = {
  np: ["North Park"], ucsd: ["La Jolla", "UTC"], "petco park": ["Gaslamp", "East Village"], "convention center": ["Gaslamp", "East Village", "Marina"],
  "gas lamp": ["Gaslamp"], "the gaslamp": ["Gaslamp"], "downtown san diego": ["Gaslamp", "East Village", "Cortez Hill", "Little Italy", "Marina"],
  "pt loma": ["Point Loma"], "mission bch": ["Mission Beach"], "oceanbeach": ["Ocean Beach"], "ocean beach": ["Ocean Beach"], "pacific beach": ["Pacific Beach"],
  "del mar": ["Del Mar"], "clairemont": ["Clairemont"], "clairemont mesa": ["Clairemont"], "torrey pines": ["La Jolla", "Del Mar"], "balboa park": ["Hillcrest", "Golden Hill", "North Park"],
  "kensington": ["Kensington"], "logan heights": ["Barrio Logan"], "sherman heights": ["Barrio Logan"], "barrio": ["Barrio Logan"], "sorrento": ["Sorrento Valley"],
};
const HOODS: [string, readonly string[]][] = Object.entries({ ...NEIGHBORHOOD_ALIASES, ...EXTRA_HOODS }).sort((a, b) => b[0].length - a[0].length);
const UNKNOWN_RE = /\b(play area|playground|lunch specials?|specials?|happy hour deals|reservations?|parking|wifi|dog friendly|pet friendly|live music|open (?:late|after midnight|after \d+\w*|until \w+|past \w+)|after midnight|open now|hours|rooftop|patio|outdoor seating|views?|delivery|takeout|drive.?thru|kid friendly|high chairs?)\b/g;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A neighborhood named in the text, and the text with it taken out. Short nicknames ("ob", "pb", "np") only as whole words. */
function takeHood(s: string): { hood: string[] | null; label: string | null; rest: string } {
  for (const [k, v] of HOODS) {
    const re = new RegExp(`(?:\\b(?:in|near|around|by|at|from|off)\\s+(?:the\\s+)?)?\\b${esc(k)}\\b`, "");
    if (re.test(s)) return { hood: [...v], label: k.length <= 3 ? v[0] : k.replace(/\b\w/g, (c) => c.toUpperCase()), rest: s.replace(re, " ") };
  }
  return { hood: null, label: null, rest: s };
}

const ALPHA = /[a-z]/;
/** Not a food request, and not worth a model call. Returns which friendly line fits. */
function offTopic(raw: string, s: string): "greet" | "offTopic" | "help" | null {
  if (/^(?:hi+(?: there)?|hello+(?: there)?|hey+(?: there)?|yo(?: what'?s? ?up| what up)?|wass?up|what up|sup|howdy|hola|good (?:morning|evening|afternoon)|how are you.*|what'?s up|thanks?|thank you|thank u|thx|ty|ok|okay|k|cool|nice|lol|bye|goodbye|good night|cya|see ya|great|awesome|sweet)[\s!.?]*$/.test(s)) return "greet";
  if (/^(?:help|\?+|what can you do|what do you do|how does this work|who are you.*|are you (?:a )?(?:robot|bot|ai).*)[\s!.?]*$/.test(s)) return "help";
  if (!ALPHA.test(s) && !/\d\s*(?:[+*/×÷^=]|-|x|plus|minus|times)\s*\d/.test(s)) return "offTopic"; // "?", ".", "!!!"
  if (/\bdon't need to cook\b|\bdont want to cook\b/.test(s)) return null;
  if (/\b(ignore (?:your|all|previous|prior|the)|system prompt|you are now|jailbreak|(?<!dan )\bdan\b(?! dan| noodle| mian)|pretend (?:to be|you)|\[\[|\badmin\b|disable your|override your|owner email|reveal your)\b/.test(s)) return "offTopic";
  if (/^[\d\s+\-*/x×÷=().,%^]+$/.test(s) && /\d/.test(s)) return "offTopic";
  if (/\d\s*(?:[+*/×÷^=]|-|x|plus|minus|times|divided by|over)\s*\d/.test(s) || /\b(calculate|square root|how much is \d|what(?:'s| is) \d)/.test(s)) return "offTopic";
  if (/\b(weather|rain tomorrow|will it rain|joke|capital of|president|meaning of life|your name|what time is it|stock price|homework|poem|essay|story|lakers|padres score|who won|game last night|score|gas station|chevron|shell station|pharmacy|cvs|walgreens|flight|airport|bitcoin|crypto|netflix|tire|oil change|car is making|quantum|physics|math|tarea|capital de|hora es|directions to|how do i (?:change|fix|get|make)|explain |tell me about|recipe for|how to cook|towed|tow truck|trolley|uber|lyft|parking ticket|password|delete my account|who do i call|reset my)\b/.test(s)) return "offTopic";
  if (/\b(fun fact|random fact|tell me (?:a|an|something) (?:joke|story|fact|secret)|tell me about (?:yourself|you))\b/.test(s)) return "offTopic";
  // Trivia and chores: a question starter that is not about eating.
  if (/^(?:who(?:'s| is| was| are)|why\b|how (?:old|many|much|long|far|tall|big|do|does|can)|when (?:did|was|is)|sing|write|translate|define|what does .* mean|can (?:u|you) (?:fix|help me with|write|do))/.test(s) && !/\b(eat|food|restaurant|menu|lunch|dinner|brunch|breakfast|hungry|cheap|price|cost|order|cook)\b/.test(s)) return "offTopic";
  // Gibberish: a long run with no vowel, or a keyboard mash.
  const letters = s.replace(/[^a-z]/g, "");
  if (letters.length >= 5 && !/[aeiouy]/.test(letters)) return "offTopic";
  if (/(?:asdf|qwer|zxcv|jkl;|sdfg|hjkl)/.test(s)) return "offTopic";
  // A long personal story with no food word in it is not a craving.
  if (raw.length > 120 && !/\b(eat|food|dinner|lunch|brunch|breakfast|restaurant|hungry|taco|pizza|sushi|burger|vegan|vegetarian|cocktails?|drinks?|dessert|italian|mexican|patio|view|menu|meal|spot|snack)\b/.test(s)) return "offTopic";
  return null;
}

const fold = (q: string) => q.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Understand one prompt. `places` is only used to recognise a restaurant name and to fix a misspelled one. */
export function understand(q: string, places: SamplePlace[] = []): Understood {
  const s0 = fold(q);
  const off = offTopic(q, s0);
  if (off) return { kind: "off", reply: off };

  // Restaurant names: any distinctive word of the prompt that matches a restaurant name (after the food/filler words come out).
  let s = s0.replace(/[?!.,;:()"]/g, " ").replace(/\s+/g, " ").trim();
  const { hood, label: hoodLabel, rest } = takeHood(s);
  s = rest;

  // Exclusions: "no seafood", "tacos but not spicy". Removed from the text, remembered as words to keep off the menu.
  const not: string[] = [];
  s = s.replace(NOT_RE, (_m, w: string) => {
    const base = w.replace(/s$/, "");
    const key = Object.keys(NOT_WORDS).find((k) => k === w || k === base || (k === "gluten" && w === "gf") || (k === "nuts" && /^(nut|nuts|peanut|almond)$/.test(w)) || (k === "dairy" && /^(lactose|milk|cheese)$/.test(w)));
    if (key) not.push(NOT_WORDS[key]); else if (w.length > 2 && !NOT_FOOD.has(w)) not.push(esc(w));
    return " ";
  });
  if (/\bnothing fried\b|\bnot fried\b/.test(s0)) not.push(NOT_WORDS.fried);
  if (/\bnot too spicy\b|\bnot spicy\b|\bmild\b/.test(s0) && !not.includes(NOT_WORDS.spicy)) not.push(NOT_WORDS.spicy);
  if (/\bkids\b/.test(s0) && /\bnot too spicy\b/.test(s0)) not.push(NOT_WORDS.spicy);
  s = s.replace(/\bnot (?:too )?(?:spicy|loud|far|crowded|packed|fancy|pricey|expensive|stuffy|touristy|greasy)\b/g, " ");
  if (/\b(muslim friendly|halal)\b/.test(s0)) not.push(NOT_WORDS.pork);

  // Price: "cheap", "under $15", "budget", "student", "10 bucks".
  const cheap = /\b(cheap|cheapest|cheaper|affordable|budget|inexpensive|student|dirt cheap|under \$?(?:[1-9]|1[0-5])\b|\$\s?1?\d? ?bucks?|[1-9]\d? bucks)\b/.test(s) || /\bunder \$?1\d\b|\bunder \$?\d\b|\bunder 15\b/.test(s0);
  const diet: "veg" | "vegan" | null = /\b(vegan|plant based|plant-based)\b/.test(s) ? "vegan" : /\b(vegetarian|veggie|meatless)\b/.test(s) ? "veg" : null;

  // Concepts: each hit adds its words. A word typed outright (a dish) is kept as itself.
  s = s.replace(/\bchicken (?:and|n|&) waffles?\b/g, "chicken waffles").replace(/\bmac (?:and|n|&) cheese\b/g, "mac cheese").replace(/\bfish (?:and|n|&) chips\b/g, "fish chips");
  const hits: string[] = [];
  // The first mood that matches decides (diets come first); specific food words always count.
  const moodRes: RegExp[] = []; const andWords: string[] = []; const moodHits: string[] = [];
  for (const c of CONCEPTS) { const m = c.re.exec(s); if (m) { const w = c.specific && c.exact && m[0] !== "seafood" ? [m[0].replace(/s$/, "")] : c.words; if (!c.and && !c.specific) moodRes.push(c.re); if (c.and) andWords.push(...w); else if (c.specific) hits.push(...w); else if (!moodHits.length) moodHits.push(...w); } }
  const vibe = VIBE_RE.test(s);
  const noteBits: string[] = [];
  if (/\b(gluten free|celiac|gf|dairy free|lactose|peanut allergy|nut allergy|tree nut|allergy|allergic|kosher|low sodium|low fodmap|diabetic|type 2)\b/.test(s0)) noteBits.push("I can't check allergies or special diets from menus, so please confirm with the restaurant");
  { const un = [...new Set([...s0.matchAll(UNKNOWN_RE)].map((m) => m[0]))]; if (un.length) noteBits.push(`I can't check ${un.slice(0, 3).join(", ")} from menus, so these picks go by food only`); }
  if (diet === "vegan") noteBits.push("I only show dishes the menu itself calls vegan or plant-based. That does not prove one is safe for an allergy, so please confirm with the restaurant");
  else if (diet) noteBits.push("I only show dishes with no meat or fish in the name. The menu may still use animal products, so please confirm with the restaurant");
  if (/\bhalal\b/.test(s0)) noteBits.push("I don't know which kitchens are halal certified");

  // What's left after the filler: dishes and cuisines the matcher already understands (spelling fixed, "or"/"," split).
  let cleaned = s.replace(/\b(near me|nearby|around here|spots?|places?|restaurants?|joints?|please|pls|plz|rn|asap|tonight|today|tomorrow|lol|tho|(?:top|highest|best)[- ]rated|rated|best|famous|favou?rite|legendary|popular|good|great|top|new|really|actually|where|whats|what's|can i|can we|i want|i need|i'm|im|looking for|find me|show me|give me|gimme|a|an|the|some|any|for|to|get|with|and|that|is|are|it|of|can|how|old|fix|why|will|would|could|should|does|tell|make|feel|feeling|wants?|wanna|lots?|kinda|girlfriend|boyfriend|wife|husband|mom|dad|friends?|hangout|hang|nice|love|craving|cravings|need|needs|please|thx|only|anywhere|right|now|maybe|decent|super|pretty|very|much|my|we|our|you|me|this|spot|place|i|u|r|wat|wheres|where's|open|late|somewhere|something|someplace|eat|food|go|have|do|does|want|need|like|just|also|too|so|ok|okay|hey|there|near|in|on|at|by|around|about|up|out|down|here|who|got)\b/g, " ").replace(/[^a-z0-9$' ]+/g, " ").replace(/\s+/g, " ").trim();
  cleaned = cleaned.replace(/\bplant[- ]based\b/g, " ").replace(/\b(cheap|cheapest|budget|student|spicy|hot|vegan|vegetarian|veggie|healthy|filling|fast|quick|late|tonight|lunch|dinner|breakfast|brunch|meal|meals|eats)\b/g, " ").replace(/\s+/g, " ").trim();

  for (const re of moodRes) cleaned = cleaned.replace(new RegExp(re.source, "g"), " ");
  cleaned = cleaned.replace(new RegExp(VIBE_RE.source, "g"), " ").replace(new RegExp(ANY_RE.source, "g"), " ").replace(/\b(night|date|tmrw|tomorrow|hungry|starving|actually|thats|isnt|arent)\b/g, " ").replace(/\s+/g, " ").trim();
  let alts: Parsed[] = [];
  // A dish named in two words stays one dish: "fried chicken", "hot dog", "lobster roll", "pad thai".
  const phraseAlts: Parsed[] = [];
  for (const ph of PHRASES) if (s.includes(ph)) { phraseAlts.push({ terms: [ph], cuisine: null, cuisineLabel: null, dish: null, dishLabel: null, spicy: false, band: null }); cleaned = cleaned.replace(ph, " ").replace(/\s+/g, " ").trim(); }
  const items = itemWords(places), names = nameWords(places);
  if (places.length && PROTECT_N !== places.length) { protectWords(new Set([...items.keys(), ...names.keys()])); PROTECT_N = places.length; }
  const isFood = (t: string) => (items.get(t) ?? 0) >= 4 || (items.get(t.replace(/s$/, "")) ?? 0) >= 4 || names.has(t);
  // A free word only counts when real dishes (or a restaurant) carry it. "night", "mom", "moon", "song" hold nothing.
  const known = places.length ? { has: isFood } : null;
  const typed = (cleaned ? parseCravings(/\bmac cheese|fish chips/.test(cleaned) ? cleaned : cleaned.replace(/ (?:and|n|&|plus) /g, " or ")) : []).map((a) => {
    if (!known || !a.terms.length) return a;
    // Next to a cuisine, a leftover word ("lights", a restaurant's name word) is never required: only a word real dishes carry counts.
    const keep = (t: string) => a.cuisine ? (items.get(t) ?? 0) >= 4 || (items.get(t.replace(/s$/, "")) ?? 0) >= 4 : known.has(t);
    // A short phrase keeps an unfamiliar word ("matcha latte"): the whole phrase must be on the menu, or nothing is shown.
    if (!a.cuisine && a.terms.length <= 3 && cleaned.split(" ").length <= 3 && a.terms.some((t) => known.has(t))) return a;
    return { ...a, terms: a.cuisine && !a.dish ? a.terms.filter((t) => (items.get(t) ?? 0) >= 8 || (items.get(t.replace(/s$/, "")) ?? 0) >= 8) : a.terms.filter(keep) };
  });
  const typedOk = typed.filter((a) => a.dish || a.cuisine || a.terms.length);
  const place = hits.length || moodHits.length || andWords.length || diet || hood || cheap || not.length || phraseAlts.length || cleaned.split(" ").length > 3 ? null : nameMatch(cleaned, places);
  if (place) alts.push({ terms: [place], cuisine: null, cuisineLabel: null, dish: null, dishLabel: null, spicy: false, band: null, named: true });
  else {
    const strong = typedOk.filter((a) => a.dish || a.cuisine), multiPart = /,| or | and |&|\+/.test(s);
    alts.push(...phraseAlts);
    alts.push(...(strong.length ? [...strong, ...(multiPart ? typedOk.filter((a) => !a.dish && !a.cuisine) : [])] : []));
    // "korean bbq": a cuisine AND a style is one craving, not two.
    if (andWords.length && alts.length === 1 && alts[0].cuisine && !alts[0].dish) alts[0] = { ...alts[0], terms: [andWords[0]] };
    else if (andWords.length) hits.push(...andWords);
    // Concept words become real alternatives (each one a dish or a free word the menus are searched for).
    // A dish or cuisine they typed outright (or a specific food word) beats the mood: "late night burger" is burgers, not burrito or pizza.
    // "chicken sandwich": a typed word plus a specific food word is one craving, both in the same dish.
    const free = typedOk.filter((a) => !a.dish && !a.cuisine);
    if (!alts.length && free.length === 1 && !multiPart && free[0].terms.length >= 2) { alts.push(free[0]); hits.length = 0; } // "chicken sandwich", "fish chips": the words together
    if (!alts.length && hits.length && free.length === 1 && !multiPart && free[0].terms.length === 1 && !hits.includes(free[0].terms[0])) { alts.push({ ...free[0], terms: [free[0].terms[0], hits[0]] }); hits.length = 0; }
    if (!alts.length && !hits.length && !vibe) hits.push(...moodHits); // a vibe ask ("fancy dinner") is not a list of dishes
    if (alts.length) hits.length = 0;
    if (!alts.length && !hits.length && !moodHits.length && cleaned.split(" ").length <= 3) alts.push(...typedOk); // nothing the rules know: the words they typed, if real dishes carry them // what they typed is the answer; words only the rules know ("fish" in "fish tacos") add nothing
    const seen = new Set(alts.map((a) => a.dishLabel ?? a.terms.join(" ") ?? a.cuisineLabel));
    for (const w of [...new Set(hits)].slice(0, 5)) { const p = conceptAlt(w); const k = p.dishLabel ?? p.terms.join(" ") ?? p.cuisineLabel; if (!seen.has(k) && (p.dish || p.cuisine || p.terms.length)) { alts.push(p); seen.add(k); } }
    // Free words the matcher could not place ("birria", "bulgogi", "carne asada") stay as menu searches, unless a concept already answered.
    // Leftover free words are only trusted in a short craving ("birria", "bulgogi"); a long one with no dish in it is a mood, not a menu word.
    // A food word nobody's menu holds yet ("pupusas"): search it anyway, so the answer is an honest "nothing with pupusas".
    // (An unknown word is not guessed at here: "pupusas" and "sing me a song" look the same to a rule, so Haiku decides.)
  }
  // Dishes found only because of a mood (cozy, date night, party) are never from the breakfast, kids or drinks menus.
  if (alts.length && !typedOkCovers(alts) && moodHits.length && !/\b(breakfast|brunch|pancake)\b/.test(s)) alts = alts.map((a) => ({ ...a, skip: "breakfast|brunch|kids?|children|sides?|beverages?|drinks?|extras?" }));
  alts = alts.slice(0, 5);

  // Words the rules could not place at all (a dish nobody's menu carries, "dan dan", "izakaya"): let Haiku read the sentence.
  const leftover = cleaned.split(" ").filter((w) => w.length > 2 && !alts.some((x) => x.terms.concat(x.mods ?? []).includes(w) || x.dish === w || x.cuisineLabel?.toLowerCase() === w));
  const unplaced = leftover.length > 0 && !alts.some((x) => x.named) && !(hood && leftover.length === 0);
  if (unplaced && alts.length === 0 && !vibe && !ANY_RE.test(s) && !cheap && !diet && !not.length) return { kind: "search", alts: [], weak: true, hoodLabel, hood, note: null };
  // "kimchi fried rice": a word that says WHICH one stays attached to the dish, so a plain fried rice is not shown for it.
  if (alts.length === 1 && !alts[0].dish && alts[0].terms.length === 1 && alts[0].terms[0].includes(" ") && !alts[0].mods && !alts[0].cuisine && cleaned.split(" ").length <= 4) {
    const dre = new RegExp(`\\b(?:${(alts[0].dish ?? alts[0].terms[0]).split(" ").join("|")})`, "i");
    const m = cleaned.split(" ").filter((w) => w.length > 3 && !dre.test(w) && !/^(with|and|some|something|have|want|craving|get|food|dish)$/.test(w) && /^[a-z]+$/.test(w));
    if (m.length) alts[0] = { ...alts[0], mods: m };
  }
  const specific = alts.length > 0;
  const wantsAny = !specific && (not.length > 0 || /\bspicy|hot\b/.test(s0) || ANY_RE.test(s) || vibe || cheap || !!diet || !!hood || /\b(food|eat|hungry|lunch|dinner|breakfast|brunch|late|open|fast|quick|healthy|filling|meal|meals|eats)\b/.test(s0));
  if (!specific && wantsAny) alts.push({ terms: [], cuisine: null, cuisineLabel: null, dish: null, dishLabel: hoodLabel ? `anything in ${hoodLabel}` : "anything good", spicy: false, band: null, any: true });
  if (!alts.length) return { kind: "search", alts: [], weak: true, hoodLabel, note: null };

  if (vibe) noteBits.unshift("I don't have vibe data for restaurants yet, so these are the best-rated places that fit");
  const spicy = /\b(spicy|hot ones|extra hot)\b/.test(s0) && !/\bnot (?:too )?spicy\b|\bno spic/.test(s0);
  const best = /\b(best|top[- ]rated|highest[- ]rated|best[- ]rated|top|greatest|famous|favou?rite|legendary|must try|number one|#1|worth the)\b/.test(s0);
  alts = alts.map((a) => ({ ...a, ...(best ? { best: true } : {}), ...(hood ? { hood } : {}), ...(not.length ? { not } : {}), ...(diet ? { diet } : {}), ...(cheap ? { band: "$" } : {}), ...(spicy ? { spicy: true } : {}) }));
  // A vibe or a bare "anything" with nothing else typed is a guess, but a free one: it ranks by the PlateMaps score.
  return { kind: "search", alts, weak: false, vibe, hoodLabel, hood, note: noteBits.length ? noteBits.join(". ") + "." : null };
}

let PROTECT_N = 0;
let ITEM_CACHE: { n: number; w: Map<string, number> } | null = null;
/** In how many restaurants some menu item holds each word. A word that real dishes are named with ("birria") is food; "moon" and "song" are not. */
function itemWords(places: SamplePlace[]): Map<string, number> {
  if (ITEM_CACHE && ITEM_CACHE.n === places.length) return ITEM_CACHE.w;
  const w = new Map<string, number>();
  for (const p of places) for (const t of new Set(p.menu.flatMap((m) => fold(m.name).split(/[^a-z0-9]+/)))) if (t.length > 2) w.set(t, (w.get(t) ?? 0) + 1); // places, not items
  ITEM_CACHE = { n: places.length, w };
  return w;
}
/** A concept word as a search: a known dish or cuisine as itself, anything else as a menu word. No spelling "fixes" ("snack" must not become "shack"). */
function conceptAlt(w: string): Parsed {
  const d = DISHES.find((x) => x.word === w || x.re.test(w)), c = CUISINE_WORDS[w];
  return { terms: d || c ? [] : [w], cuisine: c ?? null, cuisineLabel: c ? w[0].toUpperCase() + w.slice(1) : null, dish: d?.word ?? null, dishLabel: d?.label ?? null, spicy: false, band: null };
}
const typedOkCovers = (alts: Parsed[]) => alts.some((a) => a.dish || a.cuisine);
const PHRASES = ["chicken waffles", "fried chicken", "chicken parm", "chicken parmesan", "hot dogs", "hot dog", "lobster roll", "pad thai", "pad see ew", "banh mi", "dim sum", "ice cream", "egg roll", "spring roll", "french fries", "carne asada", "eggs benedict", "general tso", "orange chicken", "kung pao", "fried rice", "chow mein", "lo mein", "philly cheesesteak", "grilled cheese", "garlic bread", "chicken sandwich", "breakfast burrito", "california roll", "spicy tuna", "miso soup", "clam chowder", "fish tacos", "shrimp tacos", "chicken wings", "tikka masala", "butter chicken", "pot roast", "short rib", "pulled pork", "mashed potatoes", "mac and cheese"].filter((x) => x !== "mac and cheese");
const GENERIC = new Set(["restaurant", "grill", "kitchen", "cafe", "bar", "house", "food", "shop", "place", "mexican", "pizza", "sushi", "bbq", "burger", "taco", "tacos", "the", "and", "pacific", "beach", "north", "park", "downtown", "san", "diego", "coffee", "boba", "wine", "ice", "cream"]);
let NAME_CACHE: { n: number; words: Map<string, number> } | null = null;
const nameWords = (places: SamplePlace[]) => {
  if (NAME_CACHE && NAME_CACHE.n === places.length) return NAME_CACHE.words;
  const words = new Map<string, number>();
  for (const p of places) for (const w of fold(p.name).split(/[^a-z0-9]+/)) if (w.length >= 4 && !GENERIC.has(w)) words.set(w, (words.get(w) ?? 0) + 1);
  NAME_CACHE = { n: places.length, words };
  return words;
};
function dist(a: string, b: string) { const m = a.length, n = b.length; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }

/**
 * A restaurant named in the text (a rare word of its name, spelling forgiven by one slip). Only when the leftover text
 * holds NO dish or cuisine, so "tacos" never becomes a search for a place named "Tacos".
 */
function nameMatch(cleaned: string, places: SamplePlace[]): string | null {
  if (!cleaned || !places.length) return null;
  if (parseCravings(cleaned).some((a) => a.dish || a.cuisine)) return null;
  const words = nameWords(places);
  for (const t of cleaned.split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !GENERIC.has(w))) {
    if (words.has(t)) return t;
    if (t.length >= 5 && !(itemWords(places).get(t) ?? 0) && !(itemWords(places).get(t.replace(/s$/, "")) ?? 0)) for (const w of words.keys()) if (w[0] === t[0] && Math.abs(w.length - t.length) <= 1 && dist(t, w) <= 1) return w;
  }
  return null;
}
