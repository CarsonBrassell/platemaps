/**
 * Ask Plately's spending, in one place so the parse route, the pick route and the cost guard agree.
 *
 * One unit is $0.00005 (a twentieth of a cent). Real prices (Claude Haiku 5.5, $0.10 per million input tokens and
 * $0.50 per million output, prompts under 100K tokens; the newer tokenizer makes text about 30% more tokens):
 *   parse: about 560 tokens in + 70 out = $0.00009  -> 2 units
 *   pick:  about 700 tokens in + 150 out = $0.00015 -> 4 units (it was 1,100 in / 220 out = $0.00022 before the list was trimmed)
 * A question the built-in parser already understands costs nothing: no parse, no pick.
 *
 * The daily ceiling is the same dollars it always was: 1,000 parse calls at the real price, about $0.09 a day.
 */
export const UNIT_DOLLARS = 0.00005;
export const PARSE_UNITS = 2;
export const PICK_UNITS = 4;
export const DAILY_LIMIT = Math.max(1, Math.min(9000, Number(process.env.PLATELY_DAILY_LIMIT) || 1800));
export const HOURLY_LIMIT = Math.max(1, Math.ceil(DAILY_LIMIT / 6));
export const STARTER_POOL = Math.max(1, Math.round(DAILY_LIMIT / 10));
export const dollars = (units: number) => units * UNIT_DOLLARS;
