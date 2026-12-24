"use client";

import Link from "next/link";
import { BACK_CLASS, BackMark } from "@/components/BackMark";
import { PhoneTopBar } from "@/components/mobile/PhoneTopBar";
import { useQueryParams } from "@/lib/queryString";
import { AccountLedger } from "@/components/account/AccountLedger";
import { SettingsLedger } from "@/components/account/SettingsLedger";
import { PhoneDeleteAccountPanel } from "@/components/mobile/PhoneDeleteAccountPanel";
import { LedgerSection } from "@/components/account/ledger";
import { ChevronIcon } from "@/components/icons";
import { useAuth } from "@/lib/auth";
import { MARKETS, MARKET_ORDER, writeMarket } from "@/lib/market";
import { useMarket } from "@/lib/useMarket";

/** The address Terms section 21 and the Privacy Policy give for questions. */
const SUPPORT_MAILTO = "mailto:helloplatemaps@gmail.com";

const ROW_CLASS =
  "flex min-h-11 items-center justify-between gap-3 py-3 text-[15px] font-medium text-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/**
 * Settings, phone version — the twin of the web `/account/settings` page, and
 * the same three blocks in the same order: what the app shows about you, what
 * you do to the account, then the one that ends it.
 *
 * Both ledgers are the web page's own components in their phone variant, so
 * the rows, the values and the round trips are one implementation and only the
 * type sizes differ. That is the whole architecture of this tree (see
 * m/layout.tsx) restated at screen scale: two designs, one data layer.
 *
 * Why a separate screen rather than a sheet over the profile: these rows open
 * to reveal a password field, an email field and a delete flow, and App Store
 * review has to be able to *find* the last of those. A screen with a URL is
 * findable and linkable; a sheet is neither.
 *
 * The profile is the only way in, so Back names it. Each group is its own white
 * card on the cream (Calvin, 2026-12-22).
 */
export function PhoneSettingsScreen() {
  const { isSignedIn, loading, signOut } = useAuth();
  const market = useMarket();

  /* The nav variant travels in `?nav=` and every in-app link has to carry it
     or the first tap throws you back to the default. Same rule PhoneNav and
     PhoneProfileScreen follow; it goes when the variant switcher goes. */
  const nav = useQueryParams().get("nav");
  const to = (href: string) => (nav ? `${href}?nav=${nav}` : href);

  /* Nothing renders while the session resolves — the same call the profile
     screen makes. A settings page that flashes "sign in" at somebody who is
     signed in is worse than a beat of cream. */
  if (loading) return <div className="min-h-dvh" />;

  return (
    <div className="min-h-dvh">
      <PhoneTopBar
        back={
          <Link href={to("/m/account")} className={BACK_CLASS}>
            <BackMark label="Profile" />
          </Link>
        }
        title={<h1 className="truncate">Settings</h1>}
      />
      <div className="px-4 pb-6 pt-4">
        {/* Which city Discover, the map and the restaurant picker show. Kept on
            the device, not the account, so it works signed out and a trip does
            not follow you to another phone. A local switch: tan track, white
            selected segment (DESIGN.md). */}
        <LedgerSection variant="phone" label="City">
          <div className="py-3">
            <div role="radiogroup" aria-label="City" className="flex rounded-full bg-pm-grey-tint p-1">
              {MARKET_ORDER.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={market === m}
                  onClick={() => writeMarket(m)}
                  className={`min-h-11 flex-1 rounded-full px-4 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
                    market === m ? "bg-white text-zinc-900" : "text-zinc-600"
                  }`}
                >
                  {MARKETS[m].label}
                </button>
              ))}
            </div>
          </div>
        </LedgerSection>

        {isSignedIn ? (
          <>
            <SettingsLedger variant="phone" />

            <AccountLedger variant="phone" />

            {/* Log out is an ordinary action and has to read as one: a
                plain white pill on the cream, and the same bare
                `onClick={signOut}` — no navigation. The context drops the
                account, `isSignedIn` flips, and this screen re-renders into
                its own signed-out branch, so you land on the settings screen
                you were already looking at rather than being thrown
                somewhere. It sits above the delete block, separated by its
                own space, because the two must never be mistaken for one
                menu: that one is destructive and wears red. */}
            <button
              type="button"
              onClick={signOut}
              className="mt-6 min-h-11 w-full rounded-full bg-white px-4 text-sm font-medium text-zinc-900 transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              Log out
            </button>

            <PhoneDeleteAccountPanel />
          </>
        ) : (
          <>
            <p className="mb-5 text-[13px] leading-snug text-pm-grey-text">
              Sign in to change how your account is set up.
            </p>
            <Link
              href={to("/m/account")}
              className="flex min-h-11 w-full items-center justify-center rounded-full bg-pm-orange px-4 text-sm font-medium text-[#F7F4EC] transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
            >
              Sign in
            </Link>
          </>
        )}

        {/* Reachable signed out as well: the people who most need a way to
            write to us are the ones who cannot get in. Terms and Privacy are
            the /m twins, so they open in the app instead of on the desktop
            site, and Back returns here. Contact is a mailto, which iOS hands
            to whichever mail app the person has set up. */}
        <LedgerSection variant="phone" label="Support &amp; legal" className="mb-0 mt-8">
          <a href={SUPPORT_MAILTO} className={ROW_CLASS}>
            Contact &amp; support
            <ChevronIcon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          </a>
          <Link href={to("/m/terms")} className={ROW_CLASS}>
            Terms of Service
            <ChevronIcon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          </Link>
          <Link href={to("/m/privacy")} className={ROW_CLASS}>
            Privacy Policy
            <ChevronIcon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          </Link>
        </LedgerSection>
      </div>
    </div>
  );
}
