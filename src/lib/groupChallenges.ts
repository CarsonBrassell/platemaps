/**
 * Group Challenges: the shapes that cross the wire.
 *
 * Client-safe (no server imports). The card catalog and decks live in
 * lib/challengeDeck.ts; the scoring in lib/groups.ts reads them.
 */
import type { SlotView, ThemeId } from "@/lib/challengeDeck";

/** Points for a scoring post, and how many a person can score per Los Angeles day. */
export const POST_POINTS = 5;
export const MAX_SCORING_POSTS_PER_DAY = 3;

export { TIERS, TIER_POINTS, TIER_LABEL, THEMES, SKIPS_PER_ROUND, isTheme, isTier } from "@/lib/challengeDeck";
export type { Tier, ThemeId, SlotView } from "@/lib/challengeDeck";

export const LENGTHS = [
  { days: 7, label: "1 wk" },
  { days: 14, label: "2 wk" },
  { days: 21, label: "3 wk" },
  { days: 28, label: "4 wk" },
] as const;

/** Lengths a new group may pick. Older groups may still hold 30 (the retired "1 month"); they keep working. */
export const DEFAULT_LENGTH_DAYS = 7;
export const isLengthDays = (n: number) => LENGTHS.some((l) => l.days === n);

export type StakeKind = "chip_in" | "loser_buys" | "winner_picks" | "custom" | "none";

export const STAKES: readonly { kind: StakeKind; label: string }[] = [
  { kind: "loser_buys", label: "Loser buys the winner dinner" },
  { kind: "chip_in", label: "Everyone chips in for the winner's dinner" },
  { kind: "winner_picks", label: "Winner picks the spot" },
  { kind: "custom", label: "Custom" },
  { kind: "none", label: "None" },
];

export function stakeLine(kind: string, text?: string | null): string | null {
  if (kind === "custom") return text?.trim() || null;
  if (kind === "none") return null;
  return STAKES.find((s) => s.kind === kind)?.label ?? null;
}

/** Join links look like /m/groups/join/<code>; the code is made on the client. */
export const INVITE_CODE_RE = /^[a-z0-9]{8,24}$/;

export type GroupMemberView = {
  id: string;
  name: string;
  avatarUrl?: string;
  /** Total round points: posts plus challenge bonuses. */
  points: number;
  postPoints: number;
  bonusPoints: number;
  /** Cards completed this round. */
  done: number;
  /** Easy, Medium, Hard. */
  slots: SlotView[];
  skipsLeft: number;
  posts: number;
  wins: number;
};

export type GroupRecap = {
  topSpots: { id: string; name: string }[];
  mostChallenges: { id: string; name: string; done: number } | null;
  posts: number;
  newToGroupSpots: number;
};

/** One post a member made this round, with what it earned in the challenge. */
export type GroupFeedPost = {
  id: string;
  userId: string;
  name: string;
  avatarUrl?: string;
  createdAt: string;
  dish: string | null;
  /** The menu line the dish name matches, when one does. */
  dishId?: string;
  restaurantId: string;
  restaurant: string;
  neighborhood: string | null;
  cuisine: string | null;
  photoUrl?: string;
  /** Points the post itself scored; 0 means it was over the daily cap. */
  points: number;
  /** Challenge bonuses this post completed. */
  bonuses: { key: string; label: string; bonus: number }[];
};

export type GroupView = {
  id: string;
  name: string;
  isLeader: boolean;
  leaderId: string;
  round: number;
  startedAt: string;
  endsAt: string;
  lengthDays: number;
  /** "live" until endsAt passes, then "over"; "ended" once the leader ends the group. */
  state: "lobby" | "live" | "over" | "ended";
  theme: ThemeId;
  stake: { kind: StakeKind; text: string | null; line: string | null };
  inviteCode: string;
  members: GroupMemberView[];
  /** Invited, not yet accepted. Sent to the leader only; empty for everyone else. */
  pending: { id: string; name: string; avatarUrl?: string }[];
  /** Leader only: who becomes leader if the leader leaves (longest-standing joined member). Null when nobody else is joined. */
  nextLeaderName?: string | null;
  /** Over only. */
  winnerId?: string;
  recap?: GroupRecap;
  /** Present only on `?tab=feed`: this round's posts, newest first. */
  feed?: GroupFeedPost[];
  /** The server's clock, so the countdown does not trust the phone's. */
  now: string;
};

export type GroupListItem = {
  id: string;
  name: string;
  state: "lobby" | "live" | "over";
  endsAt: string;
  round: number;
  members: { id: string; name: string; avatarUrl?: string }[];
  stakeLine: string | null;
  yourRank: number | null;
  yourPoints: number;
  yourDone: number;
  /** Chat unread count and latest line; filled in by the route. */
  chat?: ChatSummary;
};

export type GroupInvite = { id: string; name: string; invitedBy: string };

/* ---------------- Group chat ---------------- */

export const MAX_CHAT_CHARS = 500;
/** The optional line that rides along with a suggested spot. */
export const MAX_SPOT_NOTE_CHARS = 200;

export type ChatPerson = { id: string; name: string; avatarUrl?: string };

export type ChatSpot = {
  restaurantId: string;
  name: string;
  cuisine: string | null;
  neighborhood: string | null;
  lat: number | null;
  lng: number | null;
  photoUrl?: string;
  /** Set when the spot was sent as a dish: the card leads with the dish, then the restaurant. */
  dish?: { id: string; name: string };
  /** Everyone who tapped I'm in, oldest first. */
  ins: ChatPerson[];
  youIn: boolean;
};

export type ChatMessage = {
  id: string;
  kind: "text" | "spot";
  userId: string;
  name: string;
  avatarUrl?: string;
  /** The text, or a spot's optional note. */
  body: string;
  createdAt: string;
  mine: boolean;
  spot?: ChatSpot;
};

/** A game line mixed into the chat by time. Computed on read, never stored. */
export type ChatEvent = {
  id: string;
  at: string;
  /** Whose line it is, when it starts with a person's name (the chat links that first word to their profile). */
  userId?: string;
  /** Plain lead-in ("Maya finished"). */
  lead: string;
  /** The highlighted part ("New cuisine · +15"). May be empty. */
  em: string;
};

export type ChatResponse = {
  messages: ChatMessage[];
  /** Present on the first load and every so often after, not on every poll. */
  events?: ChatEvent[];
  /** Unread count as it stood before this read marked the chat read. */
  unread: number;
  now: string;
};

/** What the Friends card says about a group's chat. */
export type ChatSummary = {
  unread: number;
  latest: { name: string; text: string; spot: boolean } | null;
};
