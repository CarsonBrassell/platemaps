import { regions } from "@/data/regions";
import { milesBetween } from "@/lib/geo";
import { MARKETS, type Market } from "@/lib/market";
import { NEIGHBORHOOD_ALIASES } from "@/lib/searchAliases";

/**
 * "best burgers in pb": which part of the county someone named, and where that is.
 *
 * The names are the ones already on our restaurants, plus the nicknames feed search knows and the wider zones the map
 * uses ("downtown", "east county"). The middle of an area is worked out from the restaurants in it, so it lands where
 * the food is and there is no second list of coordinates to keep right. Client-safe: no database.
 */
export type Place = { name: string; hoods: ReadonlySet<string>; lat: number; lng: number; /** Everything this many miles from the middle, for a spot inside a city our restaurants are filed under whole ("LoDo"). */ within?: number };
type Row = { lat: number; lng: number; neighborhood?: string | null };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f.'’]/g, "").replace(/\s+/g, " ").trim();
const ZONES: Record<string, string[]> = Object.fromEntries(regions.map((r) => [norm(r.name), r.subAreas.map((s) => s.name)]));
const ZONE_WORDS: Record<string, string[]> = {
  "north county": [...(ZONES["north coastal"] ?? []), ...(ZONES["north inland"] ?? []), ...(ZONES["north county inland"] ?? [])],
  "the beach": ZONES.beaches ?? [], beach: ZONES.beaches ?? [],
};
/** What people call a spot that is not a neighborhood name of ours. Only used here, so feed search is unchanged. */
const SPOTS: Record<string, string[]> = {
  "petco park": ["East Village", "Gaslamp"], petco: ["East Village", "Gaslamp"], "convention center": ["Gaslamp", "Marina"], "seaport village": ["Marina"], seaport: ["Marina"],
  waterfront: ["Marina", "Little Italy"], embarcadero: ["Marina", "Little Italy"], airport: ["Liberty Station", "Little Italy"], "balboa park": ["Bankers Hill", "Hillcrest"], zoo: ["Bankers Hill", "Hillcrest"],
  "san diego state": ["College Area"], "san diego state university": ["College Area"], state: ["College Area"], campus: ["College Area"], college: ["College Area"], "montezuma mesa": ["College Area"],
  ucsd: ["UTC", "La Jolla"], usd: ["Linda Vista"], "torrey pines": ["La Jolla", "UTC"], "la jolla shores": ["La Jolla"], "la jolla village": ["La Jolla", "UTC"], "la jolla cove": ["La Jolla"], windansea: ["La Jolla"], "bird rock": ["La Jolla"],
  "mission bay": ["Mission Beach", "Pacific Beach", "Bay Park"], "belmont park": ["Mission Beach"], "sea world": ["Mission Beach", "Bay Park"], seaworld: ["Mission Beach", "Bay Park"], "sunset cliffs": ["Ocean Beach"], "crown point": ["Pacific Beach"],
  "fashion valley": ["Mission Valley"], "snapdragon stadium": ["Mission Valley"], snapdragon: ["Mission Valley"], miramar: ["Mira Mesa", "Kearny Mesa"], koreatown: ["Kearny Mesa"], chinatown: ["Kearny Mesa"],
  np: ["North Park"], nopa: ["North Park"], ib: ["Imperial Beach"], rb: ["Rancho Bernardo"], pq: ["Rancho Penasquitos"], penasquitos: ["Rancho Penasquitos"], cv: ["Chula Vista"], eastlake: ["Chula Vista"], "otay ranch": ["Chula Vista"],
  "harbor island": ["Liberty Station", "Point Loma"], "shelter island": ["Point Loma"], "cabrillo monument": ["Point Loma"], "point loma nazarene": ["Point Loma"], plnu: ["Point Loma"], "uss midway": ["Marina", "Little Italy"], "horton plaza": ["Gaslamp"],
  "coronado shores": ["Coronado"], "hotel del": ["Coronado"], "ferry landing": ["Coronado"], "plaza bonita": ["Bonita", "National City"], "southwestern college": ["Chula Vista"], "ocean view hills": ["Otay Mesa"], "southcrest": ["Barrio Logan", "National City"], "logan heights": ["Barrio Logan"], encanto: ["Oak Park", "Lemon Grove"],
  "grossmont center": ["La Mesa"], "grossmont college": ["El Cajon", "La Mesa"], grossmont: ["La Mesa"], "mission gorge": ["Mission Valley", "College Area"], "viejas arena": ["College Area"], "70th street": ["College Area"], "college ave": ["College Area"], montezuma: ["College Area"], "el cajon blvd": ["College Area", "Talmadge", "North Park"], "el cajon boulevard": ["College Area", "Talmadge", "North Park"], "university ave": ["North Park", "City Heights"], "university avenue": ["North Park", "City Heights"], "lafayette hotel": ["North Park", "University Heights"],
  tecolote: ["Clairemont", "Bay Park"], "clairemont mesa": ["Clairemont", "Kearny Mesa"], "moonshine beach": ["Pacific Beach"], "del mar fair": ["Del Mar"], fairgrounds: ["Del Mar", "Solana Beach"], "one paseo": ["Carmel Valley"], "miracosta": ["Oceanside"], "mira costa": ["Oceanside"], legoland: ["Carlsbad"], "safari park": ["Escondido"], csusm: ["San Marcos"], "palomar college": ["San Marcos"],
  "chicano park": ["Barrio Logan"], barrio: ["Barrio Logan"], italy: ["Little Italy"], leucadia: ["Encinitas"], "the border": ["San Ysidro"], border: ["San Ysidro"], "coronado island": ["Coronado"], "san elijo": ["San Marcos"],
};
/**
 * Denver's restaurants are filed by city ("Denver", "Aurora"), never by neighborhood, so its neighborhoods are points
 * and an area is what is near one. San Diego's names mean nothing there ("downtown" is not the Gaslamp), so the lists
 * above are never read for Denver. The first of each row is the name shown.
 */
