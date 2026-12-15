/**
 * The client-safe half of the username rule: the shape and the slugging, with
 * no moderation lists attached (those are server-only, in lib/username.ts, and
 * must not ship in the browser bundle). Everything here is advisory in the UI;
 * the server checks again.
 */
export const USERNAME_MAX = 30;
export const USERNAME_PATTERN = /^[a-z0-9._]{3,30}$/;
export const USERNAME_RULE_MESSAGE =
  "Username must be 3-30 characters: lowercase letters, numbers, periods and underscores.";
export const DISPLAY_NAME_MAX = 50;

/** A username-shaped slug from free text: lowercase, a-z 0-9 . _ only. */
export function slugUsername(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, "")
    .slice(0, USERNAME_MAX);
}

/** Up to four username ideas from a Name, valid by shape, most natural first. */
export function suggestUsernames(name: string): string[] {
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return [];
  // A stable two-digit tail from the name itself, so the chip does not
  // reshuffle on every render.
  let h = 0;
  for (const ch of words.join("")) h = (h * 31 + ch.charCodeAt(0)) % 89;
  const tail = String(10 + h);
  const out = [
    words.join(""),
    words.join("."),
    `${words[0]}eats`,
    `${words.join("_")}${tail}`,
  ].map(slugUsername);
  return [...new Set(out)].filter((u) => USERNAME_PATTERN.test(u));
}
