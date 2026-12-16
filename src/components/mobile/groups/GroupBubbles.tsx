import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { avatarPalette } from "@/lib/format";

type Who = { id?: string; name: string; avatarUrl?: string };

/** Round avatar: the real photo when there is one, the first letter otherwise. "You" wears an orange ring. */
export function Bubble({
  who,
  size,
  you = false,
  ring,
  className = "",
}: {
  who: Who;
  size: number;
  you?: boolean;
  ring?: { color: string; width: number };
  className?: string;
}) {
  const style: CSSProperties = {
    width: size,
    height: size,
    boxShadow: `0 0 0 ${ring?.width ?? 2}px ${ring?.color ?? (you ? "var(--pm-orange, #c9591f)" : "#fff")}`,
  };
  return who.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={who.avatarUrl} alt="" style={style} className={`shrink-0 rounded-full object-cover ${className}`} />
  ) : (
    <span
      aria-hidden="true"
      style={{ ...style, fontSize: Math.round(size * 0.4) }}
      className={`flex shrink-0 items-center justify-center rounded-full font-mono font-medium uppercase text-white ${avatarPalette(who.name).avatarBg} ${className}`}
    >
      {who.name.trim().charAt(0)}
    </span>
  );
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/** Round avatar that opens the person's profile. Never put one inside another link. */
export function BubbleLink({
  who,
  size,
  you = false,
  ring,
  className = "",
}: {
  who: Who & { id: string };
  size: number;
  you?: boolean;
  ring?: { color: string; width: number };
  className?: string;
}) {
  return (
    <Link href={`/m/u/${who.id}`} aria-label={who.name} className={`shrink-0 rounded-full ${FOCUS} ${className}`}>
      <Bubble who={who} size={size} you={you} ring={ring} />
    </Link>
  );
}

/** A person's name as text that opens their profile. Looks like the text around it. */
export function PersonLink({ id, children, className = "" }: { id: string; children: ReactNode; className?: string }) {
  return (
    <Link href={`/m/u/${id}`} className={`rounded-sm hover:underline hover:underline-offset-[3px] ${FOCUS} ${className}`}>
      {children}
    </Link>
  );
}

/**
 * Up to four overlapping bubbles, then a "+X" bubble for the rest. With `link`, each face opens that
 * person's profile; leave it off where the stack already sits inside another link.
 */
export function BubbleStack({ people, size = 30, youId, max = 4, link = false }: { people: Who[]; size?: number; youId?: string; max?: number; link?: boolean }) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  const label = `${people.length} ${people.length === 1 ? "member" : "members"}`;
  return (
    <span className="flex items-center" {...(link ? { role: "group" } : { role: "img" })} aria-label={label}>
      {shown.map((p, i) =>
        link && p.id ? (
          <BubbleLink key={p.id} who={{ ...p, id: p.id }} size={size} you={!!youId && p.id === youId} className={i > 0 ? "-ml-2" : ""} />
        ) : (
          <Bubble key={p.id ?? p.name + i} who={p} size={size} you={!!youId && p.id === youId} className={i > 0 ? "-ml-2" : ""} />
        ),
      )}
      {rest > 0 && (
        <span
          aria-hidden="true"
          style={{ width: size, height: size, fontSize: Math.round(size * 0.36), boxShadow: "0 0 0 2px #fff" }}
          className="-ml-2 flex shrink-0 items-center justify-center rounded-full bg-pm-grey-tint font-mono font-medium text-pm-grey-text"
        >
          +{rest}
        </span>
      )}
    </span>
  );
}
