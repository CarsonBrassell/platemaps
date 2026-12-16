"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bubble } from "./GroupBubbles";

type Who = { id: string; name: string; avatarUrl?: string };

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/* Cluster slots: [left, top, size] inside a 202x96 box. Biggest in the middle, like an iMessage
   group photo. Up to eight faces; past eight, the last slot becomes "+N". */
const SLOTS: [number, number, number][] = [
  [74, 18, 56],
  [30, 34, 42],
  [134, 12, 40],
  [36, 0, 32],
  [128, 56, 36],
  [0, 22, 30],
  [172, 44, 30],
  [100, 70, 26],
];

function Cluster({ joined, youId }: { joined: Who[]; youId?: string }) {
  const fits = joined.length <= SLOTS.length;
  const shown = fits ? joined : joined.slice(0, SLOTS.length - 1);
  const extra = joined.length - shown.length;
  return (
    <span className="relative block h-[96px] w-[202px] shrink-0" aria-hidden="true">
      {shown.map((w, i) => {
        const [l, t, sz] = SLOTS[i];
        return (
          <span key={w.id} className="absolute rounded-full ring-2 ring-[#F7F4EC]" style={{ left: l, top: t, zIndex: 10 - i }}>
            <Bubble who={w} size={sz} you={!!youId && w.id === youId} />
          </span>
        );
      })}
      {extra > 0 && (() => {
        const [l, t, sz] = SLOTS[SLOTS.length - 1];
        return (
          <span
            className="absolute flex items-center justify-center rounded-full bg-pm-grey-tint font-mono text-[12px] font-bold text-pm-charcoal ring-2 ring-[#F7F4EC]"
            style={{ left: l, top: t, width: sz, height: sz, zIndex: 1 }}
          >
            +{extra}
          </span>
        );
      })()}
    </span>
  );
}

function PeopleSheet({ title, people, tag, youId, onClose }: { title: string; people: Who[]; tag?: string; youId?: string; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // A dropdown under the cluster, not a bottom sheet (Calvin, 2026-12-15).
  return (
    <>
      <button type="button" aria-label="Close list" onClick={onClose} className="fixed inset-0 z-40 cursor-default" tabIndex={-1} />
      <div
        ref={panel}
        role="dialog"
        aria-label={title}
        tabIndex={-1}
        className="absolute left-1/2 top-full z-50 mt-1 flex max-h-[50dvh] w-72 -translate-x-1/2 flex-col rounded-2xl bg-zinc-900 p-1.5 text-white outline-none"
      >
        <p className="px-2.5 pb-1 pt-1.5 font-mono text-[11px] font-bold uppercase tracking-wide text-zinc-400">
          {title} &middot; {people.length}
        </p>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {people.map((w) => (
            <li key={w.id}>
              <Link href={`/m/u/${w.id}`} className={`flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 py-1.5 ${FOCUS}`}>
                <Bubble who={w} size={30} you={!!youId && w.id === youId} />
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] font-medium">{w.name}</span>
                {tag && <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px] text-zinc-300">{tag}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/**
 * iMessage-style member cluster: up to eight overlapping avatars of different sizes, the last slot
 * becoming "+N" when there are more members than fit. Tapping it opens the full member list, where
 * every name links to its profile. The leader also gets a "Pending · N" pill (only when N > 0) that
 * opens the invitees. Pass `pending` only for the leader.
 */
export function GroupPeople({ joined, pending = [], youId }: { joined: Who[]; pending?: Who[]; youId?: string }) {
  const [open, setOpen] = useState<"members" | "pending" | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return (
    <>
      <div className="relative flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={() => setOpen(open === "members" ? null : "members")}
          aria-label={`${joined.length} members, show all`}
          className={`rounded-2xl ${FOCUS}`}
        >
          <Cluster joined={joined} youId={youId} />
        </button>
        {pending.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen(open === "pending" ? null : "pending")}
            className={`flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full bg-pm-grey-tint px-3 text-[12px] font-bold text-pm-charcoal ${FOCUS}`}
          >
            Pending <span className="font-mono">&middot; {pending.length}</span>
          </button>
        )}
        {open === "members" && <PeopleSheet title="Members" people={joined} youId={youId} onClose={close} />}
        {open === "pending" && <PeopleSheet title="Pending" people={pending} tag="Invited" onClose={close} />}
      </div>
    </>
  );
}
