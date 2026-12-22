/**
 * Flavors read off a dish's own name (and its menu section), for dishes the menu never described.
 * Most of the catalogue has no description, and the old stand-in (what 80% of that restaurant's scored
 * dishes share) scored a can of Coke at a taco shop as Carbs + Meat and onion rings as Cheese
 * (Calvin, 2026-12-10). A name like "Seafood Udon" or "Side Chicken" says what it is; this reads that.
 *
 * kind: "scored"  the name names the food — use s as is.
 *       "partial" only the wrapper is known (a taco, a bowl, wings with no sauce) — s is safe, the rest wants a look.
 *       "unknown" the name says nothing ("Pumpkin Graveyard", "Number 4") — nothing to show.
 *       "skip"    not a dish: an add-on, a sauce, water.
 */
import { isPasta } from "@/lib/noodleSplit";
import { AX } from "@/lib/tryNext";

export type NameRead = { kind: "scored" | "partial" | "unknown" | "skip"; s: number[]; hits: string[] };

type Rule = { re: RegExp; ax: Record<string, number>; core?: boolean; wrap?: boolean; soft?: boolean };
const W = (words: string) => new RegExp(`\\b(?:${words})\\b`, "i");

/** Words that say a dish is hot (also used by Ask Plately to honor "spicy wings"). */
export const SPICY_RE = W("spicy|scorchin\\w*|blazin\\w*|atomic|hot (?:tenders?|wings?|chicken|sauce|salsa|peppers?|links?|cheetos|fries|honey)|red hot|diabla|diablo|jalapenos?|habanero|buffalo|szechuan|sichuan|mala|vindaloo|nashville|ghost pepper|sriracha|fuego|picante|picoso|arrabbiata|arrabiata|kung pao|hot chicken|hot wings|serrano|enchilados?|chile de arbol|flamin|inferno|volcano|dynamite|firecracker|cajun|hot link|hot cheetos|takis|gochujang|tteokbokki|buldak|harissa|peri peri|piri piri|jerk|aguachile|chili oil|chilli|hot & spicy|hot and spicy|xxx hot|extra hot|chamoy|tajin|pica");

