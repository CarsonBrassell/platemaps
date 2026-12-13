/**
 * The mark, held over the app for a beat when it opens, then the sheet fades
 * to reveal the app. The mark itself never moves.
 *
 * ## Why this exists when iOS already has a launch screen
 *
 * The native launch screen (`ios/App/App/Base.lproj/LaunchScreen.storyboard`)
 * covers exactly one thing: the moment between the icon being tapped and the
 * WebView existing. This app then loads a **remote** URL — `server.url` in
 * capacitor.config.ts points at the deployed site — so the launch screen is
 * dismissed while the page itself is still on the wire. Whatever is left of
 * that wait used to be blank. So the native screen's duration is "however
 * long the WebView took", which is not a duration anyone chose, and the gap
 * after it is unbounded.
 *
 * This covers the second half, and being part of the document means it is
 * painted with the first byte rather than after React hydrates.
 *
 * ## Size, and why this is the `full` raster
 *
 * `h-48` — 192px, about 38% of a 390px screen's width once the mark's own
 * proportions are applied. That is past what the 240px raster can carry: at 3x
 * it would be upscaled nearly twice over, on the one screen whose entire job is
 * showing the logo. `size="full"` is the 660x865 file, which PostFlash already
 * loads on every /m page for the same reason, so this costs no extra bytes —
 * it is a file the phone tree was fetching anyway.
 *
 * The preload in the root layout still points at the 240 file, deliberately:
 * that is the one the headers use, the root layout is shared with the web
 * version, and this <img> is in the first bytes of the document with
 * `fetchpriority="high"`, so it is discovered during parse regardless.
 *
 * ## Why it is CSS and not a timer
 *
 * No state, no `useEffect`, no `mounted` flag. A timer would need the overlay
 * to survive until hydration to hide it, which means it cannot be a server
 * component, and a JS failure would strand it on screen forever. As a pure
 * animation it plays from the first paint, needs no JavaScript at all, and
 * ends at `visibility: hidden` so it leaves the accessibility tree instead of
 * sitting invisibly on top of the app.
 *
 * `pointer-events: none` the whole way through, so even while it is visible a
 * tap goes to the app underneath — the splash is decoration and must never
 * eat the first interaction.
 *
 * ## When it shows
 *
 * Once per document load, because it mounts with the /m layout and every
 * navigation inside the phone app is client-side — the layout does not
 * remount, so moving between Feed, Discover and Friends does not re-flash it.
 * A cold app launch is a fresh document, which is exactly "first opened".
 */
/*
 * **The splash shows the stacked lockup Calvin chose (2026-12-12), not
 * `BrandMark`:** the black plate with the orange map arrow over "PlateMaps",
 * the same picture the native launch image is moving to, so the hand-off
 * from the native screen to this one does not change logo mid-launch.
 * `public/splash-lockup.webp` is a 1004x980 transparent export, so the sheet
 * can sit on the app's own cream. The size notes above describe the old mark.
 */
export function PhoneSplash() {
  return (
    <div className="phone-splash" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- painted from
          the first bytes of the document, before next/image could hydrate */}
      <img
        src="/splash-lockup.webp"
        alt=""
        width={1004}
        height={980}
        fetchPriority="high"
        className="h-auto w-56"
      />
    </div>
  );
}
