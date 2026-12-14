import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";

/**
 * A flavor wheel calculated from a person's own plates, for every account
 * (Calvin, 2026-11-29).
 *
 * The five wheels in lib/flavorWheelSnapshots.ts were scored by hand, offline.
 * This is the same picture worked out in the request: each plate is read for
 * the wheel's 42 flavors from its words (the dish name, what the person wrote,
 * and the menu's own description of that dish when the restaurant lists it),
 * and the person's share of plates carrying a flavor is set against how often
 * an ordinary menu dish carries it (`BASELINE`). Above the menu is a lean
 * toward; below is a lean away.
 *
 * It is a different method from the snapshots, so it does not reproduce them
 * number for number. A snapshot wins where one exists (see `wheelFor` in
 * lib/db.ts); this fills in for everyone else.
 *
 * Pure: no imports that run, no I/O, no model calls. The caller hands in the
 * plates. Nothing is stored; the wheel is rebuilt per request and thrown away.
 * `next` (Try next) is always empty here: those picks need the menu-wide
 * ranking the snapshots were built with.
 *
 * The flavor names are the basics in FlavorConstellation's TREE and must match
 * it exactly: the component lights a spoke by name. This wheel splits the
 * snapshots' "Pasta, noodles" into Pasta and Noodles; the constellation draws
 * whichever the wheel carries (see `treeFor` there).
 */

const fold = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const w = (alts: string) => new RegExp(`(?:^| )(?:${alts})(?:$| )`);

