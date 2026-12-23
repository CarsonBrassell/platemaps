import type { ReactNode } from "react";

/** What the input inside `PhoneSearchField` wears: the glass is the field. 16px, or iOS zooms. */
export const PHONE_SEARCH_INPUT =
  "h-full min-w-0 flex-1 bg-transparent text-base text-[#17140f] outline-none placeholder:text-[#4f4839]";

/** The phone app's search field: a glass capsule with an orange magnifier. */
export function PhoneSearchField({ children }: { children: ReactNode }) {
  return (
    <div className="pm-glass pm-search-field -mx-1 flex h-12 items-center gap-2.5 px-4">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-pm-orange-text">
        <circle cx="9" cy="9" r="5.6" />
        <path d="m13.2 13.2 3.6 3.6" />
      </svg>
      {children}
    </div>
  );
}
