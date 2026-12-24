/**
 * Ask Platey's spending, in one place so the parse route, the pick route and the cost guard agree.
 *
 * One unit is one question, rounded up to $0.0005. Real prices (Claude Haiku 5.5, $0.10 per million input tokens and
 * $0.50 per million output, prompts under 100K tokens; the newer tokenizer makes text about 30% more tokens):
 *   parse: about 3,100 tokens in + 250 out = $0.00044 -> 1 unit (estimated from the prompt's length, not yet measured on a real bill)
 *   pick:  about 700 tokens in + 150 out  = $0.00015 -> 1 unit
 * A plain dish ("tacos") costs nothing: no parse, no pick.
 *
 * So the default ceiling is 900 questions a day (the same number as before), at most about $0.45 a day.
 */
export const UNIT_DOLLARS = 0.0005;
export const PARSE_UNITS = 1;
export const PICK_UNITS = 1;
export const DAILY_LIMIT = Math.max(1, Math.min(4500, Number(process.env.PLATELY_DAILY_LIMIT) || 900));
export const HOURLY_LIMIT = Math.max(1, Math.ceil(DAILY_LIMIT / 6));
export const STARTER_POOL = Math.max(1, Math.round(DAILY_LIMIT / 10));
export const dollars = (units: number) => units * UNIT_DOLLARS;