/** core = names the food itself; wrap = names only the vehicle; neither = a modifier that adds to a core. */
const RULES: Rule[] = [
  // proteins
  { core: true, re: W("chicken|pollo|turkey|pavo|duck|pato|wings?|tenders?|nuggets?|karaage|yakitori|hen|gai|chkn|chx"), ax: { poultry: 7, meat: 6 } },
  { core: true, re: W("beef|steak|asada|carne|ribeye|rib eye|sirloin|brisket|burgers?|hamburgers?|cheeseburgers?|bulgogi|galbi|kalbi|short ribs?|birria|barbacoa|lamb|cordero|gyros?|kofta|kafta|meatballs?|albondigas|pastrami|corned beef|tri tip|filet mignon|flank|new york strip|t bone|prime rib|patty|suadero|cecina|machaca|veal|goat|chivo|bistec|res|lomo|picanha|wagyu|oxtail"), ax: { redmeat: 7, meat: 7 } },
  { core: true, re: W("pork|puerco|cerdo|carnitas|al pastor|pastor|adobada|chashu|char siu|tonkatsu|pulled pork|ribs|costillas|chorizo|sausage|salchicha|ham|jamon|bacon|tocino|prosciutto|pepperoni|salami|spam|hot dogs?|bratwurst|pancetta|longaniza|lechon|chicharron|kielbasa|linguica|carnita|corn dogs?|pork chops?|chuleta|blt|dogs?|franks?|wieners?"), ax: { meat: 6 } },
  { re: W("blt|bacon|tocino|ham|jamon|prosciutto|pepperoni|salami|chorizo|sausage|spam|pastrami|pancetta|iberico|longaniza|lox|smoked salmon|jerky|corned beef"), ax: { cured: 6 } },
  { core: true, re: W("shrimps?|camaron|camarones|prawns?|fish|pescado|salmon|tuna|atun|ahi|crab|cangrejo|jaiba|lobster|langosta|calamari|squid|octopus|pulpo|scallops?|callo|clams?|almejas|mussels?|oysters?|ostiones|mariscos?|seafood|unagi|eel|yellowtail|hamachi|albacore|mackerel|saba|cod|halibut|mahi|snapper|huachinango|tilapia|sea bass|branzino|ebi|bluefin|toro|uni|ikura|tobiko|anchov\\w+|sardines?|swordfish|catfish|trout|crawfish|langostino|marlin|surimi|ika|tako|hotate|sake nigiri|maguro"), ax: { seafood: 8 } },
  { core: true, re: W("california rolls?|cali rolls?|krab|kani|imitation crab"), ax: { seafood: 6, creamy: 4, carbs: 5 } },
  { core: true, re: W("raw|sashimi|nigiri|poke|crudo|ceviche|aguachile|tartare|carpaccio|tiradito|chirashi|oysters? on the half"), ax: { rawfish: 8, seafood: 7, fresh: 5 } },
  { core: true, re: W("tripa|tripas|tripe|lengua|tongue|cabeza|buche|menudo|liver|higado|gizzards?|tendon|intestines?|sweetbreads?|mondongo|hearts?|kidney|pate|foie gras|bone marrow"), ax: { offal: 8, meat: 6 } },
  { core: true, re: W("mole|mole poblano|enmoladas?|pipian"), ax: { warmspice: 6, rich: 5, nutty: 4, sweet: 3 } },
  { core: true, re: W("tofu|tempeh|seitan|soyrizo|impossible|beyond"), ax: { fresh: 3 } },
  { core: true, re: W("eggs?|huevos?|omelet|omelette|omelettes|benedict|scramble|scrambled|frittata|quiche|tamago"), ax: { brunch: 6, rich: 4 } },
  // cheese
  { core: true, re: W("cheese|queso|quesa\\w*|swiss|pepper jack|monterey jack|american cheese|muenster|manchego|asiago|pecorino|oaxaca|quesillo|havarti|cheddar|mozzarella|parmesan|parm|feta|paneer|melt|mac n cheese|mac and cheese|nachos|pizzas?|alfredo|cheesy|burrata|brie|gouda|provolone|ricotta|cheesesteak|fondue|poutine|caprese|margherita|calzone|stromboli|lasagna|cotija|halloumi|saganaki|cheesecake|chiles? rellenos?"), ax: { cheese: 7 } },
  // fried
  { core: true, re: W("fries|papas fritas|onion rings?|tots|tater tots|fried(?! rice| eggs?)|frito|frita|fritos|tempura|katsu|tonkatsu|flautas?|taquitos?|rolled tacos?|roll tacos?|chimichanga|karaage|corn dogs?|egg rolls?|lumpia|crispy|churros?|donuts?|doughnuts?|fritters?|hush pupp\\w+|croquet\\w+|samosas?|pakoras?|calamari|chicharron|schnitzel|milanesa|empanadas?|rangoons?|popcorn chicken|falafel|tostones|beignets?|funnel cake|fish and chips|fish & chips|fish n chips|wontons?|tenders?|nuggets?|strips|poppers|mozzarella sticks|buñuelos|bunuelos|arancini|pork cutlet|chicken cutlet|sopapillas?|dorados?|hash browns?"), ax: { fried: 8, crispy: 6 } },
  { re: W("wings?"), ax: { fried: 6 } },
  { core: true, re: W("fries|papas fritas|tots|tater tots|(?<!chocolate )(?<!choc )chips|potato\\w*|papas?|hash browns?|mashed|wedges|home fries"), ax: { carbs: 6 } },
  // noodles, broth
  { core: true, re: W("udon|ramen|soba|pho|noodles?|pasta|spaghetti|linguine|linguini|fettuccine|fettuccini|penne|rigatoni|lasagna|ravioli|gnocchi|mac|macaroni|lo mein|chow mein|chow fun|pad thai|pad see ew|pad kee mao|drunken noodles?|yakisoba|vermicelli|bun bo hue|japchae|fideo|tortellini|bucatini|carbonara|bolognese|ziti|orzo|tagliatelle|pappardelle|cavatappi|dan dan|laksa|mi quang|hu tieu|pancit|somen|champon|ramyun|ramyeon|jjajangmyeon|naengmyeon|cacio e pepe|capellini|angel hair|manicotti|bun|fusilli|rotini|farfalle|orecchiette|tortellacci|cavatelli|conchiglie|paccheri|strozzapreti|mafaldine|maruchan|instant noodles?|cup noodles?|sopa de fideo|mein|ho fun|mei fun|mai fun|mi xao|pad woon sen|glass noodles?|rice noodles?|egg noodles?"), ax: { noodles: 8, carbs: 6 } },
  { core: true, re: W("soup|sopa|pho|ramen|udon|pozole|menudo|caldo|stew|chowder|bisque|broth|consomme|maruchan|tom yum|tom kha|jjigae|sundubu|soondubu|gumbo|chili|birria ramen|wonton soup|congee|juk|porridge|sinigang|albondigas|champon|laksa|bun bo hue|hu tieu|minestrone|shoyu|tonkotsu|guk|tang"), ax: { brothy: 8 } },
  // bread, dough
  { core: true, re: W("sandwich\\w*|burgers?|hamburgers?|cheeseburgers?|sliders?|bagels?|toast|bread|baguette|croissants?|pizzas?|calzone|flatbread|naan|pita|tortas?|sub|hoagies?|panini|biscuits?|muffins?|pancakes?|hotcakes?|waffles?|crepes?|dumplings?|gyoza|potstickers?|bao|buns?|pretzels?|banh mi|hot dogs?|dogs?|club|blt|melt|grilled cheese|focaccia|ciabatta|roti|paratha|pupusas?|arepas?|empanadas?|xiao long bao|shumai|siu mai|momos?|pierogi|po boy|reuben|cubano|gyros?|cheesesteak|lahmajun|kolache|conchas?|pan dulce|scones?|danish|cinnamon rolls?|garlic knots|breadsticks?|wontons?|egg rolls?|lumpia|corn dogs?|french dip|patty melt|wraps?"), ax: { bread: 7 } },
  // wrappers: the vehicle is known, the filling is not
  { wrap: true, re: W("tacos?|burritos?|tostadas?|enchiladas?|tamales?|sopes?|gorditas?|mulitas?|chilaquiles|tortilla|rice|arroz|bowls?|bento|musubi|biryani|fried rice|risotto|nachos|chimichanga|flautas?|taquitos?|quesadillas?|vampiros?|huaraches?|tlayudas?|donburi|don|kimbap|gimbap|onigiri|rice balls?|paella|pilaf|jambalaya|congee|mac salad|rolls?|wraps?|sandwich\\w*|subs?|pitas?"), ax: { carbs: 5 } },
  { wrap: true, re: W("plates?|platos?|combos?|combinations?|combinacion\\w*|specials?|especial\\w*|platters?|entrees?|meals?|dinners?|lunch|boxes|box|baskets?|skewers?|kebabs?|kabobs?|salads?|orden|order"), ax: {} },
  { core: true, re: W("side rice|side of rice|side arroz|rice side|fried rice|biryani|risotto|paella|pilaf|jambalaya|musubi|onigiri|rice balls?|arroz con|spanish rice|steamed rice|white rice|brown rice|sticky rice|garlic rice|coconut rice|rice and beans|rice & beans|congee|bibimbap|kimbap|gimbap"), ax: { carbs: 8 } },
  { core: true, re: W("beans?|frijoles|lentils?|dal|daal|hummus|chickpeas?|chana|edamame|refried|falafel"), ax: { carbs: 4 } },
  // greens, veg
  { core: true, re: W("salads?|ensalada|greens|kale|spinach|espinaca|caesar|lettuce|arugula|slaw|coleslaw|wedge|cobb"), ax: { greens: 7, fresh: 5 } },
  { core: true, soft: true, re: W("fruits?|frutas?|dried fruit|fruit cup"), ax: { fruity: 6, fresh: 4 } },
  { core: true, soft: true, re: W("vegetables?|veggies?|verduras|broccoli|cauliflower|asparagus|brussels|sprouts|zucchini|eggplant|berenjena|mushrooms?|hongos|champinones|nopal\\w*|corn(?! dogs?)|elote|esquite|avocado|aguacate|guac\\w*|cucumber|pepino|tomato\\w*|bok choy|cabbage|carrots?|squash|calabaza|okra|bhindi|saag|palak|aloo|gobi|plantains?|platanos?|maduros|yuca|artichokes?|beets?|bell peppers?|green peppers?|rajas|chile relleno|chiles? rellenos?|seaweed|wakame"), ax: { fresh: 3 } },
  // dessert
  { core: true, re: W("cookies?|cakes?|pie|ice cream|helado|nieve|gelato|sorbet|brownies?|donuts?|doughnuts?|churros?|flan|tiramisu|cheesecake|pudding|mochi|macarons?|cupcakes?|paletas?|sundaes?|tres leches|baklava|cannoli|custard|creme brulee|pastry|pastries|danish|cinnamon rolls?|scones?|froyo|frozen yogurt|parfait|cobbler|beignets?|funnel cake|sopapillas?|bunuelos|pan dulce|conchas?|candy|chocolate bar|fudge|truffles?|tart|tarts|eclairs?|bingsu|shaved ice|raspados?|mangonada|chamango|affogato|banana split|crumble|turnover|kouign|croissants? aux|pain au chocolat|arroz con leche|gulab jamun|kheer|halo halo|taiyaki|dango|panna cotta|mousse|souffle|desserts?|postres?|a la mode|pastel|galletas?|cronut|shortbread|bundt\\w*|chocolates?|loaf|pops|popsicles?|pan dulce|pan fino|crisp|s'?mores|long johns?|crullers?|bear claws?|apple fritters?|old fashioned donut|maple bars?|lemon bars?|donut holes?|kolaches?|strudel|biscotti|cake pops?|rice krispie\\w*"), ax: { dessert: 8, sweet: 8 } },
  // brunch
  { core: true, re: W("pancakes?|hotcakes?|waffles?|french toast|omelet|omelette|benedict|breakfast|desayuno|chilaquiles|huevos|scramble|brunch|avocado toast|granola|oatmeal|avena|acai|açai|yogurt|cereal|hash|biscuits and gravy|biscuits & gravy|breakfast burrito"), ax: { brunch: 7 } },
  { re: W("pancakes?|hotcakes?|waffles?|french toast|crepes?"), ax: { sweet: 5, buttery: 4 } },
  // modifiers
  { re: SPICY_RE, ax: { spicy: 6 } },
  { re: W("curry|masala|tikka|biryani|tandoori|korma|vindaloo|shawarma|jerk|mole|cinnamon|canela|chai|pumpkin spice|turmeric|garam|berbere|ras el hanout|five spice|kabsa|gyros?|kofta|kafta|kebabs?|kabobs?|saag|palak|vindaloo|madras|rendang|massaman|panang|adobo|churros?|horchata|snickerdoodle|gingerbread|pumpkin|falafel|zaatar|za'atar|sumac|cumin|al pastor|pastor|adobada|birria|pho"), ax: { warmspice: 5 } },
  { re: W("honey|miel|teriyaki|maple|caramel|cajeta|dulce de leche|chocolate|sweet|dulce|glazed|candied|orange chicken|general tso\\w*|sweet and sour|sweet & sour|hoisin|unagi|eel sauce|katsu sauce|bbq|barbecue|barbeque|mango|agave|syrup|nutella|oreo|vanilla|marshmallow|sesame chicken|honey walnut|tamarind|tamarindo|jam|jelly|pb&j|pbj|pb j|char siu|bulgogi|galbi|kalbi|hawaiian|pineapple|pina|piña"), ax: { sweet: 5 } },
  { re: W("orange (?:chicken|tofu|beef|shrimp|pork|cauliflower|peel)|sesame (?:chicken|tofu|beef)|general tso\\w*|sweet (?:and|&) sour \\w+|honey walnut \\w+|lemon chicken|walnut shrimp"), ax: { fried: 6, sweet: 6 } },
  { re: W("honey hot|hot honey|sweet chili|sweet heat|mango habanero|sweet and spicy|sweet & spicy|korean fried|gochujang|chamoy|mangonada|chamango|sweet thai chili"), ax: { sweetheat: 6, sweet: 5, spicy: 5 } },
  { re: W("bbq|barbecue|barbeque|smoked|smoky|ahumado|chipotle|mesquite|smokehouse|hickory|brisket|burnt ends|pulled pork|lox|bacon"), ax: { smoky: 5 } },
  { re: W("grilled|asada|asado|a la plancha|plancha|charbroiled|char|chargrilled|yakitori|kebabs?|kabobs?|tandoori|robata|bbq|barbecue|al carbon|a la parrilla|parrilla|seared|blackened|flame|wood fired|skewers?|satay|bulgogi|galbi|kalbi|tikka|shawarma|al pastor|pastor|fajitas?|carne asada|pollo asado|tri tip|steak"), ax: { charred: 5 } },
  { re: W("garlic|ajo|onions?|cebolla|scallions?|leeks?|shallots?|chives?|mojo de ajo|green onion|aglio|ajillo"), ax: { allium: 7 } },
  { re: W("lemon|limon|lime|lima|orange|naranja|citrus|yuzu|grapefruit|toronja|ponzu|lemonade|limonada|mandarin|tangerine|calamansi|ceviche|aguachile|key lime|piccata"), ax: { citrus: 5 } },
  { re: W("strawberr\\w+|blueberr\\w+|raspberr\\w+|blackberr\\w+|mango|peach|durazno|berry|berries|apple|manzana|banana|platano|pineapple|pina|piña|passion ?fruit|passion|maracuya|guava|guayaba|cherry|cereza|watermelon|sandia|fresa|lychee|pomegranate|kiwi|melon|grape|uva|fruit|fruta|acai|açai|dragon ?fruit|pitaya|papaya|coconut|coco|cranberr\\w+|pear|plum|ume|fig|apricot|tamarind|tamarindo|jamaica|hibiscus"), ax: { fruity: 6 } },
  { re: W("cream|creamed|creamy|crema|alfredo|latte|milk|leche|shake|milkshake|malt|chowder|mayo|ranch|aioli|custard|cheesecake|horchata|korma|tikka masala|butter chicken|carbonara|stroganoff|bisque|cremoso|con crema|mac n cheese|mac and cheese|queso dip|fondue|pudding|flan|ice cream|gelato|frappe|frappuccino|smoothie|yogurt|lassi|tres leches|panna cotta|mousse|tzatziki|hummus|guac\\w*|avocado|aguacate|risotto|chantilly|whipped|coconut milk|tom kha|vodka sauce|a la king|cappuccino|flat white|cortado|macchiato|mocha|breve|milk tea|thai tea|chai latte"), ax: { creamy: 5 } },
  { re: W("kimchi|miso|stinky|fermented|natto|blue cheese|bleu|gorgonzola|sauerkraut|kombucha|fish sauce|doenjang|sourdough|kefir|injera|dosa|idli|idly|uttapam|tempeh|anchov\\w+|shrimp paste|belacan"), ax: { funky: 6 } },
  { re: W("peanut|cacahuate|almond|almendra|pecan|nuez|walnut|pistachio|sesame|ajonjoli|hazelnut|nutella|pb|cashew|macadamia|tahini|satay|kung pao|pad thai|praline|marzipan|baklava|pesto|mole|dan dan|peanut butter|pb&j|pbj"), ax: { nutty: 6 } },
  { re: W("butter|mantequilla|buttery|croissants?|brioche|scampi|biscuits?|buttered|beurre|hollandaise|benedict|shortbread|pound cake|kouign|danish|garlic bread|garlic knots|lobster roll|meuniere|butter chicken"), ax: { buttery: 5 } },
  { re: W("pesto|basil|albahaca|cilantro|chimichurri|mint|menta|herb\\w*|dill|rosemary|thyme|oregano|parsley|sage|tarragon|lemongrass|pho|banh mi|spring rolls?|summer rolls?|goi cuon|tabbouleh|tabouli|larb|laab|green goddess|salsa verde|caprese|margherita|zaatar|za'atar|green curry|thai basil"), ax: { herbs: 5 } },
  { core: true, re: W("olives?(?! oil)|aceitunas|pickles?|pepperoncini|giardiniera|kimchi|sauerkraut|tsukemono|edamame"), ax: { pickled: 4 } },
  { re: W("pickles?|pickled|escabeche|curtido|sauerkraut|kimchi|vinegar|vinagre|giardiniera|tsukemono|achar|banh mi|reuben|cubano|cornichons?|capers?|sunomono|pepperoncini|relish|chow chow|do chua|kraut"), ax: { pickled: 6 } },
  { re: W("sour|agrio|tamarind|tamarindo|sinigang|tom yum|hot and sour|hot & sour|sweet and sour|sweet & sour|ceviche|aguachile|lemonade|limonada|sourdough|vinegar|adobo|escabeche|key lime|lemon|limon|lime|kombucha|yuzu|ponzu|chamoy"), ax: { sour: 4 } },
  { re: W("braised|birria|barbacoa|carnitas|short ribs?|pot roast|guisado|guisada|osso buco|oxtail|stew|estofado|ragu|bolognese|rendang|adobo|cochinita|pibil|chile verde|chile colorado|tinga|ropa vieja|bourguignon|confit|kalua|pernil|lechon|tagine|korma|nihari|haleem|galbi jjim|kare kare|caldereta|mechado|pot pie|chashu|red cooked|dongpo|ragout|goulash|stroganoff|lengua|cabeza|suadero"), ax: { braised: 6, lowslow: 5 } },
  { re: W("brisket|pulled pork|pulled chicken|smoked|burnt ends|slow cooked|slow roasted|slow roast|rotisserie|pit|kalua|barbacoa|carnitas|birria|pastrami|corned beef|prime rib|pernil|lechon|baby back|spare ribs|st louis|tri tip"), ax: { lowslow: 7 } },
  { re: W("truffled|wagyu|ribeye|rib eye|filet mignon|lobster|langosta|bluefin|toro|otoro|chutoro|uni|caviar|truffle|trufa|iberico|prime|foie gras|king crab|dry aged|a5|kobe|tomahawk|porterhouse|omakase|chilean sea bass|oysters?|scallops?|osetra"), ax: { premium: 6 } },
  { re: W("melt|alfredo|carbonara|loaded|bacon|cheeseburger|belly|gravy|poutine|smothered|stuffed|double|triple|deluxe|supreme|mac n cheese|mac and cheese|cheesesteak|fondue|bone marrow|foie gras|pork belly|birria|quesabirria|tonkotsu|butter chicken|korma|ribeye|rib eye|short ribs?|oxtail|chicken fried|country fried|biscuits and gravy|monte cristo|patty melt|croque|truffle|cheesecake|tres leches|brownies?|fudge|deep dish|carne asada fries|california burrito|surf and turf|surf & turf"), ax: { rich: 5 } },
  { re: W("fresh|fresco|fresca|poke|ceviche|sashimi|spring rolls?|summer rolls?|goi cuon|cucumber|pepino|pico de gallo|salsa fresca|garden|light|steamed|al vapor|crudo|sunomono|tabbouleh|tabouli|fruit cup|fruit bowl|fruta|acai|açai|caprese|gazpacho|lettuce wrap|naruto|veggie|vegetable\\w*|house salad|side salad|green salad"), ax: { fresh: 5 } },
  { re: W("bitter|amargo|espresso|americano|black coffee|cold brew|ipa|dark chocolate|matcha|radicchio|negroni|campari|aperol|broccoli rabe|rapini|bitter melon|arugula|kale|stout|porter|dark roast"), ax: { bitter: 4 } },
];

