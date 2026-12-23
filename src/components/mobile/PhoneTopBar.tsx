import type { ReactNode } from "react";

/**
 * The floating glass bar for a screen you went into: Back on the left, the
 * screen's name in the middle, one thing on the right (Calvin, 2026-12-22). It
 * holds just below the camera while the page slides under it, and it is the same
 * capsule as Friends' search and the profile bar. It never touches the top edge.
 *
 * Goes first inside the screen's outermost element, so it can stick for the whole
 * page. `overlay` takes no room of its own, for a screen that opens on a photo.
 * Inside a Dialog, the dialog draws this same bar itself (`look="glass"`).
 */
export function PhoneTopBar({
  back,
  title,
  right,
  overlay = false,
  fade = true,
}: {
  back: ReactNode;
  title: ReactNode;
  right?: ReactNode;
  overlay?: boolean;
  /** The cream behind the clock that words fade into. Off over a photo. */
  fade?: boolean;
}) {
  return (
    <div className={`pm-top-bar ${overlay ? "h-0" : ""}`}>
      {fade && <span aria-hidden="true" className="pm-top-bar-fade" />}
      <TopBarGlass back={back} title={title} right={right} />
    </div>
  );
}

/** The capsule alone. The sides are equal while the name has room, so it sits in the middle. */
export function TopBarGlass({ back, title, right }: { back: ReactNode; title: ReactNode; right?: ReactNode }) {
  return (
    <div className="pm-glass pm-top-bar-glass">
      <div className="flex min-w-0 items-center">{back}</div>
      <div className="min-w-0 truncate text-center font-display text-[16.5px] font-semibold text-[#17140f]">{title}</div>
      <div className="flex min-w-0 items-center justify-end">{right}</div>
    </div>
  );
}
