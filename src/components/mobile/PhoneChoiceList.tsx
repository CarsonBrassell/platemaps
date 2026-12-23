"use client";

/**
 * Pick one of a few: one white list, a hairline between rows, a check on the one
 * you picked. For choices that are sentences rather than single words, which as
 * pills wrapped into a pile.
 */
export function PhoneChoiceList<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is being chosen, for screen readers. */
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="overflow-hidden rounded-[22px] bg-white">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`relative flex min-h-[46px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-[15px] text-[#17140f] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange ${
              on ? "font-semibold" : ""
            }`}
          >
            {i > 0 && <span aria-hidden="true" className="absolute inset-x-4 top-0 h-px bg-[#eee8dc]" />}
            {o.label}
            <span
              aria-hidden="true"
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                on ? "bg-pm-orange text-white" : "shadow-[inset_0_0_0_1.5px_#cfc5b2]"
              }`}
            >
              {on && (
                <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5.5 10.4 3 3 6-6.6" />
                </svg>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