const DENVER_SPOTS: [names: string[], lat: number, lng: number][] = [
  [["Downtown", "downtown denver", "16th street", "16th street mall", "convention center"], 39.7447, -104.9937],
  [["LoDo", "lower downtown", "union station", "larimer square", "coors field", "ball arena"], 39.7528, -104.9992],
  [["RiNo", "river north", "rino art district"], 39.7685, -104.9797], [["Five Points"], 39.7546, -104.978],
  [["Capitol Hill", "cap hill", "colfax"], 39.7335, -104.98], [["Uptown"], 39.7437, -104.979],
  [["LoHi", "highlands", "the highlands", "lower highlands", "highland"], 39.76, -105.011], [["Berkeley", "tennyson", "tennyson street"], 39.776, -105.044],
  [["Sloan's Lake", "sloans lake", "empower field"], 39.75, -105.035], [["Cherry Creek"], 39.719, -104.953], [["Baker", "south broadway", "sobo"], 39.7165, -104.989],
  [["Wash Park", "washington park"], 39.7005, -104.972], [["Platt Park", "south pearl"], 39.688, -104.98], [["University of Denver", "du campus"], 39.678, -104.962],
  [["Central Park", "stapleton"], 39.756, -104.885], [["DTC", "denver tech center", "tech center"], 39.611, -104.893], [["Red Rocks"], 39.6654, -105.2057],
];
const DENVER_REACH = 1.5;
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const LEAD = /^(?:the city of|the area of|city of|in|near|around|by|at|the|central|greater|somewhere) /;
const TAIL_DENVER = /[ ,]+(?:denver|colorado|co|city|area|neighbou?rhood|district|side)$/;
const TAIL = /[ ,]+(?:san diego county|san diego|sd|california|ca|county|city|area|neighbou?rhood|district|side|region|proper)$/;
const EVERYWHERE = new Set(["san diego", "sd", "san diego county", "san diego ca", "san diego california", "city", "the city", "county", "town", "anywhere", "everywhere", "california", "socal", "here", "me", "home", "my house", "nearby"]);

const CITY_NAME = /san diego|^sd$|california|socal/;
const EVERYWHERE_DENVER = new Set([...[...EVERYWHERE].filter((x) => !CITY_NAME.test(x)), "denver", "denver co", "denver colorado", "denver metro", "metro denver", "colorado"]);
/** "San Diego" is the whole map, not an area that is missing from it. In the Denver app, "Denver" is. */
export const isEverywhere = (said: string, market: Market = "sd") => (market === "sd" ? EVERYWHERE : EVERYWHERE_DENVER).has(norm(said).replace(/,/g, "").replace(/^(?:in|near|around) /, ""));