/** One pattern per wheel flavor, tested against folded text (single spaces, a-z0-9). */
export const FLAVOR_LEXICON: readonly [string, RegExp][] = [
  // Heat and smoke
  ["Spicy", w("spicy|hot sauce|chili|chile|chiles|chilies|jalapenos?|habanero|serrano|sriracha|buffalo|nashville|diablo|diabla|arrabbiata|mala|szechuan|sichuan|kimchi|gochujang|wasabi|harissa|cayenne|ghost pepper|picante|vindaloo|tom yum|salsa roja|salsa macha|chili crisp|chili oil|pepper jack|firecracker|fuego|hot chicken|hot wings?|red pepper flakes?|aguachile")],
  ["Smoky", w("smoked|smoky|smokehouse|chipotle|mesquite|hickory|applewood|bbq|barbecue|barbeque|burnt ends|pit|bacon|pastrami|brisket|mezcal|paprika")],
  ["Sweet heat", w("sweet heat|sweet chili|hot honey|mango habanero|sweet and spicy|honey sriracha|gochujang|korean fried|general tso|orange chicken|firecracker|chamoy|tajin|jerk|pineapple habanero|honey chipotle|spicy honey|bang bang|sweet thai chili|al pastor")],
  ["Charred", w("grilled|charred|char grilled|chargrilled|charbroiled|wood fired|wood grilled|flame grilled|fire roasted|seared|blackened|broiled|asada|yakitori|robata|tandoori|kebabs?|kabobs?|skewers?|al pastor|hibachi|teppanyaki|bulgogi|kalbi|galbi|roasted|torched")],
  ["Warm spice", w("cumin|cardamom|cinnamon|cloves?|coriander|turmeric|curry|masala|garam|nutmeg|allspice|star anise|five spice|saffron|ras el hanout|baharat|berbere|za atar|zaatar|sumac|tikka|korma|biryani|tagine|chai|ginger|achiote|mole|shawarma|jerk|adobo|pumpkin spice")],
  // Rich and melty
  ["Cheese", w("cheese|cheesy|mozzarella|cheddar|parmesan|parm|gouda|brie|provolone|queso|quesadillas?|feta|gorgonzola|fontina|gruyere|ricotta|burrata|pecorino|manchego|swiss|halloumi|paneer|fondue|mac and cheese|mac n cheese|cheeseburger|nachos|pizza|cotija|oaxaca|melt|cheesesteak|grilled cheese|alfredo|lasagna|quesabirria|mulitas?|raclette")],
  ["Creamy", w("cream|creamy|alfredo|bechamel|bisque|chowder|aioli|mayo|hollandaise|ranch|carbonara|vodka sauce|cream sauce|coconut milk|coconut cream|tikka masala|korma|tzatziki|crema|custard|mousse|risotto|avocado|guacamole|hummus|tahini|labneh|yogurt|milkshake|panna cotta|burrata|mashed")],
  ["Buttery", w("butter|buttery|brioche|croissants?|hollandaise|beurre|scampi|lobster roll|biscuits?|shortbread|ghee|garlic bread|brown butter|pound cake|danish|puff pastry|toffee")],
  ["Rich", w("rich|decadent|pork belly|short ribs?|foie|bone marrow|marrow|gravy|loaded|smothered|stuffed|double|triple|egg yolk|carbonara|poutine|duck fat|chicharron|confit|wagyu|ribeye|oxtail|birria|truffle|fried egg|bacon")],
  ["Nutty", w("nuts?|nutty|peanuts?|almonds?|pecans?|walnuts?|pistachios?|cashews?|hazelnuts?|sesame|tahini|pesto|satay|peanut butter|praline|nutella|macadamia|pine nuts?|marzipan|romesco|dukkah|kung pao|pad thai")],
  ["Premium", w("wagyu|truffles?|caviar|lobster|foie|uni|omakase|filet mignon|dry aged|prime rib|king crab|toro|kobe|a5|tomahawk|chateaubriand|saffron|oysters?|scallops?|tasting menu|iberico|burrata|bone in ribeye|porterhouse")],
  // Meat
  ["Meat", w("beef|steak|pork|chicken|lamb|bacon|sausage|ham|turkey|duck|brisket|ribs?|carne|carnitas|pollo|asada|pastrami|salami|prosciutto|meatballs?|burgers?|cheeseburger|patty|hot dogs?|veal|goat|chorizo|wings?|filet|ribeye|sirloin|pepperoni|gyros?|shawarma|birria|barbacoa|al pastor|bulgogi|katsu|adobada|lengua|cabeza|suadero|tri tip|meat")],
  ["Cured", w("cured|prosciutto|jamon|salami|pancetta|bacon|chorizo|pepperoni|soppressata|capicola|coppa|mortadella|pastrami|corned beef|lox|smoked salmon|jerky|bresaola|speck|guanciale|charcuterie|ham|anchov\\w*|spam|longanisa|nduja")],
  ["Poultry", w("chicken|turkey|duck|pollo|wings?|hen|rotisserie|quail|tenders?|nuggets|karaage|yakitori|katsu chicken|chicken katsu|tinga|schnitzel")],
  ["Offal", w("offal|tripe|tripas?|tongue|lengua|tendon|intestines?|liver|kidney|hearts?|sweetbreads?|bone marrow|marrow|oxtail|trotters?|pig feet|chicken feet|gizzards?|menudo|cabeza|chitterlings|blood sausage|morcilla|buche|foie|pate|cheeks?")],
  ["Red meat", w("beef|steak|brisket|ribs?|lamb|burgers?|cheeseburger|patty|carne|asada|ribeye|filet|sirloin|veal|pastrami|bulgogi|kalbi|galbi|barbacoa|meatballs?|prime rib|tri tip|flank|skirt|oxtail|venison|bison|goat|gyros?|birria|roast beef|wagyu|suadero|cheesesteak|bolognese|ragu")],
  ["Low and slow", w("smoked|brisket|pulled pork|bbq|barbecue|barbeque|pit|burnt ends|low and slow|ribs|pastrami|carnitas|barbacoa|birria|cochinita|slow cooked|slow roasted|kalua|lechon|pernil|porchetta")],
  ["Braised", w("braised|slow cooked|stewed|stew|tender|fall off the bone|pot roast|short ribs?|pulled|carnitas|barbacoa|birria|osso buco|confit|cochinita|tagine|rendang|adobo|oxtail|shank|pork belly|ropa vieja|guisado|ragu|bolognese|curry|tinga|chashu|carne guisada")],
  // Carbs and comfort
  ["Brunch", w("eggs?|benedict|pancakes?|waffles?|french toast|omelet\\w*|brunch|hash|breakfast|mimosas?|bloody mary|chilaquiles|huevos|avocado toast|granola|bagels?|scrambles?|frittata|quiche|shakshuka|croissants?|biscuits?|acai|machaca")],
  ["Crispy", w("crispy|crunchy|crisp|battered|tempura|katsu|panko|breaded|fritters?|chips|tostadas?|fries|chicharron|wings?|schnitzel|tonkatsu|karaage|tenders?|nuggets|rings|calamari|pakoras?|samosas?|egg rolls?|spring rolls?|taquitos?|flautas?|dorados?|hash browns?|tots|croquettes?|churros?|fried")],
  ["Garlic, onion", w("garlic|garlicky|onions?|scallions?|shallots?|chives?|leeks?|aioli|scampi|ajo|cebolla|toum|al ajillo|mojo")],
  ["Pasta", w("pasta|spaghetti|fettuccine|fettuccini|penne|rigatoni|linguine|linguini|ravioli|gnocchi|lasagna|mac|macaroni|ziti|tagliatelle|pappardelle|orzo|tortellini|carbonara|bolognese|cacio e pepe|alfredo|bucatini|cavatappi|orecchiette|farfalle|fusilli|capellini|angel hair|manicotti|cannelloni|agnolotti")],
  ["Noodles", w("noodles?|ramen|udon|soba|pho|pad thai|lo mein|chow mein|chow fun|ho fun|mei fun|yakisoba|japchae|vermicelli|laksa|pad see ew|drunken noodles?|dan dan|somen|pancit|jjajangmyeon|bun bo")],
  ["Bread, dough", w("bread|toast|sandwich|subs?|hoagie|bagels?|buns?|rolls?|baguette|ciabatta|focaccia|sourdough|pita|naan|flatbread|pizza|calzone|tortas?|panini|brioche|pretzels?|biscuits?|croissants?|dumplings?|bao|empanadas?|pupusas?|arepas?|tortillas?|burritos?|tacos?|quesadillas?|wraps?|burgers?|cheeseburger|gyoza|potstickers?|dough|crust|banh mi|melt|sliders?")],
  ["Carbs", w("rice|potato|potatoes|fries|pasta|noodles?|bread|pizza|burritos?|sandwich|bagels?|toast|pancakes?|waffles?|gnocchi|risotto|mac|ramen|udon|fried rice|tortillas?|tacos?|nachos|dumplings?|biryani|bibimbap|poke bowl|bowl|mashed|tots|hash browns?|polenta|grits|couscous|quinoa")],
  ["Fried", w("fried|deep fried|fries|tempura|katsu|battered|fritters?|wings?|tenders?|nuggets|chicharron|karaage|donuts?|doughnuts?|churros?|egg rolls?|taquitos?|flautas?|calamari|rings|chimichanga|tots|croquettes?|pakoras?|samosas?|schnitzel|beignets?|funnel cake|chips|hash browns?|corn dogs?")],
  ["Brothy", w("pho|ramen|soups?|broth|tonkotsu|stew|caldo|menudo|pozole|udon|laksa|tom yum|tom kha|hot pot|congee|jook|chowder|bisque|consomme|miso soup|wonton soup|sinigang|bun bo|sopa|gumbo|minestrone|birria|shabu|sundubu|jjigae|tteokguk|albondigas|soondubu")],
  ["World foods", w("birria|pozole|mole|tlayuda|sopes?|pupusas?|arepas?|empanadas?|shawarma|falafel|kebabs?|kofta|bulgogi|bibimbap|banh mi|bun bo|green curry|panang|massaman|tikka|biryani|dosa|paneer|samosas?|hot pot|xiao long|dim sum|injera|jollof|adobo|sisig|lumpia|pho|ramen|udon|sushi|kimchi|tteokbokki|jjigae|jajangmyeon|jjajangmyeon|katsu|tacos?|ceviche|laksa|rendang|satay|pad thai|tom yum|gyros?|souvlaki|tagine|pierogi|okonomiyaki|takoyaki|bao|chilaquiles|al pastor|carnitas|tamales?|elote|poke|musubi|mochi|horchata|curry|dumplings?|gyoza|japchae|larb")],
  // Fresh and bright
  ["Bitter", w("bitter|radicchio|arugula|endive|dandelion|chicory|kale|broccoli rabe|rapini|campari|aperol|negroni|espresso|coffee|cold brew|latte|americano|dark chocolate|cacao|grapefruit|escarole|frisee|matcha|hops?|ipa|tonic|amaro|mustard greens|collards?|brussels sprouts?|charred|blackened|burnt|sesame|tahini|cocoa|mole|beer|stout|radish|turmeric")],
  ["Herbs", w("cilantro|basil|mint|parsley|dill|herbs?|tarragon|oregano|rosemary|thyme|chimichurri|pesto|lemongrass|shiso|perilla|microgreens|salsa verde|gremolata|green goddess|tabbouleh|herbed|chives?|sage|za atar|zaatar|pho|banh mi|larb")],
  ["Fruity", w("fruit|fruity|mango|pineapple|strawberr\\w*|blueberr\\w*|raspberr\\w*|berr\\w*|peach|apples?|bananas?|passion fruit|guava|tamarind|pomegranate|cherr\\w*|figs?|dates?|coconut|watermelon|melon|lychee|acai|papaya|plantains?|cranberr\\w*|apricot|pear|grapes?|kiwi|dragon fruit|jam|compote|chamoy")],
  ["Pickled, tangy", w("pickled|pickles?|vinegar|tangy|escabeche|sauerkraut|kimchi|giardiniera|vinaigrette|curtido|relish|capers?|olives?|pepperoncini|banana peppers?|tzatziki|buttermilk|sumac|tamarind|ponzu|mustard|chamoy|ceviche|aguachile")],
  ["Greens", w("salads?|greens|spinach|kale|lettuce|romaine|arugula|cabbage|bok choy|broccoli|broccolini|chard|collards?|watercress|asparagus|green beans?|brussels sprouts?|zucchini|cucumbers?|slaw|peas|edamame|caesar|nopales?|vegetables?|veggies?|veggie|herbs")],
  ["Fresh, light", w("fresh|light|salads?|steamed|poached|ceviche|sashimi|poke|crudo|summer rolls?|spring rolls?|cucumbers?|lettuce wraps?|gazpacho|tataki|carpaccio|raw|grain bowl|fruit|pico de gallo|salsa fresca|aguachile|tartare|caprese|tabbouleh|acai")],
  ["Fermented", w("kimchi|kimchee|fermented|sauerkraut|natto|miso|fish sauce|shrimp paste|kombucha|sourdough|tempeh|doenjang|gochujang|preserved|blue cheese|gorgonzola|yogurt|kefir|soy sauce|black bean sauce|jajangmyeon|jjajangmyeon|curtido|beer|wine|sake|vinegar|injera|pickled")],
  ["Citrus", w("lime|lemon|oranges?|citrus|yuzu|grapefruit|calamansi|limon|ponzu|key lime|zest|mandarin|tangerine|lemonade|margaritas?|ceviche|aguachile|mojo|tajin")],
  ["Sour", w("sour|tart|lime|lemon|vinegar|pickled|tamarind|yuzu|ponzu|sauerkraut|kimchi|sinigang|tom yum|ceviche|aguachile|chamoy|sumac|kombucha|sourdough|buttermilk|hot and sour|citrus|tangy")],
  // Sea
  ["Raw fish", w("sushi|sashimi|poke|ceviche|crudo|nigiri|tartare|tataki|carpaccio|hamachi|ahi|toro|maki|hand rolls?|temaki|chirashi|aguachile|oysters?|uni|tiradito|kampachi|spicy tuna|california roll|omakase|raw bar|rolls? sushi|cut roll|yellowtail")],
  ["Seafood", w("fish|salmon|tuna|shrimp|prawns?|crab|lobster|oysters?|clams?|mussels?|scallops?|squid|calamari|octopus|pulpo|cod|halibut|mahi|snapper|sea bass|ahi|yellowtail|hamachi|eel|unagi|uni|seafood|ceviche|sushi|sashimi|poke|camarones?|mariscos|pescado|anchov\\w*|branzino|swordfish|crawfish|langostinos?|aguachile|chowder")],
  // Sweets and sips
  ["Sweet", w("sweet|honey|maple|caramel|glazed|syrup|sugar|chocolate|candied|frosting|jam|teriyaki|hoisin|molasses|agave|nutella|fudge|condensed milk|boba|milk tea|donuts?|doughnuts?|cakes?|pies?|pastry|cookies?|dulce de leche|cajeta|churros?|ice cream|gelato|brownies?|vanilla|horchata|tres leches|flan|mochi|french toast|pancakes?|waffles?")],
  ["Drinks", w("coffee|latte|espresso|cappuccino|tea|boba|matcha|smoothies?|juices?|cocktails?|beer|wine|margaritas?|mimosas?|sangria|kombucha|soda|lemonade|horchata|milkshakes?|shakes?|cold brew|mocha|chai|frappe|mojito|whiskey|sake|ipa|agua fresca|michelada|spritz|martini|negroni|old fashioned|americano|jamaica|pilsner|lager|stout|cider")],
  ["Dessert", w("dessert|cakes?|cheesecake|ice cream|gelato|sundae|brownies?|cookies?|pies?|churros?|flan|tiramisu|pastry|pastries|donuts?|doughnuts?|cupcakes?|macarons?|mochi|pudding|panna cotta|crepes?|cannoli|baklava|halo halo|tres leches|creme brulee|sorbet|froyo|frozen yogurt|beignets?|bingsu|shaved ice|paletas?|cobbler|eclairs?|kunafa|concha|pan dulce|affogato|soft serve")],
];

