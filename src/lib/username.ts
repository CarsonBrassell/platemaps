import {
  BLOCKED_MESSAGE,
  RESERVED_USERNAME_MESSAGE,
  isReservedUsername,
  moderateText,
  moderateUsername,
} from "@/lib/moderation";
import { DISPLAY_NAME_MAX, USERNAME_PATTERN, USERNAME_RULE_MESSAGE } from "@/lib/usernameShape";

/**
 * The rule for a username being chosen for a NEW account or a rename
 * (Instagram's model: `users.name` is the unique @username, and a separate
 * `display_name` is the free-form Name). Existing names are never rewritten, so
 * an old mixed-case handle keeps working everywhere except a rename.
 *
 * One copy, imported by signup, the Apple / Google finish route, the rename
 * route and the availability check, so the four cannot drift.
 *
 * Uniqueness is not here: that is a database question and the caller asks it.
 */
export { USERNAME_PATTERN, USERNAME_RULE_MESSAGE, DISPLAY_NAME_MAX };

/** Null when the name may be used, otherwise the answer to send. */
export function checkNewUsername(name: unknown): { error: string; status: number } | null {
  if (typeof name !== "string" || !USERNAME_PATTERN.test(name)) {
    return { error: USERNAME_RULE_MESSAGE, status: 400 };
  }

  /* Same stricter tier as a rename — a handle chosen at signup is the one
     everybody sees. See moderateUsername. */
  if (moderateUsername(name).action === "block") {
    return { error: BLOCKED_MESSAGE, status: 422 };
  }

  if (isReservedUsername(name)) {
    return { error: RESERVED_USERNAME_MESSAGE, status: 422 };
  }

  return null;
}

/** The Name shown on a profile: 1-50 characters once trimmed, ordinary text rules. */
export function checkDisplayName(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string; status: number } {
  const value = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (value.length < 1 || value.length > DISPLAY_NAME_MAX) {
    return { ok: false, error: `Enter your name, up to ${DISPLAY_NAME_MAX} characters.`, status: 400 };
  }
  if (/[\u0000-\u001f\u007f<>]/.test(value)) {
    return { ok: false, error: "That name has characters we can't use.", status: 400 };
  }
  if (moderateText(value).action === "block") {
    return { ok: false, error: "That name isn't allowed on PlateMaps. Edit it and try again.", status: 422 };
  }
  return { ok: true, value };
}
