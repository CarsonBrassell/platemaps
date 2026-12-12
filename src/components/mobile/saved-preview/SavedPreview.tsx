"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { PhoneFlavorProfile } from "@/components/mobile/PhoneFlavorProfile";
import { ProfileSavedContext, type SavedItem } from "@/components/ProfileSaved";
import type { ShelfPost } from "@/components/ProfileShelves";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";
import type { EaterType } from "@/lib/eaterType";

/**
 * Dev-only preview of the Posts / Saved profile tabs. It renders the REAL
 * `PhoneFlavorProfile` (hero, flavor wheel, ProfileShelves, Try next) inside
 * the real phone shell, so it cannot drift from the app. What is fake is only
 * the data: `fetch` is stubbed below for the four endpoints the profile reads
 * (session, own posts, flavor wheel, activity). No database, no real API.
 */

const CALVIN_ID = "940561ca-05c8-4010-b8a9-f397235378b9";
const DAY = 86_400_000;
const now = Date.now();

const post = (
  id: number,
  p: Partial<Omit<ShelfPost, "comments">> & { restaurant: string; dishName?: string; rating: number; up: number; comments?: number; daysAgo: number },
): ShelfPost => ({
  id: `sp-${id}`,
  userId: CALVIN_ID,
  text: p.text ?? "",
  restaurant: p.restaurant,
  dishName: p.dishName,
  rating: p.rating,
  ratingKind: "dish",
  upvoteCount: p.up,
  downvoteCount: 0,
  upvotedByMe: false,
  downvotedByMe: false,
  createdAt: new Date(now - p.daysAgo * DAY).toISOString(),
  heartCount: 0,
  comments: Array.from({ length: p.comments ?? 0 }, (_, i) => ({
    id: `c-${id}-${i}`,
    postId: `sp-${id}`,
    userId: "u-friend",
    userName: "Maya R.",
    text: "Same.",
    createdAt: new Date(now - p.daysAgo * DAY).toISOString(),
    upvoteCount: 0,
    downvoteCount: 0,
  })) as unknown as ShelfPost["comments"],
});

/* Newest first. The first four are the ones in the production screenshot, in
   the order the roll-call badges put them on top. */
const FILLER = [
  "Sushi Ota", "Tacos El Gordo", "Hodad's", "Ironside Fish", "Bali Hai", "Phil's BBQ", "Cafe 21", "Fish Public",
  "Mike's Taco Club", "Sab E Lee", "The Crack Shack", "Raya", "Lola 55", "Soda & Swine", "Nomad Donuts", "The Arbor",
  "Underbelly", "Harumama", "Kindred", "Rubicon Deli", "Snooze",
];
const MY_POSTS: ShelfPost[] = [
  post(1, { restaurant: "Pho Ca Dao", rating: 50, up: 2, comments: 1, daysAgo: 2, text: "The most overrated pho spot, you guys need to seriously learn where the best bowl is in this city." }),
  post(2, { restaurant: "Sab E Lee", dishName: "Crispy pork", rating: 80, up: 5, comments: 1, daysAgo: 3 }),
  post(3, { restaurant: "Pho Ca Dao", dishName: "Pho tai", rating: 91, up: 6, daysAgo: 4 }),
  post(4, { restaurant: "Nomad Donuts", dishName: "Boba milk tea", rating: 94, up: 4, daysAgo: 5 }),
  ...FILLER.map((r, i) => post(5 + i, { restaurant: r, dishName: "House special", rating: 70 + (i % 5) * 5, up: i % 4, daysAgo: 6 + i })),
];
const BADGES = [3, 6, 6, 4];
const ACTIVITY = BADGES.flatMap((n, i) =>
  Array.from({ length: n }, (_, k) => ({
    id: `ev-${i}-${k}`,
    kind: "upvote" as const,
    postId: `sp-${i + 1}`,
    createdAt: new Date(now - i * 60_000 - k * 1000).toISOString(),
  })),
);

const EATER: EaterType = {
  key: "challenger",
  name: "The Challenger",
  emoji: "",
  read: "Your wheel leans cheese, sweet heat and charred. You go for the dish that pushes back.",
  group: "Heat & fire",
  explorer: false,
  because: ["Sweet heat", "Charred"],
  streak: null,
};

const SAVED: SavedItem[] = [
  { kind: "post", by: "Maya R.", post: { ...post(101, { restaurant: "Sab E Lee", dishName: "Khao soi", rating: 92, up: 8, comments: 2, daysAgo: 1 }), userId: "u-maya" } },
  { kind: "spot", name: "Cesarina", area: "Point Loma", cuisine: "Italian", mi: "4.0 mi", percent: null, tone: 1 },
  { kind: "dish", dish: "Birria ramen", spot: "Tacos El Gordo", flavors: ["Rich", "Savory"], from: ["Rich", "Pork tonkotsu"], tone: 3 },
  { kind: "post", by: "Carson B.", post: { ...post(102, { restaurant: "Ironside", dishName: "Uni toast", rating: 88, up: 5, daysAgo: 2 }), userId: "u-carson" } },
  { kind: "spot", name: "Las Cuatro Milpas", area: "Barrio Logan", cuisine: "Mexican", mi: "3.1 mi", percent: 90, tone: 3 },
  { kind: "dish", dish: "Lamb barbacoa", spot: "Super Cocina", flavors: ["Savory", "Spicy"], from: ["Savory", "Carne asada"], tone: 2 },
  { kind: "post", by: "Maya R.", post: { ...post(103, { restaurant: "Hodad's", dishName: "Double cheeseburger", rating: 85, up: 3, comments: 1, daysAgo: 3 }), userId: "u-maya" } },
];

/* Stub only what the profile reads; everything else falls through. Installed
   at module load so it is in place before AuthProvider's first request. */
function install(wheel: FlavorWheel) {
  const w = window as unknown as { __pmSavedPreviewFetch?: boolean };
  if (w.__pmSavedPreviewFetch) return;
  w.__pmSavedPreviewFetch = true;
  const real = window.fetch.bind(window);
  const json = (b: unknown) => Promise.resolve(new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } }));
  const account = {
    id: CALVIN_ID, name: "calvin lensink", email: "calvin@example.com", points: 246, sharePhotosPublicly: true,
    hideFromLeaderboard: false, discoverableByUsername: true, friendRequestsOpen: true, discoverableByContacts: false,
    contactsChoiceAnswered: true, phoneVerified: false, phoneNeedsReconfirm: false, emailVerified: true, hasPassword: true,
    photoNoticeSeen: true, tourSeen: true, forMe: true, discoverModes: true, profileV2: true,
  };
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("/api/auth/me")) return json({ user: account });
    if (url.startsWith("/api/posts?mine=1")) return json({ posts: MY_POSTS });
    if (url.startsWith("/api/account/flavor-wheel")) return json({ wheel, eaterType: EATER });
    if (url.startsWith("/api/account/activity")) return json({ activity: ACTIVITY });
    return real(input, init);
  };
}

export function SavedPreview({ wheel }: { wheel: FlavorWheel }) {
  const { refresh } = useAuth();
  /* AuthProvider has usually asked /api/auth/me already by now, so install the stub and ask again. */
  useEffect(() => {
    install(wheel);
    /* The provider's own first (unstubbed) request can land after ours and say signed out, so ask again. */
    const timers = [0, 600, 1800].map((ms) => setTimeout(() => void refresh(), ms));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <ProfileSavedContext.Provider value={{ items: SAVED, initial: "saved", tryNextActions: true }}>
      <PhoneFlavorProfile settingsHref="/m/account/settings" />
    </ProfileSavedContext.Provider>
  );
}
