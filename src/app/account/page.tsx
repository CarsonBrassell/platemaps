"use client";

import { Header } from "@/components/Header";
import { PhoneProfileScreen } from "@/components/mobile/PhoneProfileScreen";

/**
 * Your own profile on the website — and, signed out, the sign-in screen.
 *
 * One layout, not two (Calvin, 2026-12-08): this renders the same profile
 * screen as /m/account, inside the website's Header, in a phone-width column.
 * Links inside it written as "/m/..." resolve to the website routes through
 * `useSurfaceHref` (lib/surfaceHref.ts). The sign-in redirect (`?next=`) and
 * the legal links live in PhoneProfileScreen too, so there is nothing else to
 * keep in step here.
 *
 * Header sits outside the column: its desktop nav row needs close to the full
 * viewport width.
 */
export default function AccountPage() {
  return (
    <>
      <Header />
      <div className="mx-auto w-full max-w-[430px] pb-12">
        <PhoneProfileScreen />
      </div>
    </>
  );
}