/** Letters that differ, up to 2. "hilcrest", "encintas", "pacfic beach". */
function offBy(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let k = 1; k <= b.length; k++) next[k] = Math.min(row[k] + 1, next[k - 1] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

type Names = { name: string; hoods: readonly string[]; at?: { lat: number; lng: number } };
const title = (s: string) => s.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());

/** One exact name: ours, a nickname, a landmark or a zone. */
function named(key: string, own: ReadonlyMap<string, string>): Names | null {
  const mine = own.get(key), alias = NEIGHBORHOOD_ALIASES[key], zone = ZONE_WORDS[key] ?? ZONES[key];
  if (alias) return { name: key === "downtown" ? "Downtown" : alias[0], hoods: alias };
  if (mine) return { name: mine, hoods: [mine] };
  if (zone?.length) return { name: key.endsWith("beach") || key === "beaches" ? "the beaches" : title(key), hoods: zone };
  if (SPOTS[key]) return { name: SPOTS[key][0], hoods: SPOTS[key] };
  // A real neighborhood none of our restaurants is filed under (Del Cerro): whatever is around it.
  const sub = regions.flatMap((r) => r.subAreas).find((a) => norm(a.name) === key);
  return sub ? { name: sub.name, hoods: [], at: { lat: sub.lat, lng: sub.lng } } : null;
}

function lookUp(said: string, own: ReadonlyMap<string, string>): Names | null {
  // As they said it, then with the extra words taken off one at a time: "downtown san diego", "the gaslamp area", "la jolla, ca".
  const tries: string[] = []; let key = norm(said).replace(/,/g, " ").replace(/\s+/g, " ").trim();
  while (key && !tries.includes(key)) { tries.push(key); key = LEAD.test(key) ? key.replace(LEAD, "") : key.replace(TAIL, ""); }
  for (const k of tries) { const n = named(k, own); if (n) return n; }
  const bare = tries[tries.length - 1] ?? "";
  if (/^downtown /.test(bare)) { const n = named(bare.slice(9), own); if (n) return n; } // "downtown la jolla"
  if (bare.length < 6) return null; // too short to guess at a typo
  const all = [...own.keys(), ...Object.keys(NEIGHBORHOOD_ALIASES), ...Object.keys(ZONES), ...Object.keys(ZONE_WORDS), ...Object.keys(SPOTS)].filter((k) => k.length >= 6);
  const close = all.map((k) => ({ k, d: offBy(bare, k) })).filter((x) => x.d <= (bare.length >= 9 ? 2 : 1)).sort((a, b) => a.d - b.d)[0];
  return close ? named(close.k, own) : null;
}

/** `said` in Denver: a neighborhood by its point, or one of the cities around it. */
function denverPlace(said: string, rows: readonly Row[]): Place | null {
  const tries: string[] = []; let key = norm(said).replace(/,/g, " ").replace(/\s+/g, " ").trim();
  while (key && !tries.includes(key)) { tries.push(key); key = LEAD.test(key) ? key.replace(LEAD, "") : key.replace(TAIL_DENVER, ""); }
  for (const k of tries) {
    const spot = DENVER_SPOTS.find(([names]) => names.some((n) => norm(n) === k));
    if (spot) return { name: spot[0][0], hoods: new Set(), lat: spot[1], lng: spot[2], within: DENVER_REACH };
    // The same city is filed as "Aurora" and "AURORA".
    const here = rows.filter((r) => r.neighborhood && norm(r.neighborhood) === k && Number.isFinite(r.lat) && Number.isFinite(r.lng));
    if (here.length) return { name: title(k), hoods: new Set(here.map((r) => r.neighborhood!)), lat: mid(here.map((r) => r.lat)), lng: mid(here.map((r) => r.lng)) };
  }
  return null;
}

/** Whether a restaurant is in the area. */
export const inPlace = (place: Place, r: Row) => (place.within != null ? milesBetween(place, r) <= place.within : place.hoods.has(r.neighborhood ?? ""));

