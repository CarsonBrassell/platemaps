"use client";

import { useNotifications } from "@/lib/notifications";

/**
 * The unread notification count: a small red pill, capped at "9+". Used on
 * the notification bell and on the nav's Profile slot — Profile only, never
 * Friends, for the reason NavDot gives above. Renders nothing at zero.
 *
 * With a `label` it announces itself (a nav link whose own text is just
 * "Profile"); without one it is decorative, for a control whose aria-label
 * already carries the count.
 */
export function NavCount({
  count,
  label,
  className = "",
}: {
  count: number;
  label?: string;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <span
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
      className={`flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-pm-red px-1 font-mono text-[10px] font-semibold leading-none text-white ${className}`}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

/** Profile slot's count, wired to the shared notification store. */
export function NotificationCount({ className = "" }: { className?: string }) {
  const { badgeCount: unreadCount } = useNotifications();
  return (
    <NavCount
      count={unreadCount}
      label={`${unreadCount} new ${unreadCount === 1 ? "notification" : "notifications"}`}
      className={className}
    />
  );
}

/**
 * The unread marker on a nav slot. Whether it shows is decided by
 * `useNavAlerts` (src/lib/navAlerts.ts); this file only decides how it looks.
 *
 * A dot rather than a count, in both bodies: the number isn't the point, and a
 * bare integer beside "Friends" reads as a friend count, which this product
 * never displays.
 *
 * `role="status"` with a real label rather than `aria-hidden`, because to a
 * screen reader the dot *is* the whole message — there is no visible text
 * saying what is waiting.
 */
export function NavDot({ label, className = "" }: { label: string; className?: string }) {
  return (
    <span
      role="status"
      aria-label={label}
      className={`h-1.5 w-1.5 shrink-0 rounded-full bg-pm-red ${className}`}
    />
  );
}
