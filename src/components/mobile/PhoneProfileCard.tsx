import Link from "next/link";
import { CameraIcon, SettingsIcon } from "@/components/icons";
import { FlavorConstellation } from "@/components/mobile/FlavorConstellation";
import { PhoneProfileFriendButton } from "@/components/mobile/PhoneProfileFriendButton";
import { PhoneProfileMenu } from "@/components/mobile/PhoneProfileMenu";
import { ProfileRingArc } from "@/components/ProfileRingArc";
import { RankInsignia } from "@/components/RankInsignia";
import { RankLadderButton } from "@/components/RankLadderButton";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { initials } from "@/lib/format";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";
import { formatPoints } from "@/lib/points";
import { RANKS, rankFor } from "@/lib/ranks";

/**
 * The card at the top of a public profile on the phone (Calvin, 2026-11-28).
 *
 * One circle instead of two. The rank progress ring that used to hold the
 * crest (`RankRing`) holds the person's photo, and the crest rides on the ring
 * as a badge. The ringed photo stands half above the card on the cream, so the
 * card itself is only words: the name, the rank and the points side by side,
 * and Add friend. The three dots in the corner are
 * `PhoneProfileMenu`.
 *
 * Under a rule inside the same card: `personality`, the name of their flavor
 * personality, and `wheel`, their flavor wheel, each when they have one. The caller decides what goes in it; see the note on
 * `publicWheel` in `/m/u/[id]`.
 *
 * The ring fills from this rank's threshold toward the next and is full at
 * the top rank, the same arithmetic as `RankRing` and `PhoneFeedAuthorAvatar`.
 */

/**
 * Why someone is the type they are, for a visitor.
 *
 * The readings in lib/eaterType.ts are written to the owner ("Your hunger for
 * heat..."), which is right on their own tab and wrong on a page about
 * someone else. These say the same things in the third person, keyed by the
 * type's `key`. If a type is added there, add its line here; a missing key
 * just leaves the row without a reading.
 */
const WHY: Record<string, string> = {
  enthusiast:
    "They go wherever the good stuff is and rarely the same place twice. They chase joy, and life's too short for a boring plate.",
  nurturer: "They eat the way they love: warm, generous, no pretense. People feel at home around them.",
  investigator:
    "They order the thing nobody else at the table will, because they're curious to the core. They want to know how things work, then master them.",
  devotee:
    "They know their fire and they keep it lit. Steady, easy company, and they know quality the second they taste it.",
  individualist:
    "They hunt bright plates in places most people walk past. They see the world a little differently, and would rather be original than safe.",
  purist: "Clean flavors done right, every time. They hold themselves to high standards and actually live by them.",
  challenger:
    "They go straight for the heat and the flame. They go after intensity and never back down from it.",
  loyalist:
    "Deep, savory, familiar: they value what's real and lasting, and the people they trust can always count on them.",
};

/* A 136px box around a 108px photo. */
const R = 62;
/** How much of the ringed photo stands above the card, in px: half of it. */
const PROUD = 68;