/**
 * How often an ordinary menu dish carries each flavor: the share of the menu
 * corpus (name plus description) that matches the pattern above. Measured over
 * the `dishes` table (566,384 lines) on 2026-11-29 with the lexicon in this file; re-measure
 * if the lexicon changes, because a wider pattern raises its own baseline.
 * Pasta and Noodles were split from one "Pasta, noodles" flavor on 2026-12-14
 * and measured then (592,270 lines; probe/flavor-split/measure.mjs).
 */
export const BASELINE: Record<string, number> = {
  "Spicy": 0.0757, "Smoky": 0.0688, "Sweet heat": 0.0099, "Charred": 0.0971, "Warm spice": 0.031,
  "Cheese": 0.2077, "Creamy": 0.1582, "Buttery": 0.0375, "Rich": 0.083, "Nutty": 0.0413, "Premium": 0.018,
  "Meat": 0.3312, "Cured": 0.0747, "Poultry": 0.14, "Offal": 0.0084, "Red meat": 0.127, "Low and slow": 0.0434, "Braised": 0.0376,
  "Brunch": 0.0921, "Crispy": 0.1737, "Garlic, onion": 0.1131, "Pasta": 0.0197, "Noodles": 0.0223, "Bread, dough": 0.2747,
  "Carbs": 0.303, "Fried": 0.1443, "Brothy": 0.0309, "World foods": 0.096,
  "Bitter": 0.0755, "Herbs": 0.0575, "Fruity": 0.0854, "Pickled, tangy": 0.0576, "Greens": 0.1603,
  "Fresh, light": 0.1443, "Fermented": 0.0413, "Citrus": 0.053, "Sour": 0.0769,
  "Raw fish": 0.0309, "Seafood": 0.1165,
  "Sweet": 0.1228, "Drinks": 0.1203, "Dessert": 0.0479,
};

