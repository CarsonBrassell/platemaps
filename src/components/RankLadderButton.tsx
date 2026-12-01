"use client";

import { useState, type ReactNode } from "react";
import { RankLadderModal } from "@/components/RankLadderModal";

/**
 * Makes a rank display on someone else's profile tappable: it opens
 * `RankLadderModal` on their current rank. A client island so the server
 * profile pages (web `/u/[id]`, phone `PhoneProfileCard`) can stay server
 * components. Your own profile opens the same sheet from `RankRing`.
 */
export function RankLadderButton({
  points,
  name,
  rankTitle,
  className = "",
  children,
}: {
  points: number;
  /** Whose rank it is; the sheet speaks about them in the third person. */
  name: string;
  rankTitle: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${rankTitle}. See all ranks.`}
        className={`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className}`}
      >
        {children}
      </button>
      {open && <RankLadderModal points={points} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}