const DRINK_WORD = W(
  "beverages?|coffee|cafe|cold brew|latte|espresso|cappuccino|americano|mocha|macchiato|cortado|flat white|frappe|frappuccino|tea|te|chai|boba|matcha|juice|jugo|smoothie|licuado|lemonade|limonada|soda|refresco|horchata|agua fresca|aguas frescas|jamaica|beer|cerveza|ale|ipa|lager|pilsner|stout|porter|hefeweizen|wine|vino|cocktail|margarita|mimosa|sangria|shake|milkshake|malt|kombucha|cider|whiskey|whisky|vodka|tequila|mezcal|drink|bebida|refresher|coke|coca|cola|pepsi|sprite|fanta|dr pepper|gatorade|powerade|sake|soju|modelo|corona|pacifico|heineken|budweiser|bud light|coors|miller|michelob|stella|guinness|sapporo|asahi|kirin|tecate|dos equis|xx|zima|seltzer|white claw|truly|red bull|monster|jarritos|topo chico|pellegrino|perrier|cocoa|hot chocolate|chocolate caliente|champurrado|atole|champagne|prosecco|cava|chardonnay|cabernet|merlot|pinot|sauvignon|rose|rosé|riesling|malbec|zinfandel|syrah|tempranillo|moscato|bourbon|rum|ron|gin|scotch|martini|mojito|paloma|michelada|chelada|spritz|old fashioned|negroni|manhattan|daiquiri|pina colada|piña colada|mai tai|bloody mary|mule|sour|highball|draft|draught|pint|pitcher|tall boy|tallboy|lata|can|cans|bottle|botella|shots?|milk|leche|lassi|yakult|ramune|calpico|slush|slushie|icee|float|root beer|ginger ale|ginger beer|tonic|club soda|sparkling|mineral|energy drink|punch|ponche|cooler|spritzer|iced|fountain|izze|snapple|arizona|capri sun|kern'?s|squirt|sidral|sangria senorial|mundet|manzanita|boing|yerba mate|mate|americano|affogato"
);
const DRINK_SECTION = /beverage|bebida|drink|coffee|cafe\b|\btea\b|juice|jugo|smoothie|cocktail|beer|cerveza|wine|vino|soda|refresco|shake|boba|espresso|\bbar\b|slush|snow|frozen drinks?|tapioca|frappe|lemonade|horchata|spirits|liquor|sake|draft|on tap|bottles|cans\b|aguas/i;
const WATER = W("water|agua|agua natural|bottled water|sparkling water|ice|hielo");
const SAUCE_ONLY = /^(?:side(?: of)?\s+|extra\s+|add\s+)?(?:[a-z0-9' ]*\s)?(?:ranch|sauce|salsa|dressing|aioli|mayo|mayonnaise|ketchup|catsup|mustard|gravy|syrup|jam|jelly|butter|sour cream|crema|dip|vinaigrette|chutney|raita|tzatziki sauce|hot sauce|soy sauce|ponzu|wasabi|ginger|sriracha|honey|cream cheese|schmear|marinara|chimichurri|pico de gallo|guacamole sauce|cheese sauce|cilantro|limes?|lemons?|onions?|jalapenos?|tortillas?|utensils|napkins|bag|cup of ice)\s*(?:\(.*\))?$/i;
const ADDON = /^(?:add|added|adicional|extra|sub|substitute|upgrade|make it|with|w\/|no|sin|con)\b/i;
const EXTRA_SECTION = /extras?\b|add.?ons?|modifiers?|sauces?|condiments?|toppings?|\b2 ?oz\b|dressings?|salsas?\b|sides? of sauce/i;
const PURE_SAUCE_SECTION = /^(?:(?:extra|side|food|house|our)\s+)*(?:sauces?|condiments?|dressings?|salsas?|dips?)(?:\s+(?:sauces?|salsas?|dressings?|dips?))*$/i;
const NOT_FOOD = W("gift card|t shirt|tshirt|shirt|hat|hoodie|sticker|mug|merch|tote|delivery fee|service fee|tip|gratuity|corkage|deposit|rental|utensils|napkins|candle|bag fee|catering fee");
/** Shops that sell one kind of thing: only these may speak for a dish whose own name says nothing. */
const ONE_THING_SHOP = /donut|doughnut|paleta|\bpops\b|ice cream|creamery|gelato|froyo|frozen yogurt|cupcake|cookie|bakery|panaderia|pasteleria|churro|mariscos|wings?\b|boba|tea house|coffee|juice|smoothie|raspado|nieves|michoacana/i;
const BAKERY = /bakery|panaderia|pasteleria/i;
const HOTPOT = /hot ?pot|shabu|huo guo|sukiyaki house/i;

const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9&'/ ]+/g, " ").replace(/\s+/g, " ").trim();

function read(text: string): { s: number[]; core: string[]; hard: string[]; wrap: string[]; mod: string[] } {
  const s = new Array<number>(AX.length).fill(0);
  const core: string[] = [], hard: string[] = [], wrap: string[] = [], mod: string[] = [];
  for (const r of RULES) {
    const m = text.match(r.re);
    if (!m) continue;
    (r.core ? core : r.wrap ? wrap : mod).push(m[0]);
    if (r.core && !r.soft) hard.push(m[0]);
    for (const [k, v] of Object.entries(r.ax)) {
      const a = AX.indexOf(k);
      if (a >= 0 && v > s[a]) s[a] = v;
    }
  }
  return { s, core, hard, wrap, mod };
}

/** The word rules give one pasta-or-noodles strength; this puts it under the right one of the two. */
export function readDishName(name: string, section?: string | null, restaurant?: string | null): NameRead {
  const r = readDishName0(name, section, restaurant), N = AX.indexOf("noodles"), P = AX.indexOf("pasta");
  if (r.s[N] > 0 && isPasta(name, restaurant, null, section)) { r.s[P] = r.s[N]; r.s[N] = 0; }
  return r;
}

function readDishName0(name: string, section?: string | null, restaurant?: string | null): NameRead {
  const n = fold(name);
  const sec = fold(section ?? "");
  const empty = () => new Array<number>(AX.length).fill(0);
  const set = (s: number[], k: string, v: number) => { const a = AX.indexOf(k); if (a >= 0 && v > s[a]) s[a] = v; };
  if (!n) return { kind: "unknown", s: empty(), hits: [] };
  if (NOT_FOOD.test(n)) return { kind: "skip", s: empty(), hits: ["not food"] };
  if (ADDON.test(n)) return { kind: "skip", s: empty(), hits: ["add-on"] };
  if (/^(?:side (?:of )?|extra |small |large |\d+ ?oz )*salsa\b/.test(n) && !/\b(?:chips|con|with|y)\b/.test(n)) return { kind: "skip", s: empty(), hits: ["sauce"] };

  /* "(no pita)", "sin cebolla": what is left off is not a flavor of the dish. */
  const said0 = n.replace(/\bchil[ei] (?:oil|crisp|paste|flakes|powder|sauce)\b/g, "hot sauce").replace(/\bsteak fries\b/g, "fries").replace(/\bsalt (?:&|and|n) pepper\b/g, "salt pepper");
  const said = said0.replace(/\b(?:no|non|not|sin|without|w\/o|hold the)\s+\w+/g, " ").replace(/\s+/g, " ").trim() || n;
  let r = read(said);
  /* The name alone may be a size or a variant ("Regular" under French Fries, "Plain" under French Toast):
     then the section is the dish. */
  const bare = r.core.length === 0;
  const withSec = bare && sec ? read(`${n} ${sec}`) : null;

  /* "Mango Chutney", "Sour Cream" are sauces; "Beef Chow Fun with Black Bean Sauce" is a dish. */
  if (SAUCE_ONLY.test(n) && !DRINK_WORD.test(n) && !/\b(?:with|w|w\/|in|con|en)\b/.test(n) && (r.core.length === 0 || n.split(" ").length <= 3)) return { kind: "skip", s: empty(), hits: ["sauce"] };

  /* Drinks: a drink word or a drink section, and no food named. */
  const foodCore = r.hard.filter((c) => !/^(milk|leche|cream|coffee|cafe|chocolate)$/i.test(c));
  const drink = (DRINK_WORD.test(n) && foodCore.length === 0) || (bare && r.wrap.length === 0 && DRINK_WORD.test(sec) && !(withSec && withSec.hard.some((c) => !/^(milk|leche|cream|coffee|cafe|chocolate)$/i.test(c)))) || (DRINK_SECTION.test(sec) && foodCore.length === 0 && r.wrap.length === 0);
  if (drink) {
    if (WATER.test(n) && !/coconut|flavored|fresca|jamaica|horchata|tamarindo|sparkling|mineral|topo|pellegrino|perrier|tonic/i.test(n)) return { kind: "skip", s: empty(), hits: ["water"] };
    const s = empty();
    set(s, "drinks", 9);
    const from = bare && withSec ? withSec.s : r.s;
    const dn = bare ? `${n} ${sec}` : n;
    for (const k of ["sweet", "bitter", "citrus", "fruity", "creamy", "warmspice", "sour", "nutty", "spicy"]) set(s, k, from[AX.indexOf(k)]);
    if (/\b(?:coffee|cafe|espresso|americano|cold brew|drip|macchiato|cortado|flat white)\b/.test(dn)) set(s, "bitter", 5);
    if (/\b(?:latte|cappuccino|mocha|milk tea|thai tea|frappe|breve|au lait|con leche)\b/.test(dn)) { set(s, "creamy", 5); set(s, "bitter", 3); }
    if (/\b(?:beer|cerveza|ale|ipa|lager|pilsner|stout|porter|draft|draught|pint|pitcher|tall ?boy|modelo|corona|pacifico|heineken|bud|coors|miller|stella|guinness|sapporo|asahi|kirin|tecate|dos equis|michelada|chelada)\b/.test(dn)) set(s, "bitter", 3);
    if (/\b(?:soda|refresco|coke|coca|cola|pepsi|sprite|fanta|dr pepper|gatorade|powerade|juice|jugo|lemonade|limonada|horchata|agua fresca|jamaica|smoothie|licuado|shake|malt|boba|slush|icee|float|root beer|ginger ale|punch|jarritos|squirt|sidral|snapple|arizona|capri|zima|seltzer|sweet tea|thai tea|milk tea|mocha|hot chocolate|cocoa|frappe|margarita|mojito|daiquiri|colada|mai tai|sangria|mimosa|moscato|ramune|calpico|yakult|energy|red bull|monster|refresher|cooler)\b/.test(dn)) set(s, "sweet", 5);
    if (/\b(?:shake|malt|smoothie|licuado|float|frappe|horchata|lassi)\b/.test(dn)) set(s, "creamy", 6);
    if (/\b(?:chai|horchata|champurrado|atole|pumpkin|cinnamon|canela)\b/.test(dn)) set(s, "warmspice", 5);
    return { kind: "scored", s, hits: ["drink", ...r.mod] };
  }

  if (bare && withSec && withSec.core.length > 0) r = withSec;
  /* Still nothing ("Plain" under "Old Fashioned" at a donut shop): the shop's own name is the last hint,
     and only ever a partial one. */
  let byShop = false;
  if (r.core.length === 0 && r.wrap.length === 0 && restaurant) {
    const shopName = fold(restaurant);
    if (ONE_THING_SHOP.test(shopName)) {
      const shop = read(shopName);
      if (shop.core.length === 0 && BAKERY.test(shopName)) { shop.core.push("bakery"); shop.s[AX.indexOf("bread")] = 6; shop.s[AX.indexOf("sweet")] = 4; }
      if (shop.core.length > 0) { r = shop; byShop = true; }
    }
  }
  /* Extras sections: real food stays ("Garlic Bread", "Side Chicken"); a bare topping goes. */
  if (PURE_SAUCE_SECTION.test(sec)) return { kind: "skip", s: empty(), hits: ["sauce section"] };
  if (r.core.length === 0 && EXTRA_SECTION.test(sec)) return { kind: "skip", s: empty(), hits: ["extra"] };

  const s = r.s;
  const ix = (k: string) => AX.indexOf(k);
  /* "Carne o Pollo", "Salmon or Plum": a choice names no one protein. Keep meat, drop which. */
  let choice = false;
  if (/\b(?:or|o|choice of|your choice|choose)\b/.test(said) && [s[ix("redmeat")], s[ix("poultry")], s[ix("seafood")]].filter((v) => v > 0).length >= 2) {
    choice = true;
    for (const k of ["redmeat", "poultry", "seafood", "rawfish"]) s[ix(k)] = 0;
  }
  /* The section is often the dish's form: "Chicken" under Tacos, "Veggie" under Fried Rice, "Tuscan Garlic
     Chicken" under Pizza. Take the form from it (never a protein), and only from a one-kind section. */
  if (!bare && !byShop && sec) {
    /* "Pizza/Calzones" agrees with itself; "Soups & Salads" does not: take only what every part says. */
    const FORM = ["carbs", "bread", "noodles", "brothy", "brunch", "dessert", "greens", "cheese", "fried", "crispy"];
    /* A part that names no form at all ("Senior Menu") has no say. */
    const parts = sec.split(/[&,/:]| and | y /).map((x) => x.trim()).filter((x) => x && x.split(" ").length <= 4).map((x) => read(x).s).filter((p) => FORM.some((k) => p[AX.indexOf(k)] > 0));
    for (const k of FORM) {
      if (k === "cheese" && !/pizza|calzone|quesadilla|nachos|mac/.test(sec)) continue;
      if (k === "brunch" && !/breakfast|brunch|desayuno|omelet|pancake|waffle|benedict/.test(sec)) continue;
      const v = Math.min(...parts.map((p) => p[ix(k)]));
      if (parts.length > 0 && v > s[ix(k)]) s[ix(k)] = v;
    }
    if (s[ix("dessert")] > 0 && s[ix("sweet")] < 6) s[ix("sweet")] = 6;
  }
  /* "Cookie Melt": a melt on a dessert is not cheese. */
  if (s[ix("dessert")] > 0 && !/cheese|queso|ricotta|mascarpone/.test(said)) s[ix("cheese")] = 0;
  /* "Baked Chicken Strips": the cooking named beats the cooking assumed. */
  if (/\b(?:baked|steamed|al vapor|air fried|roasted|boiled|poached|grilled)\b/.test(said) && !/\bfried\b/.test(said)) { s[ix("fried")] = 0; s[ix("crispy")] = 0; }
  /* Meat is the parent spoke of red meat and poultry in the pool's convention. */
  if (HOTPOT.test(fold(restaurant ?? "")) && !/soup|ramen|udon|pho|noodle/.test(n)) s[AX.indexOf("brothy")] = 0;
  if (r.core.length > 0) {
    /* A core that is only bread or carbs with a wrapper word is still a vehicle: "Wednesday Taco Plate". */
    const sayings = r.core.filter((c) => !/^(sandwich\w*|subs?|wraps?|salads?|rolls?|buns?|club)$/i.test(c));
    const vague = sayings.length === 0;
    return { kind: vague || byShop || choice ? "partial" : "scored", s, hits: [...r.core, ...r.mod] };
  }
  if (r.wrap.length > 0) return { kind: "partial", s, hits: [...r.wrap, ...r.mod] };
  return { kind: "unknown", s: empty(), hits: r.mod };
}