/** One of a person's plates, as the wheel reads it. */
export type WheelPlate = {
  restaurant: string;
  dish: string;
  /** What the person wrote about it. */
  text?: string | null;
  /** The menu's own description of this dish, when the restaurant lists it. */
  menu?: string | null;
  /** 0-100, or null when the plate carries no rating. */
  rating: number | null;
};

/** Fewer plates with a readable flavor than this and there is no wheel yet. */
export const MIN_PLATES = 3;
/** Posts with a dish and a restaurant a person needs before the wheel and Try next unlock (Calvin 2026-11-30). */
export const UNLOCK_POSTS = 5;
/** Pseudo-plates at the menu's own rate, so two plates cannot swing a spoke to the rim. */
const SHRINK = 4;

/** The flavors a piece of text carries, by name. */
export function flavorsIn(text: string | null | undefined): string[] {
  const t = fold(text);
  if (!t) return [];
  return FLAVOR_LEXICON.filter(([, re]) => re.test(t)).map(([n]) => n);
}

/**
 * How much a plate counts, from its rating: a plate rated 70 or better is a
 * full vote for its flavors, 50 is no vote, and below 50 is a vote against,
 * down to a full one at 0. An unrated plate is most of a vote: posting it at
 * all says something.
 */
function voteOf(rating: number | null): number {
  if (rating === null || !Number.isFinite(rating)) return 0.6;
  if (rating >= 70) return 1;
  if (rating >= 50) return (rating - 50) / 20;
  return (rating - 50) / 50;
}

