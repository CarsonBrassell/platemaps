import { FlavorConstellation } from "@/components/mobile/FlavorConstellation";
import { PhoneProfileFriendButton } from "@/components/mobile/PhoneProfileFriendButton";
import { PhoneProfileMenu } from "@/components/mobile/PhoneProfileMenu";
import { RankInsignia } from "@/components/RankInsignia";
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
 * card itself is only words: the name, the rank and points on one line, the
 * distance to the next title, and Add friend. The three dots in the corner are
 * `PhoneProfileMenu`.
 *
 * Under a rule inside the same card: `personality`, the name of their flavor
 * personality, and `wheel`, their flavor wheel, each when they have one. The caller decides what goes in it; see the note on
 * `publicWheel` in `/m/u/[id]`.
 *
 * The ring fills from this rank's threshold toward the next and is full at
 * the top rank, the same arithmetic as `RankRing` and `PhoneFeedAuthorAvatar`.
 */

/* A 136px box around a 108px photo. */
const R = 62;
const C = 2 * Math.PI * R;
/** How much of the ringed photo stands above the card, in px: half of it. */
const PROUD = 68;

export function PhoneProfileCard({
  profile,
  wheel,
  personality,
}: {
  profile: { id: string; name: string; avatarUrl?: string; points: number };
  wheel: FlavorWheel | null;
  /** Their flavor personality's name ("The Challenger"), when they have one. */
  personality: string | null;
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
       little air: nothing sits over the card. */
    <section
      aria-label={`${profile.name}. ${rank.title}, ${formatPoints(points)} Plate Points.`}
      className="relative mx-4 rounded-[28px] bg-white px-5 pb-5 text-center"
      style={{ marginTop: PROUD + 8 }}
    >
      <PhoneProfileMenu userId={profile.id} name={profile.name} />

      {/* The disc behind the ring is the page's cream, so the ring reads as
          cut into the card's edge rather than laid over it. */}
      <div
        className="relative mx-auto h-[136px] w-[136px] rounded-full bg-[#F7F4EC]"
        style={{ marginTop: -PROUD }}
      >
        <svg viewBox="0 0 136 136" className="absolute inset-0 -rotate-90" aria-hidden="true">
          <circle cx="68" cy="68" r={R} fill="none" stroke="var(--pm-grey-tint)" strokeWidth="4" />
          <circle
            cx="68"
            cy="68"
            r={R}
            fill="none"
            stroke="var(--pm-orange)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${C * frac} ${C}`}
          />
        </svg>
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
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 flex h-11 w-11 items-center justify-center rounded-full bg-white"
        >
          <RankInsignia rank={rank.key} size={38} />
        </span>
      </div>

      <h1 className="font-display mt-4 flex max-w-full items-center justify-center gap-1.5 text-[24px] font-semibold leading-tight tracking-tight text-zinc-900">
        <span className="truncate">{profile.name}</span>
        <VerifiedBadge userId={profile.id} />
      </h1>

      {/* Points are the one number a profile prints. There is deliberately no
          friend or follower total beside it. */}
      <p className="mt-2 flex items-baseline justify-center gap-1.5 font-mono tabular-nums">
        <span className="mono-label text-pm-orange-text">{rank.title} ·</span>
        <span className="text-[15px] font-semibold leading-none text-pm-orange">{formatPoints(points)}</span>
        <span className="text-[11px] text-zinc-500">PP</span>
      </p>
      <p className="mt-1.5 font-mono text-[11px] uppercase tracking-[0.12em] tabular-nums text-zinc-500">
        {next ? `${formatPoints(next.minPoints - points)} PP to ${next.title}` : "Top rank"}
      </p>

      <div className="mt-4 empty:hidden">
        <PhoneProfileFriendButton userId={profile.id} compact />
      </div>

      {/* Flavor personality and wheel, under a rule in the same card. The
          personality is the headline when there is one, with the three
          strongest flavors under it; without one the flavors are the headline.
          Someone with a personality and no wheel gets the headline alone. */}
      {(personality || hasWheel) && (
        <div className="mt-5 text-left">
          <div className="-mx-5 mb-4 h-px bg-[#ece6dc]" />
          <p className="mono-label text-zinc-500">{personality ? "Flavor personality" : "Flavor wheel"}</p>
          <p className="font-display mt-1 text-[22px] font-semibold leading-tight text-zinc-900">
            {personality ?? topFlavors.map((n) => `${n}.`).join(" ")}
          </p>
          {personality && topFlavors.length > 0 && (
            <p className="mono-label mt-1.5 text-zinc-500">{topFlavors.join(" · ")}</p>
          )}
          {hasWheel && wheel && <FlavorConstellation data={wheel} />}
        </div>
      )}
    </section>
  );
}
