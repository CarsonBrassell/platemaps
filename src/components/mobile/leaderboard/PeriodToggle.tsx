"use client";

export type Period = "week" | "all";

const PERIODS: ReadonlyArray<{ value: Period; label: string }> = [
  { value: "week", label: "This week" },
  { value: "all", label: "All time" },
];

/**
 * This week | All time on the Friends board: two plain words, the current one
 * bold and black. No track or pill, so it stays quieter than the podium.
 * Shown only to the account on lib/forMeGate.ts'
 * leaderboard-nudge list; everyone else's board has no switch and is all-time.
 */
export function PeriodToggle({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div role="tablist" aria-label="Leaderboard period" className="-mt-1.5 flex justify-center gap-2">
      {PERIODS.map((p) => {
        const on = p.value === value;
        return (
          <button
            key={p.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(p.value)}
            className={`grid min-h-11 place-items-center rounded-lg px-3 text-[15px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange ${
              on ? "font-bold text-[#17140f]" : "font-medium text-pm-grey-text"
            }`}
          >
            <span className="[grid-area:1/1]">{p.label}</span>
            {/* Holds the bold width, so choosing one never nudges the other. */}
            <span aria-hidden="true" className="invisible font-bold [grid-area:1/1]">
              {p.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
