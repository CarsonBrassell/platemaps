"use client";

/**
 * Entry points for "Ask Plately" on phone Discover (SAMPLE). Five ways to put the same door on the page; each opens the
 * popup (PlatelyAsk) over Discover. The popup is only loaded when someone taps, because it carries a second map.
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { PlatelyChar } from "@/components/mobile/PlatelyChar";
import { PhoneDiscoverFunnel, type DiscoverSlots } from "@/components/mobile/PhoneDiscoverFunnel";

const PlatelyAsk = dynamic(() => import("@/components/mobile/PlatelyAsk").then((m) => m.PlatelyAsk), { ssr: false });

const KEYFRAMES = `@keyframes peBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}@keyframes peRing{0%{transform:scale(1);opacity:.55}100%{transform:scale(1.55);opacity:0}}@keyframes peBubble{0%,8%{opacity:0;transform:translateY(6px) scale(.94)}14%,78%{opacity:1;transform:none}86%,100%{opacity:0;transform:translateY(4px) scale(.96)}}@keyframes peWave{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(5deg)}}@media (prefers-reduced-motion:reduce){.pe-anim{animation:none!important}}`;

/** Plately's head and shoulders, cropped into a circle. */
function Face({ size, mood = "hello" as const }: { size: number; mood?: "hello" | "ask" | "idea" }) {
  return (
    <span className="relative block shrink-0 overflow-hidden rounded-full bg-[#FBE3D3]" style={{ width: size, height: size }}>
      <PlatelyChar mood={mood} className="absolute" style={{ width: size * 1.7, left: -size * 0.35, top: -size * 0.28 }} />
    </span>
  );
}

const LINES = ["type what you're craving", "hungry? ask me", "tacos? ramen? tell me", "I'll find your top 5", "what sounds good tonight?"];
/** Cycles Plately's line each time the bubble fades out, so he does not repeat himself. */
function useLine() {
  const [i, setI] = useState(0);
  return { text: LINES[i], onEnd: () => setI((n) => (n + 1) % LINES.length) };
}
function Talk({ tail = "right", className = "" }: { tail?: "right" | "bottom" | "left"; className?: string }) {
  const { text, onEnd } = useLine();
  return <span className={`pe-anim ${className}`} style={{ animation: "peBubble 9s ease-in-out infinite" }} onAnimationIteration={onEnd}><Bubble tail={tail}>{text}</Bubble></span>;
}

function Bubble({ children, className = "", tail = "right" }: { children: React.ReactNode; className?: string; tail?: "right" | "bottom" | "left" }) {
  return (
    <span className={`mono-label pointer-events-none relative block whitespace-nowrap rounded-2xl bg-zinc-900 px-3 py-2 text-[11px] leading-none text-white ${className}`}>
      {children}
      <span aria-hidden className={`absolute h-2.5 w-2.5 rotate-45 bg-zinc-900 ${tail === "right" ? "-right-1 top-1/2 -mt-[5px]" : tail === "left" ? "-left-1 top-1/2 -mt-[5px]" : "-bottom-1 right-5"}`} />
    </span>
  );
}

const ARROW = (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);

/** 1. A white card right under the search bar, with a fake text field: the most "type what you're craving" of the five. */
function CardEntry({ open }: { open: () => void }) {
  return (
    <button type="button" onClick={open} className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
      <span className="pe-anim shrink-0" style={{ animation: "peBob 2.6s ease-in-out infinite" }}><Face size={64} /></span>
      <span className="min-w-0 flex-1">
        <span className="mono-label block text-[10px] text-pm-orange-text">New · Ask Plately</span>
        <span className="block font-display text-lg font-semibold leading-tight text-zinc-900">What are you craving?</span>
        <span className="mt-2 flex min-h-10 items-center justify-between rounded-full bg-[#F7F4EC] pl-3.5 pr-1">
          <span className="truncate text-[15px] text-pm-grey-text">tacos near me under $15…</span>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-pm-orange text-white">{ARROW}</span>
        </span>
      </span>
    </button>
  );
}

