/**
 * What Platey says. Every moment has 4-5 ways to say it; `line()` rotates through them in a shuffled order and never
 * repeats the one it used last, so two searches in a row sound different. Pure data and a tiny picker, no React.
 */
const POOLS = {
  offTopic: ["Ha, I only do food! Math and trivia aren't my thing. What are you craving?", "That's above my plate grade. I only know food. What sounds good?", "I'm all about eating, not answers! Tell me what you're craving.", "Nope, I'm just a plate who knows restaurants. What are you hungry for?", "Food is the only thing I'm smart about. What are you craving?"],
  offTopicFind: ["Ha, that's above my plate grade! But I can always find you food.", "I mostly know food, so let me find you some.", "No idea, I'm a plate! Let me feed you instead.", "Not my specialty, but eating is! Finding you a spot…"],
  doneOpen: ["Here are {n} spots for you!", "{n} places to try!", "Try one of these {n}!", "These {n} fit what you said!"],
  help: ["I find you 5 great places to eat. Tell me what you're craving, a mood, or an area, like \"burgers in downtown\" or \"cozy dinner\".", "Tell me what sounds good, a dish, a vibe or a neighborhood, and I'll pick 5 places inside your miles."],
  greet: ["Hi hi! What are you craving?", "Hey! Tell me what sounds good.", "Hello! Hungry? Tell me what you're craving.", "Hey there! What should we eat?"],
  think: ["Hmm, let me think about that…", "Ooh, give me a second to think…", "Hmmm… reading your craving…", "Let me chew on that for a sec…", "Okay, okay, thinking…"],
  limit: ["That's your 10 prompts for today. Come back tomorrow and I'll find you more!", "10 prompts used up for today. I'll be back at it tomorrow!", "I'm out of prompts for today. Come find me tomorrow!", "That's the daily 10! Tomorrow I'm all yours again."],
  cuisine: ["Only {x} kitchens. Everything else goes.", "{x} only. Say goodbye to the rest!", "Clearing out everything that isn't {x}…", "Keeping the {x} kitchens, dropping the rest.", "If it isn't {x}, it's out."],
  cuisineFound: ["Found the {x} spots!", "There are my {x} places!", "Got the {x} kitchens lined up!", "{x} spots, found them!", "Ooh, plenty of {x} to work with!"],
  search: ["Looking for {x} in names, cuisines and every menu…", "Checking every menu for {x}…", "Scanning names, cuisines and menus for {x}…", "Sniffing out {x} across the whole map…", "Hunting for {x}, menu by menu…"],
  found: ["Found {n} places with {x}!", "{n} places have {x}!", "Ooh, {n} spots serve {x}!", "Got {n} places with {x} on the menu!", "{n} places with {x}, nice!"],
  searchMulti: ["Looking for {x}, either one counts…", "Checking for {x}, whichever you like…", "Hunting down {x}, both count…", "Scanning every menu for {x}…"],
  foundMulti: ["Found {n} places for {x}!", "{n} spots for {x}!", "Ooh, {n} places for {x}!", "Got {n} places for {x}!"],
  food: ["Ooh, {x}! Great choice.", "{x}? Say no more!", "Yum, {x}! Let me find the best ones.", "Mmm, {x}. I'm on it!", "{x} it is! Hold that thought."],
  cheap: ["Keeping the cheap ones.", "Cheap eats only, coming up.", "Trimming it down to the budget spots.", "Pricey places, you're out!"],
  circle: ["{x}. Drawing the circle…", "{x}! Tracing your circle…", "{x}, circling it now…", "Okay, {x}. Here's your circle!"],
  noLimit: ["No limit. Keeping all of them.", "Any distance, you got it!", "No limit? I'll keep them all.", "Far and wide it is!"],
  move: ["Moving in on it…", "Zooming in…", "Closing in…", "Getting closer…"],
  price: ["{x}. Trimming the rest…", "{x}! Dropping the rest…", "Keeping {x}, trimming the others…", "{x}, got it. Cutting the rest…"],
  narrow: ["Narrowing to that…", "Okay, narrowing it down…", "Cutting down to just that…", "Almost there, narrowing…"],
  rank: ["Picking your best {n}…", "Choosing your top {n}…", "Which {n} are the best? Let me check…", "Sorting out the best {n}…", "Narrowing it to your top {n}…"],
  done5: ["Found your {n}. Every one is exactly that!", "Every place, exactly like you said!", "{n} places, every one exactly what you asked for!", "All {n} match, no maybes!", "Here are your {n}. Each one is a real match!"],
  doneN: ["That's every exact match: {n}.", "That's all of them: {n} exact matches.", "{n} exact matches, and that's everything!", "Only {n} are exactly right, and here they are!"],
  askDistance: ["How far will you go?", "How far are you willing to travel?", "Close by, or worth a drive?", "How far is too far?", "How far should I look?"],
  askPrice: ["What do you want to spend?", "What's your budget?", "How much are you feeling like spending?", "Any budget in mind?", "What's the price range?"],
  askPriceDish: ["What do you want to spend on {x}?", "What's your budget for {x}?", "How much for {x} today?", "Price range for {x}?", "How much should {x} cost you?"],
  askCuisine: ["What kind of food are you feeling?", "What cuisine sounds good?", "Which kind of food are you in the mood for?", "What flavors are you after?"],
  ack: ["Got it!", "Perfect!", "Love it!", "Nice pick!", "On it!"],
  done1: ["That's the only exact match, and here it is!", "Just one is exactly right, and here it is!", "Only one place fits exactly. Here it is!", "I found one, and it's a real match!"],
  hot: ["Ooh, spicy! Bringing the heat…", "Phew, spicy! Hot hot hot!", "Spicy?! I'm sweating already…", "You like it hot! Let's find it…", "Fire! Let me find you something that bites back."],
  none: ["I couldn't find that exactly. Try a dish (pasta, pho, tacos, ribs, ramen) or a cuisine, and I'll check names, cuisines and menus.", "Hmm, nothing exact. Try a dish like tacos, ramen or pasta, or a cuisine!", "No exact match for that. Name a dish or a cuisine and I'll check every menu."],
} as const;
export type LineKey = keyof typeof POOLS;
const last: Partial<Record<LineKey, number>> = {};
/** A random version of the line, never the same one twice in a row. `vars` fills {x}, {n}. */
export function line(key: LineKey, vars: Record<string, string | number> = {}): string {
  const pool = POOLS[key]; let i = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && i === last[key]) i = (i + 1) % pool.length;
  last[key] = i;
  const out = pool[i].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
  return out[0].toUpperCase() + out.slice(1);
}
export const LINE_POOLS = POOLS;