/** The key `flavorFor` in PhoneFlavorProfile looks a plate up by. */
const keyOf = (p: WheelPlate) => `${p.restaurant}|${p.dish}`;

const sentence = (names: string[]) => {
  const l = names.map((n) => n.toLowerCase());
  if (l.length === 0) return "";
  if (l.length === 1) return l[0];
  return `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
};

/**
 * The wheel for these plates, or null when there is too little to read.
 *
 * Score per flavor is the person's vote-weighted share of plates carrying it,
 * shrunk toward the menu's rate, minus the menu's rate. The third number is
 * that difference in standard errors, the "how sure" the snapshots carry
 * (1 = leaning, 2 = clearly).
 */
export function buildLiveWheel(plates: readonly WheelPlate[]): FlavorWheel | null {
  const read = plates
    .filter((p) => p.dish && p.dish.trim())
    .map((p) => {
      const inName = new Set(flavorsIn(p.dish));
      const inRest = new Set(flavorsIn(`${p.text ?? ""} ${p.menu ?? ""}`));
      const all = new Set([...inName, ...inRest]);
      return { p, inName, all, vote: voteOf(p.rating) };
    });
  const readable = read.filter((r) => r.all.size > 0);
  if (readable.length < MIN_PLATES) return null;

  const total = read.reduce((a, r) => a + Math.abs(r.vote), 0);
  if (total <= 0) return null;

  const wheel: [string, number, number][] = FLAVOR_LEXICON.map(([name]) => {
    const base = BASELINE[name] ?? 0.05;
    let votes = 0;
    for (const r of read) if (r.all.has(name)) votes += r.vote;
    const share = (votes + SHRINK * base) / (total + SHRINK);
    const diff = share - base;
    const se = Math.sqrt((base * (1 - base)) / (total + SHRINK)) || 1;
    return [name, Math.round(diff * 100) / 100, Math.round((diff / se) * 100) / 100];
  });
  wheel.sort((a, b) => b[1] - a[1] || b[2] - a[2]);

  const flavors: FlavorWheel["flavors"] = {};
  for (const r of readable) {
    const fl: [string, number][] = FLAVOR_LEXICON.filter(([n]) => r.all.has(n)).map(([n]) => [n, r.inName.has(n) ? 8 : 5]);
    fl.sort((a, b) => b[1] - a[1]);
    flavors[keyOf(r.p)] = {
      read: `${r.p.dish.trim()} at ${r.p.restaurant}. Reads as ${sentence(fl.slice(0, 5).map(([n]) => n))}.`,
      fl: fl.slice(0, 8),
    };
  }

  return { wheel, flavors, next: [] };
}
