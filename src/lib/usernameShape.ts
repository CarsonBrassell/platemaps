/**
 * The client-safe half of the username rule: the shape and the slugging, with
 * no moderation lists attached (those are server-only, in lib/username.ts, and
 * must not ship in the browser bundle). Everything here is advisory in the UI;
 * the server checks again.
 */
export const USERNAME_MAX = 30;
/* Anything goes except spaces, @ (it would break @mentions), emoji and
   invisible/control characters. Counted in code points (the u flag), so an
   accented letter is one character. Uniqueness is case-insensitive in the
   database (idx_users_name_unique on lower(name)). */
const BANNED = String.raw`\s@\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Extended_Pictographic}\p{Emoji_Modifier}\u20E3\uFE0E\uFE0F`;
export const USERNAME_PATTERN = new RegExp(`^[^${BANNED}]{3,30}$`, "u");
export const USERNAME_RULE_MESSAGE =
  "Username must be 3-30 characters, with no spaces, @ or emoji.";
export const DISPLAY_NAME_MAX = 50;

const BANNED_ALL = new RegExp(`[${BANNED}]`, "gu");

/** Free text with the characters a username can't hold removed. Case is kept. */
export function slugUsername(text: string): string {
  return Array.from(text.replace(BANNED_ALL, "")).slice(0, USERNAME_MAX).join("");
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