/** The area called `said`, or null when it is not somewhere we have restaurants. Two areas ("north park or hillcrest") are searched together. */
export function findPlace(said: string, rows: readonly Row[], market: Market = "sd"): Place | null {
  if (market === "denver") return denverPlace(said, rows);
  const own = new Map(rows.flatMap((r) => (r.neighborhood ? [[norm(r.neighborhood), r.neighborhood] as const] : [])));
  const whole = lookUp(said, own);
  const found = whole ? [whole] : said.split(/\s*(?:,|\/|&|\bor\b|\band\b)\s*/i).filter(Boolean).flatMap((p) => lookUp(p, own) ?? []);
  if (!found.length) return null;
  const hoods = new Set(found.flatMap((f) => f.hoods));
  for (const f of found) if (f.at) for (const r of rows) if (r.neighborhood && Number.isFinite(r.lat) && milesBetween(f.at, r) <= 2) hoods.add(r.neighborhood);
  const here = rows.filter((r) => r.neighborhood && hoods.has(r.neighborhood) && Number.isFinite(r.lat) && Number.isFinite(r.lng));
  if (!here.length) return null;
  const at = found.length === 1 ? found[0].at : undefined;
  const lat = at?.lat ?? mid(here.map((r) => r.lat)), lng = at?.lng ?? mid(here.map((r) => r.lng));
  if (milesBetween({ lat, lng }, MARKETS.sd.center) > 75) return null; // Lake Havasu's restaurants are in the same table
  return { name: [...new Set(found.map((f) => f.name))].join(" and "), hoods, lat, lng };
}

/** Landmark words that also mean something else in a sentence, so only Haiku may pick them. */
const LOOSE = new Set(["state", "campus", "college", "zoo", "italy", "border", "petco", "np", "cv", "waterfront"]);
/** Neighborhoods that are also a person, a word or a mountain. */
const ALSO_WORDS = new Set(["julian", "marina", "campo", "alpine", "vista", "pala", "downtown", "bonita"]);

/** An area written in the sentence that Haiku left out ("we're at coronado shores, takeout?"). Not one they are leaving or ruling out. */
export function missedPlace(text: string, rows: readonly Row[], market: Market = "sd"): Place | null {
  const hit = placeInText(text, rows, market); if (!hit) return null;
  const t = norm(text), at = [...(market === "sd" ? [...Object.keys(NEIGHBORHOOD_ALIASES), ...Object.keys(ZONES), ...Object.keys(SPOTS)] : DENVER_SPOTS.flatMap(([names]) => names)), ...hit.place.hoods].map(norm).filter((k) => k.length > 2 && !ALSO_WORDS.has(k)).sort((a, b) => b.length - a.length).find((k) => new RegExp(`\\b${k.replace(/[^a-z0-9 ]/g, "\\$&")}\\b`).test(t));
  return at && !new RegExp(`\\b(?:not|from|leaving|left|except|outside|besides|anywhere but|tired of) (?:in |the )?${at.replace(/[^a-z0-9 ]/g, "\\$&")}`).test(t) ? hit.place : null;
}

/** The same without Haiku: the longest area name written in the sentence, and the sentence with it taken out. */
export function placeInText(text: string, rows: readonly Row[], market: Market = "sd"): { place: Place; rest: string } | null {
  const known = [...(market === "sd" ? [...Object.keys(NEIGHBORHOOD_ALIASES), ...Object.keys(ZONES), ...Object.keys(SPOTS).filter((k) => !LOOSE.has(k)), "north county"] : DENVER_SPOTS.flatMap(([names]) => names.map(norm))), ...new Set(rows.flatMap((r) => (r.neighborhood ? [norm(r.neighborhood)] : [])))].filter((k) => !(market === "denver" && k === "denver")).sort((a, b) => b.length - a.length);
  for (const k of known) {
    // "pb&j" is a sandwich, not Pacific Beach.
    const m = new RegExp(`(?:\\b(?:in|near|around|at|by)\\s+)?\\b${k.replace(/[^a-z0-9 ]/g, "\\$&")}\\b(?!\\s*(?:&|and|n)\\s*j\\b)`, "i").exec(text);
    const place = m && findPlace(k, rows, market);
    if (m && place) return { place, rest: `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim() };
  }
  return null;
}
