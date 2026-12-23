"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BACK_CLASS, BackMark } from "@/components/BackMark";
import { PhoneProfileMenu } from "@/components/mobile/PhoneProfileMenu";
import { ProfileTabTrack } from "@/components/mobile/PhoneProfileBar";

/** The plates under the card on a public profile; the bar scrolls to it and watches it. */
export const VISITOR_PLATES_ID = "their-plates";

type Stop = "profile" | "plates";

/**
 * The bar on someone else's profile (Calvin, 2026-12-22): the same capsule your own
 * profile has, with Back where You would start and the three dots where Settings is.
 *
 * The dots sit beside the glass, not in it. Their menu is glass too, and a blur
 * inside a blur has nothing to work with.
 */
export function PhoneVisitorBar({ userId, name, plates }: { userId: string; name: string; plates: number }) {
  const router = useRouter();
  const [stop, setStop] = useState<Stop>("profile");
  const barRef = useRef<HTMLDivElement>(null);
  /* A tap has already said where it is going, so the scroll it starts stays quiet. */
  const quietUntil = useRef(0);

  useEffect(() => {
    const scroller = barRef.current?.closest<HTMLElement>(".pm-phone-content");
    if (!scroller) return;
    const follow = () => {
      const list = document.getElementById(VISITOR_PLATES_ID);
      if (!list || performance.now() < quietUntil.current) return;
      const y = scroller.scrollTop;
      const atEnd = y > 8 && y + scroller.clientHeight >= scroller.scrollHeight - 2;
      setStop(atEnd || (y > 8 && list.getBoundingClientRect().top < window.innerHeight * 0.5) ? "plates" : "profile");
    };
    scroller.addEventListener("scroll", follow, { passive: true });
    return () => scroller.removeEventListener("scroll", follow);
  }, []);

  function pick(next: Stop) {
    const bar = barRef.current;
    const scroller = bar?.closest<HTMLElement>(".pm-phone-content");
    const list = document.getElementById(VISITOR_PLATES_ID);
    if (!bar || !scroller || !list) return;
    quietUntil.current = performance.now() + 900;
    setStop(next);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gap = list.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 10;
    scroller.scrollTo({ top: next === "profile" ? 0 : scroller.scrollTop + gap, behavior: calm ? "auto" : "smooth" });
  }

  return (
    <div ref={barRef} className="pm-top-bar">
      <div className="pm-find-row pm-glass mx-3 flex items-center">
        <button
          type="button"
          /* The profile may be the first thing opened (a shared link), with nothing behind it. */
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/m/friends"))}
          className={`${BACK_CLASS} pl-2.5 pr-3.5`}
        >
          <BackMark />
        </button>
        <span aria-hidden="true" className="h-[22px] w-px shrink-0 bg-[#3c301e]/25" />
        <ProfileTabTrack
          label={`${name}'s profile`}
          tabs={[
            { id: "profile", label: "Profile", n: null, under: 44 },
            { id: "plates", label: "Plates", n: plates, under: 42 },
          ]}
          active={stop}
          onPick={pick}
        />
        <span aria-hidden="true" className="w-11 shrink-0" />
      </div>
      <PhoneProfileMenu userId={userId} name={name} className="absolute right-[15px] top-[3px]" />
    </div>
  );
}
