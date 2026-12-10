/**
 * Forgiving-match vocabulary for feed search — pure, no database. Turns the
 * words of a query into "terms" that both the SQL candidate match
 * (`searchFeedPosts`) and the TS scorer (`feedSearchRank`) read, so the two
 * agree on what a word can match:
 *
 * - exact:   the word itself, as a substring (quality 1.0)
 * - aliases: San Diego neighborhood nicknames -> the neighborhood strings
 *            stored on `restaurants.neighborhood` (quality 1.0)
 * - stems:   the singular / plural form of the word (quality 0.9)
 * - fuzzy:   the word, matched by trigram similarity on short fields (0.6)
 */

/** Match quality per kind of hit; a word's score is tier weight x quality. */
export const MATCH_QUALITY = { exact: 1, alias: 1, stem: 0.9, fuzzy: 0.6 } as const;

/** `word_similarity` floor for a fuzzy hit (pg_trgm in SQL, `wordSimilarity` in TS). */
export const FUZZY_MIN_SIMILARITY = 0.55;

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

/** Longest key in NEIGHBORHOOD_ALIASES, in words. */
const MAX_PHRASE_WORDS = 3;

export type SearchTerm = {
  /** Substrings that count as an exact hit (the word, or the phrase). */
  exact: string[];
  /** Neighborhood targets (lowercase) when the word or phrase is a nickname. */
  aliases: string[];
  /** Singular / plural spellings of the word, other than itself. */
  stems: string[];
  /** The word to fuzzy-match, or null when it is too short, a nickname or not plain letters. */
  fuzzy: string | null;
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

/**
 * The terms of a query. `words` are already lowercased and split on
 * whitespace. A run of words that is a known nickname ("north park") becomes
 * one term; any other word is its own term.
 */
export function buildSearchTerms(words: readonly string[]): SearchTerm[] {
  const terms: SearchTerm[] = [];
  let i = 0;
  while (i < words.length) {
    let took = 0;
    for (let n = Math.min(MAX_PHRASE_WORDS, words.length - i); n >= 1; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      const targets = NEIGHBORHOOD_ALIASES[phrase];
      if (!targets) continue;
      terms.push({
        // A 2-3 letter nickname ("ob") is noise as a substring ("lobster").
        exact: phrase.length >= MIN_FORGIVING_LENGTH ? [phrase] : [],
        aliases: targets.map((t) => t.toLowerCase()),
        stems: [],
        fuzzy: null,
      });
      took = n;
      break;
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
      fuzzy:
        word.length >= MIN_FORGIVING_LENGTH && /^[\p{L}]+$/u.test(word) ? word : null,
    });
    i++;
  }
  return terms;
}
