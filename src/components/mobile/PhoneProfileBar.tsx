"use client";

import Link from "next/link";
import { SettingsIcon } from "@/components/icons";

/** Where the page is: the card at the top, or the plates under one of the two lists. */
export type ProfileStop = "you" | "posts" | "saved";

/**
 * The floating glass bar on your own Profile tab: You, Posts, Saved and
 * Settings (Calvin, 2026-12-22). It is the capsule Friends' search bar is
 * (`.pm-find-row`), so it holds below the camera while the plates slide under
 * it. You and Posts are one pair, both about you; a hairline sets Saved apart
 * from them (his ask) and another stands before the gear.
 *
 * Each word sits in the middle of its third and the count hangs off its corner,
 * so the underline only has to travel whole thirds to land centred under the
 * next word: nothing is measured.
 */
export function PhoneProfileBar({
  stop,
  onPick,
  posts,
  saved,
  settingsHref,
}: {
  stop: ProfileStop;
  onPick: (stop: ProfileStop) => void;
  posts: number;
  /** Null for an account with no Saved list, which gets You and Posts alone. */
  saved: number | null;
  settingsHref: string;
}) {
  const tabs: { id: ProfileStop; label: string; n: number | null; under: number }[] = [
    { id: "you", label: "You", n: null, under: 30 },
    { id: "posts", label: "Posts", n: posts, under: 40 },
  ];
  if (saved !== null) tabs.push({ id: "saved", label: "Saved", n: saved, under: 42 });
  const at = Math.max(0, tabs.findIndex((t) => t.id === stop));
  const line = <span aria-hidden="true" className="h-[22px] w-px shrink-0 bg-[#3c301e]/25" />;

  return (
    /* data-keep-wheel: a tap up here leaves an open flavor family open, so the
       page is not resizing under the jump to the plates. */
    <div data-keep-wheel className="pm-find-row pm-glass sticky z-30 mx-3 flex items-center">
      <div role="tablist" aria-label="Your profile" className="relative flex min-w-0 flex-1 items-center">
        {tabs.map(({ id, label, n }) => {
          const on = id === stop;
          return (
            <div key={id} role="presentation" className="flex min-w-0 flex-1 items-center">
              {id === "saved" && <span className="-mr-px flex">{line}</span>}
              <button
                type="button"
                role="tab"
                aria-selected={on}
                aria-label={n === null ? label : `${label}, ${n}`}
                onClick={() => onPick(id)}
                className={`flex h-11 flex-1 items-center justify-center rounded-full text-[15px] text-[#17140f] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange ${
                  on ? "font-semibold" : "font-normal"
                }`}
              >
                <span className="relative">
                  {label}
                  {!!n && (
                    <span className="absolute -top-1 left-full ml-1 font-mono text-[11px] font-semibold tabular-nums text-[#6f2a0b]">{n}</span>
                  )}
                </span>
              </button>
            </div>
          );
        })}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[3px] left-0 flex justify-center transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.3,1)] motion-reduce:transition-none"
          style={{ width: `${100 / tabs.length}%`, transform: `translateX(${at * 100}%)` }}
        >
          <span
            className="h-[3px] rounded-full bg-pm-orange transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: tabs[at].under }}
          />
        </span>
      </div>
      {line}
      <Link
        href={settingsHref}
        aria-label="Settings"
        className="flex h-11 w-[52px] shrink-0 items-center justify-center rounded-full text-[#17140f] transition-transform active:scale-90 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange"
      >
        <SettingsIcon className="h-[22px] w-[22px]" />
      </Link>
    </div>
  );
}
