/**
 * Who gets the dish-level picks in Your taste while they are being tried out.
 *
 * The feature ships to production but is live for the accounts listed here and
 * nobody else. Everyone else, signed in or out, gets exactly what the site did
 * before it existed: the same answers on the wire, the same markup, the same
 * cards. Nothing about the gate is a setting or a flag a visitor could flip;
 * it is the session's own user id, read on the server.
 *
 * Both halves read from here. The server asks `isForMeUser` before it does any
 * dish-pick work (app/api/account/taste/route.ts), and puts `forMe: true`
 * on the account JSON only for these ids (lib/account.ts), which is what the
 * client's `useForMeAccess` reads. Removing the gate for everyone is deleting
 * that field and the checks that read it.
 */
export const FOR_ME_USER_IDS: ReadonlySet<string> = new Set([
  /* Calvin Lensink */
  "940561ca-05c8-4010-b8a9-f397235378b9",
  /* Carson Brassell */
  "0c39f913-fa39-4fdf-b2d6-486c027cebdc",
  /* Ellie Felber. Added 2026-11-22 for the flavor wheel on the phone profile
     (lib/flavorWheelSnapshots.ts); being on this list gives her the dish picks too. */
  "cc8b9144-dfdd-4a6a-bffb-22babf7ea1a0",
  /* Eberhard Julius (@eberhardjulius). Added 2026-11-24 for the flavor profile; like Ellie, the list gives him the dish picks too. */
  "df7e2a7a-733b-4f07-996c-0a8429a4d0dd",
  /* Joaquin Pinedo (@Joaquin23). Added 2026-11-24 for the flavor profile on Calvin's go; the list gives him the dish picks too. */
  "55588429-b166-414b-8cea-c5ee2b019164",
]);

/**
 * Whether the account with this id gets the dish picks. Signed out is never.
 *
 * Everyone, since 2026-12-16 (Calvin): the list above was the trial and is kept
 * as the record of who had it first. The two narrower lists below (the Discover
 * buttons and the 40-axis fit) are still Calvin only.
 */
export function isForMeUser(id?: string | null): boolean {
  return typeof id === "string" && id.length > 0;
}

/**
 * Who gets the For me and Nearby buttons on Discover (lib/discoverModes.ts)
 * in place of the Your taste row. A narrower list than the one above, and an
 * id only counts when it is on that one too: the buttons show the same dish
 * picks, laid out as the grid. Everyone else on the list above keeps the row.
 */
export const DISCOVER_MODES_USER_IDS: ReadonlySet<string> = new Set([
  /* Calvin Lensink */
  "940561ca-05c8-4010-b8a9-f397235378b9",
]);

/** Whether the account with this id gets the Discover buttons. Signed out is never. */
export function isDiscoverModesUser(id?: string | null): boolean {
  return isForMeUser(id) && DISCOVER_MODES_USER_IDS.has(id as string);
}

/**
 * Who gets the 40-axis flavor fit (lib/flavor40.ts) blended into their For me picks. Calvin only: Carson and
 * everyone else keep today's ranking byte for byte. An id only counts when it is on the For me list too.
 */
export const FLAVOR40_USER_IDS: ReadonlySet<string> = new Set([
  /* Calvin Lensink */
  "940561ca-05c8-4010-b8a9-f397235378b9",
]);

/** Whether the account with this id gets the 40-axis fit. Signed out is never. */
export function isFlavor40User(id?: string | null): boolean {
  return isForMeUser(id) && FLAVOR40_USER_IDS.has(id as string);
}

/**
 * Who gets the new phone profile (2026-11-24): name and photo on the Plate
 * Points card, the flavor wheel and eater type inside it, Try next as cards.
 * Calvin, Carson, Ellie, Julius and Joaquin; everyone else keeps the previous profile.
 */
export const PROFILE_V2_USER_IDS: ReadonlySet<string> = new Set([
  /* Calvin Lensink */
  "940561ca-05c8-4010-b8a9-f397235378b9",
  /* Carson Brassell, Ellie Felber, Eberhard Julius: opened 2026-11-24 on Calvin's go. */
  "0c39f913-fa39-4fdf-b2d6-486c027cebdc",
  "cc8b9144-dfdd-4a6a-bffb-22babf7ea1a0",
  "df7e2a7a-733b-4f07-996c-0a8429a4d0dd",
  /* Joaquin Pinedo: opened 2026-11-24 on Calvin's go. */
  "55588429-b166-414b-8cea-c5ee2b019164",
]);

/**
 * Whether the account with this id gets the new phone profile. Signed out is
 * never.
 *
 * Everyone, since 2026-11-29 (Calvin): the list above was the trial and is
 * kept only as the record of who had it first. The flavor wheel itself is
 * still per-person snapshots (lib/flavorWheelSnapshots.ts), so opening the
 * layout does not give anyone a wheel they did not already have.
 */
export function isProfileV2User(id?: string | null): boolean {
  return typeof id === "string" && id.length > 0;
}

/**
 * Who gets the weekly friends board and the leaderboard bubble (lib/leaderboardNudge.ts,
 * components/LeaderboardBubble.tsx): the This week / All time switch on the Friends
 * board, the Friends-tab speech bubble, and the endpoint behind both
 * (app/api/friends/weekly). Calvin only, the same one-account mechanism as the
 * Discover buttons above; widening it is adding an id here.
 */
export const LEADERBOARD_NUDGE_USER_IDS: ReadonlySet<string> = new Set([
  /* Calvin Lensink */
  "940561ca-05c8-4010-b8a9-f397235378b9",
]);

/**
 * Whether the account with this id gets the weekly board and bubble. Signed out is never.
 *
 * Everyone, since 2026-12-16 (Calvin). Group challenges read this same gate
 * (lib/groups.ts), so they opened with it. The list above is the record of the trial.
 */
export function isLeaderboardNudgeUser(id?: string | null): boolean {
  return typeof id === "string" && id.length > 0;
}

/**
 * Who gets the glass bars on the phone app (phone.css, "Glass bars"): the see-through
 * tab bar on every screen, and on Feed the bubble hanging from the top edge with
 * New / Trending as its own bubble under it. Calvin only while it is tried on a
 * real phone (2026-12-21); everyone else keeps the tan bar and the cream header.
 */
export const GLASS_BARS_USER_IDS: ReadonlySet<string> = new Set([
  /* Calvin Lensink */
  "940561ca-05c8-4010-b8a9-f397235378b9",
]);

/** Whether the account with this id gets the glass bars. Signed out is never. */
export function isGlassBarsUser(id?: string | null): boolean {
  return typeof id === "string" && GLASS_BARS_USER_IDS.has(id);
}

/**
 * Who sees the Invite card on Friends (components/ReferralCard.tsx) and gets an
 * answer from GET /api/referrals. Calvin only. The gate is display-only: the
 * pm_ref cookie capture, the referral rows and the 15-point award work for
 * every account, so an invite that lands is paid whoever sent it.
 */
export const REFERRAL_USER_IDS: ReadonlySet<string> = new Set([
  /* Calvin Lensink */
  "940561ca-05c8-4010-b8a9-f397235378b9",
]);

/** Whether the account with this id sees the Invite card. Signed out is never. Everyone, since 2026-12-16 (Calvin). */
export function isReferralUser(id?: string | null): boolean {
  return typeof id === "string" && id.length > 0;
}
