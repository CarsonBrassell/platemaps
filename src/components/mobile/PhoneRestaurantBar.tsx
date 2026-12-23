"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BACK_CLASS, BackMark } from "@/components/BackMark";
import { PhoneTopBar } from "@/components/mobile/PhoneTopBar";
import { SendToGroupButton } from "@/components/mobile/groups/SendToGroupButton";

/**
 * Back, the restaurant's name and Send, once the page's own have scrolled away
 * (Calvin, 2026-12-22). A menu can run a long way down, and all three were left at
 * the top of it.
 *
 * It arrives when the hero's Back row leaves, over the photo, and names the place
 * once the big name has gone under it. The cream behind the clock waits for that
 * too: over the photo the clock is white.
 */
export function PhoneRestaurantBar({ id, name, backHref }: { id: string; name: string; backHref: string }) {
  const router = useRouter();
  const [past, setPast] = useState({ back: false, name: false });

  useEffect(() => {
    const row = document.querySelector("[data-hero-back]");
    const title = document.querySelector("[data-hero-name]");
    if (!row || !title) return;
    const seen = (key: "back" | "name") => ([e]: IntersectionObserverEntry[]) => {
      const gone = !e.isIntersecting && e.boundingClientRect.top < window.innerHeight / 2;
      setPast((was) => (was[key] === gone ? was : { ...was, [key]: gone }));
    };
    const a = new IntersectionObserver(seen("back"), { rootMargin: "-56px 0px 0px 0px" });
    const b = new IntersectionObserver(seen("name"), { rootMargin: "-90px 0px 0px 0px" });
    a.observe(row);
    b.observe(title);
    return () => {
      a.disconnect();
      b.disconnect();
    };
  }, []);

  return (
    <PhoneTopBarSlot shown={past.back}>
      <PhoneTopBar
        overlay
        fade={past.name}
        back={
          <Link
            href={backHref}
            onClick={(e) => {
              if (window.history.length > 1) {
                e.preventDefault();
                router.back();
              }
            }}
            className={BACK_CLASS}
          >
            <BackMark />
          </Link>
        }
        title={past.name ? name : ""}
        right={<SendToGroupButton restaurantId={id} className="!text-[#17140f]" />}
      />
    </PhoneTopBarSlot>
  );
}

/** `contents`, so the bar sticks for the length of the page and not of this box. */
function PhoneTopBarSlot({ shown, children }: { shown: boolean; children: React.ReactNode }) {
  return shown ? <div className="pm-top-bar-arrives contents">{children}</div> : null;
}
