import { RankInsignia } from "@/components/RankInsignia";
import { RANKS, rankFor } from "@/lib/ranks";

/**
 * The poster's photo in the top-left of a phone feed card, wearing their rank
 * (Calvin, 2026-11-28): the rank progress ring around the photo, and the crest
 * as a small badge on its lower right.
 *
 * The ring is the one from the profile's rank card (`RankRing`), at feed size:
 * it fills orange from this rank's threshold toward the next one, and is full
 * at the top rank. The track is translucent white rather than the card's tan,
 * because this sits on a photo under the card's dark top scrim.
 *
 * The crest matches the profile card's: no white disc behind it, the plate
 * sitting on the ring and the stars outlined in white so they read on the
 * photo. At 24px the lower ranks are legible and the upper ones read as an
 * emblem more than a specific rank; the ring is what carries the progress.
 *
 * Until this, a rank showed only on profiles and the phone Friends' Table.
 * It is on every feed card with a photo now, which is deliberate.
 *
 * Decorative: the link around it already names the author, so the ring and
 * crest are hidden from assistive tech rather than read out on every card.
 */

/* A 44px box around the feed's 34px photo. */
const R = 20;
const C = 2 * Math.PI * R;

export function PhoneFeedAuthorAvatar({
  name,
  avatarUrl,
  points,
}: {
  name: string;
  avatarUrl?: string | null;
  points: number;
}) {
  const p = Math.max(0, points || 0);
  const rank = rankFor(p);
  const next = RANKS[RANKS.findIndex((r) => r.key === rank.key) + 1] ?? null;
  const frac = next ? Math.min(1, (p - rank.minPoints) / (next.minPoints - rank.minPoints)) : 1;

  return (
    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="22" cy="22" r={R} fill="none" stroke="rgba(255,255,255,.45)" strokeWidth="2.5" />
        <circle
          cx="22"
          cy="22"
          r={R}
          fill="none"
          stroke="var(--pm-orange)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={`${C * frac} ${C}`}
        />
      </svg>
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" className="h-[34px] w-[34px] shrink-0 rounded-full object-cover" />
      ) : (
        <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[14px] font-bold text-white">
          {name.trim().charAt(0).toUpperCase()}
        </span>
      )}
      {/* The profile card's crest scaled by 44/136: same spot on the ring,
          same size against the photo, no disc behind it, and a thin white
          outline on the stars only (see PhoneProfileCard). */}
      <span
        aria-hidden="true"
        className="absolute -bottom-[3px] -right-px flex h-[19px] w-[19px] items-center justify-center [&_.crest-star_path]:[paint-order:stroke] [&_.crest-star_path]:[stroke-linejoin:round] [&_.crest-star_path]:[stroke-width:1px] [&_.crest-star_path]:[vector-effect:non-scaling-stroke] [&_.crest-star_path]:stroke-white"
      >
        <RankInsignia rank={rank.key} size={29} className="shrink-0" />
      </span>
    </span>
  );
}
