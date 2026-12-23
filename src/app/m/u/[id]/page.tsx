import { notFound, redirect } from "next/navigation";
import { PhoneProfileCard } from "@/components/mobile/PhoneProfileCard";
import { PhoneVisitorBar, VISITOR_PLATES_ID } from "@/components/mobile/PhoneVisitorBar";
import { PhoneProfileTopLock } from "@/components/mobile/PhoneProfileTopLock";
import {
  getBlockStatus,
  getEaterTypeFor,
  getFlavorWheelFor,
  getPublicProfile,
  getUserPublicPosts,
} from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { resolvePostRefs } from "@/lib/discover";
import { signInHrefFor } from "@/lib/signInGate";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";
import { PublicProfilePlates } from "@/components/ProfileShelves";

/**
 * The public profile, phone version — what anyone, friend or stranger, sees
 * when they look this person up.
 *
 * It exists because /m/friends and the profile's activity list both print other
 * people's names, and a name that is not a link is a dead end on a phone where
 * there is no hover, no status bar and no second column to put context in.
 * Every one of those links lands here.
 *
 * Name, avatar, rank, points, and the plates this person posted — see
 * `PublicProfilePlates` and `getUserPublicPosts` in lib/db.ts, which is the one
 * query built to answer "what did they post" for an arbitrary visitor (private
 * media stripped in SQL, no saved posts, no hearts). Hearts stay author-only
 * and live behind the session on /m/account; they must never appear on this
 * screen. Unlike `/u/[id]` it shows no favorites, taste match or food
 * personality; it does show the person's flavor wheel when they have one.
 */
export default async function PhonePublicProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [profile, viewer] = await Promise.all([getPublicProfile(id), getCurrentUser()]);
  if (!profile) notFound();

  /* This page isn't in signInGate's public list, so it's meant to require a
     session — but the proxy only checks that a `platemap_session` cookie is
     present, not that it resolves to anyone (see src/proxy.ts). A cookie
     that fails to resolve must be treated as no session at all, not as a
     free pass to view the page as an anonymous stranger: that was the hole
     that let a forged cookie skip the block check below entirely, and rendered
     the profile before RequireSignIn's client-side redirect could fire. */
  if (!viewer) {
    redirect(signInHrefFor(`/m/u/${id}`, ""));
  }

  /* A block in either direction hides the profile card the same way an
     unknown id does — blocking is expected to make someone disappear, not
     just hide the friend/follow affordance. See SECURITY-FINDINGS.md #10. */
  if (viewer.id !== id) {
    const blockStatus = await getBlockStatus(viewer.id, id);
    if (blockStatus !== "none") notFound();
  }

  /* The card is the person and their plates, nothing else (Calvin,
     2026-11-27). The taste match, the food personality wheel and the two
     favorites used to be read and drawn here; they are gone from this screen,
     so their queries are too. `/u/[id]` still shows them. */
  const [rawPosts, eater] = await Promise.all([
    getUserPublicPosts(profile.id, viewer.id),
    getEaterTypeFor(profile.id),
  ]);
  /* placeId/dishId, so a plate's restaurant opens its page from the detail
     sheet even when the post stored only the name (Calvin, 2026-12-14). */
  const { posts } = await resolvePostRefs(rawPosts);

  /* The flavor wheel, for the few accounts that have one, in the shape a
     visitor may see (Calvin, 2026-11-28: the wheel shows on public profiles).

     Until now a wheel went only to its owner, through
     `/api/account/flavor-wheel`, which takes no user id on purpose. That route
     is unchanged and must stay that way: it is still the only way to ask for
     a wheel, and it still answers for the caller alone. What changes is that
     this page, which has already run the sign-in and block checks above for
     this one profile, renders that profile's own entry.

     `next` is left out. "Try next" is advice computed for the owner, shown on
     their own tab, and nothing here draws it. `wheel` and `flavors` are what
     the constellation draws from; `flavors` is keyed by plates this person
     posted, which are the same plates listed under the card.

     The lookup is by the profile's id on the server. The snapshot file is
     never imported into client code, so no other person's entry is sent. */
  /* Built from `posts`, which is what this viewer may already see of this
     profile, so the wheel can never name a plate the page would not show.
     A hand-built snapshot wins where one exists; everyone else's is
     calculated (see `getFlavorWheelFor`). */
  const full = await getFlavorWheelFor(profile.id, posts);
  const publicWheel: FlavorWheel | null = full ? { wheel: full.wheel, flavors: full.flavors, next: [] } : null;


  return (
    <div className="min-h-dvh">
      {/* The page is held at the top and cannot be pulled down
          (PhoneProfileTopLock). Back is in the bar (Calvin, 2026-12-22; it had
          none before), beside the left-edge swipe from PhoneSwipeBack. */}
      <PhoneProfileTopLock />

      <PhoneVisitorBar userId={profile.id} name={profile.displayName ?? profile.name} plates={posts.length} />

      {/* Padding, not a margin: it would collapse into the card's own. */}
      <div className="pt-2.5">
      <PhoneProfileCard profile={profile} wheel={publicWheel} personality={eater ? { key: eater.key, name: eater.name } : null} />
      </div>

      <div id={VISITOR_PLATES_ID} className="mx-4 mt-6">
        <PublicProfilePlates posts={posts} mosaic />
      </div>
    </div>
  );
}
