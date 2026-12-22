"use client";

import { BACK_CLASS, BackMark } from "@/components/BackMark";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/**
 * The frame for the /m pages that used to be the desktop site: Terms, Privacy,
 * and the three signed-out account screens (forgot, reset, verify).
 *
 * All that goes here is the way out. The content underneath is the same
 * component the desktop page renders (`TermsDocument`, `PrivacyDocument`,
 * `RecoveryForms`), so nothing is written twice and the phone tree simply
 * swaps `Header` for this back chip.
 *
 * Back follows the same rule the restaurant hero's back chip does: when the tab
 * has a previous page, `router.back()` returns to it - the sign-in form with
 * what was typed in it, the profile at its scroll position - and only a tab
 * opened straight onto this page (a link from outside, a cold start) falls
 * through to `fallbackHref`. A hard `href` alone would always land on the
 * profile, which is wrong for someone who came from Settings or the sign-up form.
 */
export function PhoneLegalFrame({
  fallbackHref = "/m/account",
  children,
}: {
  fallbackHref?: string;
  children: ReactNode;
}) {
  const router = useRouter();

  return (
    <div className="min-h-dvh pb-8">
      <div className="px-4 pt-2">
        <Link
          href={fallbackHref}
          onClick={(e) => {
            if (typeof window !== "undefined" && window.history.length > 1) {
              e.preventDefault();
              router.back();
            }
          }}
          className={BACK_CLASS}
        >
          <BackMark />
        </Link>
      </div>
      {children}
    </div>
  );
}