export function PhoneProfileCard({
  profile,
  wheel,
  personality,
  settingsHref,
  own = !!settingsHref,
  why,
  onChangePhoto,
  photoBusy,
}: {
  profile: { id: string; name: string; displayName?: string; avatarUrl?: string; points: number };
  /** Your own profile (Calvin, 2026-12-14: same card as everyone else's): a
   *  settings button takes the menu's corner, and there is no Add friend. */
  settingsHref?: string;
  /** Your own profile when something above the card already holds Settings
   *  (PhoneProfileBar): neither the gear nor the menu is drawn. */
  own?: boolean;
  /** The personality reading, when the caller has its own (the owner's
   *  second-person `read`); otherwise the third-person line below. */
  why?: string;
  /** Your own profile: tapping the photo picks a new one (camera chip on it). */
  onChangePhoto?: () => void;
  photoBusy?: boolean;
  wheel: FlavorWheel | null;
  /** Their flavor personality (lib/eaterType.ts), when they have one. */
  personality: { key: string; name: string } | null;
}) {
  const points = Math.max(0, profile.points);
  const rank = rankFor(points);
  const next = RANKS[RANKS.findIndex((r) => r.key === rank.key) + 1] ?? null;
  const hasWheel = !!wheel && wheel.wheel.length > 0;
  const topFlavors = hasWheel
    ? wheel.wheel
        .filter(([, score]) => score > 0)
        .slice(0, 3)
        .map(([n]) => n)
    : [];
  const frac = next ? Math.min(1, (points - rank.minPoints) / (next.minPoints - rank.minPoints)) : 1;

  return (
    /* The top margin is the half of the photo standing above the card, plus a
       little air: nothing sits over the card.

       `flow-root` is load-bearing. Without it the photo's negative top margin
       collapses into this margin (the card has no top padding to stop it), the
       two cancel, and the photo lands inside the card instead of on its edge.
       That shipped to a preview once. */
    <section
      aria-label={`${profile.name}. ${rank.title}, ${formatPoints(points)} Plate Points.`}
      className="relative mx-4 flow-root rounded-[28px] bg-white px-5 pb-5 text-center"
      style={{ marginTop: PROUD + 8 }}
    >
      {settingsHref ? (
        <Link
          href={settingsHref}
          aria-label="Settings"
          className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full text-pm-grey-text transition-colors hover:bg-pm-grey-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pm-orange"
        >
          <SettingsIcon className="h-5 w-5" />
        </Link>
      ) : own ? null : (
        <PhoneProfileMenu userId={profile.id} name={profile.name} />
      )}

      {/* The disc behind the ring is the page's cream, so the ring reads as
          cut into the card's edge rather than laid over it. */}
      <div
        className="relative mx-auto h-[136px] w-[136px] rounded-full bg-[#F7F4EC]"
        style={{ marginTop: -PROUD }}
      >
        <ProfileRingArc size={136} r={R} frac={frac} animateIn />
        {onChangePhoto ? (
          <button
            type="button"
            onClick={onChangePhoto}
            disabled={photoBusy}
            aria-label="Change profile photo"
            className="absolute inset-0 rounded-full transition-transform active:scale-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
          >
          {profile.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.avatarUrl}
              alt=""
              className="absolute left-1/2 top-1/2 h-[108px] w-[108px] -translate-x-1/2 -translate-y-1/2 rounded-full object-cover"
            />
          ) : (
            <div className="absolute left-1/2 top-1/2 flex h-[108px] w-[108px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-pm-grey-tint font-mono text-3xl font-medium text-pm-grey-text">
              {initials(profile.name)}
            </div>
          )}
            <span className="absolute left-[14px] bottom-[14px] flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-pm-orange text-[#F7F4EC]">
              <CameraIcon className="h-3.5 w-3.5" />
            </span>
          </button>
        ) : (
          <>
        {profile.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.avatarUrl}
            alt=""
            className="absolute left-1/2 top-1/2 h-[108px] w-[108px] -translate-x-1/2 -translate-y-1/2 rounded-full object-cover"
          />
        ) : (
          <div className="absolute left-1/2 top-1/2 flex h-[108px] w-[108px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-pm-grey-tint font-mono text-3xl font-medium text-pm-grey-text">
            {initials(profile.name)}
          </div>
        )}
          </>
        )}
        {/* Tapping the crest opens every rank (RankLadderModal). */}
        <RankLadderButton
          points={points}
          name={profile.name}
          rankTitle={rank.title}
          className="absolute -bottom-2 -right-0.5 flex h-[60px] w-[60px] items-center justify-center rounded-full [&_.crest-star_path]:[paint-order:stroke] [&_.crest-star_path]:[stroke-linejoin:round] [&_.crest-star_path]:[stroke-width:3px] [&_.crest-star_path]:[vector-effect:non-scaling-stroke] [&_.crest-star_path]:stroke-white"
        >
          {/* The art fills about half of its own 100x100 grid (the plate is 46
              wide), so it is drawn larger than its box and left to overflow
              the empty margin. There is no white disc behind it. The star
              alone gets a plain white outline (a stroke painted under its
              fill, set from the wrapper), so it reads on the photo. */}
          <RankInsignia rank={rank.key} size={74} className="shrink-0" />
        </RankLadderButton>
      </div>

      <h1 className="font-display mt-4 flex max-w-full items-center justify-center gap-1.5 text-[24px] font-semibold leading-tight tracking-tight text-zinc-900">
        <span className="truncate">{profile.displayName ?? profile.name}</span>
        <VerifiedBadge userId={profile.id} />
      </h1>
      <p className="mt-0.5 truncate font-mono text-sm text-pm-grey-text">@{profile.name}</p>

      {/* Rank and Plate Points side by side at equal weight, a hairline
          between them (Calvin, 2026-11-28). They used to share one small line
          with the distance to the next title under it; the points were easy
          to miss, and how far someone else is from their next rank is the
          owner's business, so that line is gone from this card.

          Points are the one number a profile prints. There is deliberately no
          friend or follower total beside it. */}
      <div className="mx-auto mt-4 relative grid max-w-[260px] grid-cols-2">
        {/* Its own element: as a border on the points it followed the tap
            target's round corners and bent. */}
        <span aria-hidden="true" className="absolute inset-y-0.5 left-1/2 w-px bg-[#e2d9c8]" />
        <RankLadderButton
          points={points}
          name={profile.name}
          rankTitle={rank.title}
          className="block min-h-11 w-full rounded-2xl px-3"
        >
          <span className="block font-display text-[22px] font-semibold leading-none text-zinc-900">{rank.title}</span>
          <span className="mono-label mt-1.5 block text-zinc-500">Rank</span>
        </RankLadderButton>
        <div className="px-3">
          <p className="pm-rank-heat mx-auto w-fit font-mono text-[28px] font-bold leading-[24px] tracking-[-0.05em] tabular-nums">
            {formatPoints(points)}
          </p>
          <p className="mono-label mt-1.5 text-zinc-500">Plate Points</p>
        </div>
      </div>

      {!own && (
        <div className="mt-4 empty:hidden">
          <PhoneProfileFriendButton userId={profile.id} compact />
        </div>
      )}

      {/* Flavor personality and wheel, under a rule in the same card.

          The personality row is the one from the owner's profile tab: the
          name, the three strongest flavors, and "Why", which opens the
          reading. A native <details>, so it needs no client code. Without a
          personality the flavors are the headline; someone with a personality
          and no wheel gets the row alone. */}
      {(personality || hasWheel) && (
        <div className="mt-5 text-left">
          <div className="-mx-5 mb-3 h-px bg-[#ece6dc]" />
          {personality ? (
            <details className="group">
              <summary className="-mx-2 flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-2xl px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="font-display block truncate text-[20px] font-semibold leading-tight text-zinc-900">
                    {personality.name}
                  </span>
                  {topFlavors.length > 0 && (
                    <span className="mono-label mt-1 block truncate text-zinc-500">{topFlavors.join(" · ")}</span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-pm-orange-text">
                  <span className="group-open:hidden">Why</span>
                  <span className="hidden group-open:inline">Less</span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 12 12"
                    className="h-3 w-3 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  >
                    <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </summary>
              {(why ?? WHY[personality.key]) && (
                <p className="mt-2 text-[13.5px] leading-snug text-zinc-600">{why ?? WHY[personality.key]}</p>
              )}
            </details>
          ) : (
            <>
              <p className="mono-label text-zinc-500">Flavor wheel</p>
              <p className="font-display mt-1 text-[22px] font-semibold leading-tight text-zinc-900">
                {topFlavors.map((n) => `${n}.`).join(" ")}
              </p>
            </>
          )}
          {hasWheel && wheel && <FlavorConstellation data={wheel} fit={own} />}
        </div>
      )}
    </section>
  );
}
