"use client";

import { GlassSwitch } from "@/components/mobile/GlassSwitch";

export type Period = "week" | "all";

const PERIODS: ReadonlyArray<{ value: Period; label: string }> = [
  { value: "week", label: "This week" },
  { value: "all", label: "All time" },
];

/**
 * This week | All time on the Friends board, on the phone's glass switch.
 * Shown only to the account on lib/forMeGate.ts'
 * leaderboard-nudge list; everyone else's board has no switch and is all-time.
 */
export function PeriodToggle({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="mb-3 flex justify-center">
      <GlassSwitch label="Leaderboard period" options={PERIODS} active={value} onChange={onChange} />
    </div>
  );
}