/** 2. A circle that floats over the page, with Plately saying "type what you're craving" now and then. */
function FloatEntry({ open }: { open: () => void }) {
  return (
    <div className="pointer-events-none fixed right-4 z-40 flex items-center gap-3" style={{ bottom: "calc(var(--phone-nav-space, 5rem) + 12px)" }}>
      <Talk />
      <button type="button" onClick={open} aria-label="Ask Plately what to eat" className="pointer-events-auto relative flex h-[68px] w-[68px] items-center justify-center rounded-full bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
        <span aria-hidden className="pe-anim absolute inset-0 rounded-full border-2 border-pm-orange" style={{ animation: "peRing 2.4s ease-out infinite" }} />
        <span className="absolute inset-0 rounded-full border-2 border-pm-orange" aria-hidden />
        <Face size={58} />
      </button>
    </div>
  );
}

/** 3. On the map itself, in the corner: the map is where the narrowing happens, so the door sits on it. */
function MapEntry({ open }: { open: () => void }) {
  return (
    <div className="pointer-events-none absolute bottom-2 right-2 z-10 flex items-center gap-2.5">
      <Talk />
      <button type="button" onClick={open} aria-label="Ask Plately what to eat" className="pointer-events-auto relative flex h-16 w-16 items-center justify-center rounded-full bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
        <span className="absolute inset-0 rounded-full border-2 border-pm-orange" aria-hidden />
        <Face size={54} />
      </button>
    </div>
  );
}

/** 4. Beside the search bar: one orange pill, so search and "ask" sit together. */
function PillEntry({ open }: { open: () => void }) {
  return (
    <button type="button" onClick={open} aria-label="Ask Plately what to eat" className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-pm-orange py-0.5 pl-0.5 pr-4 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
      <span className="rounded-full bg-white p-0.5"><Face size={36} /></span>
      <span className="mono-label text-[11px] font-bold">Ask Plately</span>
    </button>
  );
}

/** 5. Plately stands on the edge of the "Find your cravings" card and waves, bubble beside him. */
function PeekEntry({ open }: { open: () => void }) {
  return (
    <div className="relative -mb-1 flex h-[92px] items-end justify-end pr-4">
      <Talk className="absolute bottom-[34px] right-[112px]" />
      <button type="button" onClick={open} aria-label="Ask Plately what to eat" className="relative h-[92px] w-24 focus-visible:outline-2 focus-visible:outline-pm-orange">
        <span className="pe-anim absolute inset-x-0 bottom-0" style={{ animation: "peWave 2.4s ease-in-out infinite", transformOrigin: "50% 100%" }}>
          <PlatelyChar mood="hello" className="h-[150px] w-24 translate-y-[58px]" />
        </span>
      </button>
    </div>
  );
}

export const ENTRY_NAMES = ["", "Card under search", "Floating circle", "Circle on the map", "Pill beside search", "Plately on the card"];

export function PlatelyDiscoverSample({ variant }: { variant: number }) {
  const [on, setOn] = useState(false);
  const open = () => setOn(true);
  useEffect(() => { document.documentElement.style.overflow = on ? "hidden" : ""; return () => { document.documentElement.style.overflow = ""; }; }, [on]);
  const slots: DiscoverSlots = {};
  if (variant === 1) slots.afterSearch = <CardEntry open={open} />;
  if (variant === 2) slots.afterSearch = <FloatEntry open={open} />;
  if (variant === 3) slots.mapOverlay = <MapEntry open={open} />;
  if (variant === 4) slots.searchRight = <PillEntry open={open} />;
  if (variant === 5) slots.cravingsTop = <PeekEntry open={open} />;
  return (
    <>
      <style>{KEYFRAMES}</style>
      <PhoneDiscoverFunnel slots={slots} />
      <nav aria-label="Sample entry points" className="fixed right-2 top-3 z-30 flex items-center gap-1 rounded-full bg-black/80 px-1.5 py-1 text-white">
        
        {[1, 2, 3, 4, 5].map((n) => (
          <a key={n} href={`?v=${n}`} aria-label={`Sample ${n}: ${ENTRY_NAMES[n]}`} className={`flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs ${n === variant ? "bg-pm-orange" : "bg-white/15"}`}>{n}</a>
        ))}
      </nav>
      {on && <PlatelyAsk onClose={() => setOn(false)} />}
    </>
  );
}
