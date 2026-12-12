"use client";

export type Period = "week" | "all";

const PERIODS: ReadonlyArray<{ value: Period; label: string }> = [
  { value: "week", label: "This week" },
  { value: "all", label: "All time" },
];

/**
 * This week | All time on the Friends board. A segmented filter on a tan
 * track with a white selected segment, the same control as the site board's
 * window switch (components/feed/Leaderboard.tsx): a local filter, one rank
 * below a screen's own tabs. Shown only to the account on lib/forMeGate.ts'
 * leaderboard-nudge list; everyone else's board has no switch and is all-time.
 */
export function PeriodToggle({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div role="tablist" aria-label="Leaderboard period" className="mb-2 flex rounded-full bg-pm-grey-tint p-1">
      {PERIODS.map((p) => (
        <button
          key={p.value}
          type="button"
          role="tab"
          aria-selected={value === p.value}
          onClick={() => onChange(p.value)}
          className={`min-h-9 flex-1 whitespace-nowrap rounded-full px-2 font-mono text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${
            value === p.value ? "bg-white text-zinc-900" : "text-pm-grey-text hover:text-zinc-900"
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
