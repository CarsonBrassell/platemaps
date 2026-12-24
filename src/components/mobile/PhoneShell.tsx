"use client";

import { Fragment, useCallback, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useQueryParams } from "@/lib/queryString";
import { PhoneNav, parseNavVariant } from "@/components/mobile/PhoneNav";
import { useAuth } from "@/lib/auth";
import { OPEN_BROWSING } from "@/lib/signInGate";
import { PostFlash } from "@/components/mobile/PostFlash";
import { FlavorFlash } from "@/components/FlavorFlash";
import { PhonePointsFly } from "@/components/mobile/PhonePointsFly";
import { LeaderboardBubble } from "@/components/LeaderboardBubble";
import { PhoneRivalToast } from "@/components/mobile/PhoneRivalToast";
import { PhoneCityAsk } from "@/components/mobile/PhoneCityAsk";
import { PhoneSignUpSheet } from "@/components/mobile/PhoneSignUpSheet";
import { PhoneSwipeBack } from "@/components/mobile/PhoneSwipeBack";
import { usePageSlide } from "@/lib/usePageSlide";

/* Left to right as the bottom nav lays them out (Post sits in the middle). */
const SLIDE_ORDER = ["/m/feed", "/m", "/m/post", "/m/friends", "/m/account"] as const;
/* Same rule as PhoneNav's isCurrent: a sub-screen belongs to its tab, and the
   bare /m root only matches itself. */
const onTab = (pathname: string, href: string) =>
  pathname === href || (href !== "/m" && pathname.startsWith(`${href}/`));

/**
 * The frame every /m screen sits in: the nav, the space reserved for it, and
 * the desktop phone-column framing (see phone.css).
 *
 * A client component because the nav variant travels in `?nav=` and a layout
 * does not receive `searchParams` — only pages do. Reading it here keeps the
 * switch in one place instead of threading a prop through every screen, and it
 * is the only reason this is not a plain server component. When the variant
 * comparison is over and one nav wins, this collapses back to a server
 * component that renders `<PhoneNav />` with no argument.
 *
 * `data-nav` is what phone.css reads to size `--phone-nav-space`, because the
 * three navs are three different heights and the content has to clear whichever
 * one is on screen.
 *
 * `PhoneSwipeBack` hangs here for the same reason the nav does: it is a
 * property of the frame, not of any one screen, and a gesture that only some
 * screens honoured would be worse than none.
 *
 * `PostFlash` hangs here rather than on a screen because publishing spans two
 * routes — the composer raises it, the feed lowers it — and anything rendered
 * by either one would unmount at the navigation in the middle. It is also why
 * it sits *inside* `.pm-phone-shell`: at >=480px that element is transformed,
 * which makes it the containing block for fixed children, so the overlay fills
 * the 390px frame on a desktop and the real viewport on a handset with no
 * breakpoint of its own (see phone.css).
 */
export function PhoneShell({ children }: { children: React.ReactNode }) {
  const navParam = useQueryParams().get("nav");
  const variant = parseNavVariant(navParam ?? undefined);
  /* Signed out, the only screen is the sign-in form (src/proxy.ts), and every
     tab would bounce back to it — so the bar waits for an account. Twin of
     the same rule in the web Header. Open-browsing demo mode
     (src/lib/signInGate.ts) makes the tabs reachable, so the bar shows. */
  const { account } = useAuth();
  /* The whole screen slides toward the tab you picked (usePageSlide). */
  const contentRef = usePageSlide<HTMLDivElement>(SLIDE_ORDER, onTab);

  /* Every screen opens at the very top. They all share this one scroller, and
     Next's own scroll-to-top does not cover it: it aligns the new page's first
     element with the scroller's edge, which skips the safe-area padding above
     it (59px on an iPhone), and leaves a short scroll where it was. Keyed on
     the pathname alone, so a filter or tab in the query string keeps its place;
     a screen that scrolls to a linked post does so in a later effect. */
  const pathname = usePathname();
  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [pathname, contentRef]);

  /* Switching city from the question below happens on top of a screen already
     drawn for the old one, and the maps and Platey read the city once, as they
     mount. A new key mounts the screen afresh in the new city. Settings needs
     none of this: it is a screen away from everything that shows a city. */
  const [cityEpoch, setCityEpoch] = useState(0);
  const onCitySwitch = useCallback(() => setCityEpoch((n) => n + 1), []);

  return (
    <div className="pm-phone-shell" data-nav={variant}>
      <div ref={contentRef} className="pm-phone-content">
        <Fragment key={cityEpoch}>{children}</Fragment>
      </div>
      {(account || OPEN_BROWSING) && <PhoneNav variant={variant} />}
      <PhoneSwipeBack />
      {/* First-open prompt for signed-out visitors; dismissible. */}
      <PhoneSignUpSheet />
      {/* "You're in Denver. Switch?", for a phone that already shares its location. */}
      <PhoneCityAsk onSwitch={onCitySwitch} />
      <PostFlash />
      {/* Replaces the bite animation for accounts with a flavor wheel; see lib/flavorFlash. */}
      <FlavorFlash />
      <PhonePointsFly />
      {/* After the points land: who you just passed on the Friends' Table. */}
      <PhoneRivalToast />
      {/* Calvin only (lib/forMeGate.ts): last week's result and the day's change, pointed at the Friends tab. */}
      {(account || OPEN_BROWSING) && (
        <LeaderboardBubble href={navParam ? `/m/friends?nav=${navParam}` : "/m/friends"} />
      )}
    </div>
  );
}
