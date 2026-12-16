import type { CSSProperties } from "react";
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

/** Up to four overlapping bubbles, then a "+X" bubble for the rest. */
export function BubbleStack({ people, size = 30, youId, max = 4 }: { people: Who[]; size?: number; youId?: string; max?: number }) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className="flex items-center" role="img" aria-label={`${people.length} ${people.length === 1 ? "member" : "members"}`}>
      {shown.map((p, i) => (
        <Bubble key={p.id ?? p.name + i} who={p} size={size} you={!!youId && p.id === youId} className={i > 0 ? "-ml-2" : ""} />
      ))}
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
