"use client";

/**
 * Entry points for "Ask Plately" on phone Discover (SAMPLE). Five ways to put the same door on the page; each opens the
 * popup (PlatelyAsk) over Discover. The popup is only loaded when someone taps, because it carries a second map.
 */
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { PlatelyChar } from "@/components/mobile/PlatelyChar";
import { PhoneDiscoverFunnel, type DiscoverSlots } from "@/components/mobile/PhoneDiscoverFunnel";

const PlatelyAsk = dynamic(() => import("@/components/mobile/PlatelyAsk").then((m) => m.PlatelyAsk), { ssr: false });

const KEYFRAMES = `@keyframes peBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}@keyframes peRing{0%{transform:scale(1);opacity:.55}100%{transform:scale(1.55);opacity:0}}@keyframes peOpen{from{opacity:0;transform:scale(.94) translateY(24px)}}@keyframes peBlink{50%{opacity:0}}@keyframes peScan{0%{opacity:.7;transform:translate(-50%,-50%) scale(.2)}100%{opacity:0;transform:translate(-50%,-50%) scale(2.6)}}@keyframes peBubbleKeep{0%,100%{opacity:1}}@keyframes peBubble{0%,8%{opacity:0;transform:translateY(6px) scale(.94)}14%,78%{opacity:1;transform:none}86%,100%{opacity:0;transform:translateY(4px) scale(.96)}}@keyframes peWave{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(5deg)}}@media (prefers-reduced-motion:reduce){.pe-anim{animation:none!important}}`;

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
function CardEntry({ open }: { open: (q?: string) => void }) {
  return (
    <button type="button" onClick={() => open()} className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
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
function FloatEntry({ open }: { open: (q?: string) => void }) {
  return (
    <div className="pointer-events-none fixed right-4 z-40 flex items-center gap-3" style={{ bottom: "calc(var(--phone-nav-space, 5rem) + 12px)" }}>
      <Talk />
      <button type="button" onClick={() => open()} aria-label="Ask Plately what to eat" className="pointer-events-auto relative flex h-[68px] w-[68px] items-center justify-center rounded-full bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
        <span aria-hidden className="pe-anim absolute inset-0 rounded-full border-2 border-pm-orange" style={{ animation: "peRing 2.4s ease-out infinite" }} />
        <span className="absolute inset-0 rounded-full border-2 border-pm-orange" aria-hidden />
        <Face size={58} />
      </button>
    </div>
  );
}

/** 3. On the map itself, in the corner: the map is where the narrowing happens, so the door sits on it. */
function MapEntry({ open }: { open: (q?: string) => void }) {
  return (
    <button type="button" onClick={() => open()} aria-label="Ask Plately what to eat" className="absolute inset-0 z-10 flex items-end justify-end gap-2.5 bg-[#191c22]/35 p-3 text-left focus-visible:outline-2 focus-visible:outline-pm-orange">
      <Talk />
      <span className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full bg-white">
        <span aria-hidden className="pe-anim absolute inset-0 rounded-full border-2 border-pm-orange" style={{ animation: "peRing 2.4s ease-out infinite" }} />
        <span className="absolute inset-0 rounded-full border-2 border-pm-orange" aria-hidden />
        <Face size={62} />
      </span>
      <span className="mono-label pointer-events-none absolute left-3 top-3 rounded-full bg-pm-orange px-3 py-1.5 text-[11px] font-bold text-white">Tap to ask Plately</span>
    </button>
  );
}

/** 4. Beside the search bar: one orange pill, so search and "ask" sit together. */
function PillEntry({ open }: { open: (q?: string) => void }) {
  return (
    <button type="button" onClick={() => open()} aria-label="Ask Plately what to eat" className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-pm-orange py-0.5 pl-0.5 pr-4 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
      <span className="rounded-full bg-white p-0.5"><Face size={36} /></span>
      <span className="mono-label text-[11px] font-bold">Ask Plately</span>
    </button>
  );
}

/** 5. The main feature: the map up top with a scanner pulsing out of it, Plately standing on the edge of the card below, and
 *  things to try. The map is the real Discover map; the whole thing opens the popup. */
function HeroMapOverlay({ open }: { open: (q?: string) => void }) {
  return (
    <button type="button" onClick={() => open()} aria-label="Ask Plately what to eat" className="absolute inset-0 z-10 bg-gradient-to-t from-[#191c22]/70 via-transparent to-[#191c22]/20 text-left focus-visible:outline-2 focus-visible:outline-pm-orange">
      {[0, 1, 2].map((n) => (
        <span key={n} aria-hidden className="pe-anim absolute left-1/2 top-[44%] h-44 w-44 rounded-full border border-[#f3b894]" style={{ animation: `peScan 3.6s ease-out ${n * 1.2}s infinite`, opacity: 0 }} />
      ))}
      <span aria-hidden className="absolute left-1/2 top-[44%] h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
      <span className="mono-label absolute left-3 top-3 rounded-full bg-pm-orange px-3 py-1.5 text-[11px] font-bold text-white">Try it · Ask Plately</span>
    </button>
  );
}

const TRY = ["tacos near me", "date night ramen", "cheap breakfast burrito", "something spicy", "best pizza under $15"];
/** Types out one example after another in the field, so the card looks alive. */
function useTyped(list: string[]) {
  const [t, setT] = useState("");
  useEffect(() => {
    let i = 0, n = 0, dir = 1, to: ReturnType<typeof setTimeout>;
    const tick = () => {
      n += dir; setT(list[i].slice(0, n));
      if (dir === 1 && n >= list[i].length) { dir = -1; to = setTimeout(tick, 1400); return; }
      if (dir === -1 && n <= 0) { dir = 1; i = (i + 1) % list.length; to = setTimeout(tick, 350); return; }
      to = setTimeout(tick, dir === 1 ? 65 : 28);
    };
    to = setTimeout(tick, 600);
    return () => clearTimeout(to);
  }, [list]);
  return t;
}
function HeroCard({ open }: { open: (q?: string) => void }) {
  const typed = useTyped(TRY);
  return (
    <div className="relative px-1 pb-1 pt-1">
      <span className="pe-anim pointer-events-none absolute -top-[100px] right-[136px] z-20"><Talk /></span>
      <span aria-hidden className="pe-anim pointer-events-none absolute -top-[120px] right-2 z-20 block h-[140px] w-32" style={{ animation: "peWave 2.4s ease-in-out infinite", transformOrigin: "50% 100%" }}>
        <PlatelyChar mood="hello" className="h-[190px] w-32 -translate-y-[14px]" />
      </span>
      <div className="rounded-2xl bg-[#F7F4EC] p-3">
        <span className="font-display text-xl font-semibold leading-tight text-zinc-900">What are you craving?</span>
        <button type="button" onClick={() => open()} className="mt-2 flex min-h-12 w-full items-center justify-between rounded-full bg-white pl-4 pr-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
          <span className="truncate text-[15px] text-pm-grey-text">{typed}<span aria-hidden className="pe-anim ml-px inline-block h-4 w-px translate-y-0.5 bg-zinc-900" style={{ animation: "peBlink 1s steps(1) infinite" }} /></span>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pm-orange text-white">{ARROW}</span>
        </button>
        <div className="-mx-3 mt-2.5 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TRY.map((t) => (
            <button key={t} type="button" onClick={() => open(t)} className="mono-label min-h-9 shrink-0 rounded-full bg-white px-3.5 text-[11px] text-pm-orange-text focus-visible:outline-2 focus-visible:outline-pm-orange">{t}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

export const ENTRY_NAMES = ["", "Card under search", "Floating circle", "Circle on the map", "Pill beside search", "Plately on the card"];

/** What /m renders: Plately on the map (PhoneDiscoverHero). A craving typed there opens the same popup, already asked. */
export function PlatelyDiscover() {
  const [q, setQ] = useState<string | null>(null);
  const [gen, setGen] = useState(0); // "Ask again" remounts the popup in place; it used to reload the whole page
  const on = q !== null;
  const pushed = useRef(false);
  useEffect(() => { document.documentElement.style.overflow = on ? "hidden" : ""; return () => { document.documentElement.style.overflow = ""; }; }, [on]);
  /* Opening takes one history step, so the phone's back swipe closes Plately instead of leaving Discover. */
  const openAsk = (v: string) => { try { window.history.pushState({ ...(window.history.state ?? {}), plately: 1 }, ""); pushed.current = true; } catch { pushed.current = false; } setQ(v); };
  const finish = () => { pushed.current = false; (document.activeElement as HTMLElement | null)?.blur?.(); setQ(null); };
  const openFrom = (v?: unknown) => openAsk(typeof v === "string" ? v : "");
  const closeAsk = () => { if (pushed.current) window.history.back(); else finish(); };
  useEffect(() => {
    const onPop = () => { if (pushed.current) finish(); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  /* The app keeps its page alive in the background, so an old build can outlive a deploy: coming back after a while, load fresh. */
  const idle = useRef(false);
  useEffect(() => { idle.current = q === null; }, [q]);
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 10 * 60_000 && idle.current) window.location.reload();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  /* Coming back to Discover from a result lands on the step Plately pushed: step off it so Back keeps working. */
  useEffect(() => { if (window.history.state?.plately) window.history.back(); }, []);
  return (
    <>
      <style>{KEYFRAMES}</style>
      {/* The approved layout (sample 5): the map on top with Plately on it, the card with the text box and idea chips under it, and the Discover page as it was. The newer craving-bar hero is still in PhoneDiscoverHero; to try it again, pass `onAsk: openAsk, quiz: "off"` here instead. */}
      <PhoneDiscoverFunnel slots={{ mapOverlay: <HeroMapOverlay open={openFrom} />, afterMap: <HeroCard open={openFrom} />, quiz: "mapOnly", quizFirst: true, cravingsTitle: "Ask Plately", cravingsSub: "Tell him what you're craving. He finds your top 5." }} />
      {q !== null && <div className="pe-anim fixed inset-0 z-[70]" style={{ animation: "peOpen .32s cubic-bezier(.2,.9,.3,1) both" }}><PlatelyAsk key={gen} real autoQ={q} onClose={closeAsk} onAgain={() => { setQ(""); setGen((g) => g + 1); }} /></div>}
    </>
  );
}

export function PlatelyDiscoverSample({ variant, bare = false, real = false }: { variant: number; bare?: boolean; real?: boolean }) {
  const [on, setOn] = useState(false);
  const [auto, setAuto] = useState<string | undefined>(undefined);
  const open = (q?: unknown) => { setAuto(typeof q === "string" ? q : undefined); setOn(true); };
  useEffect(() => { document.documentElement.style.overflow = on ? "hidden" : ""; return () => { document.documentElement.style.overflow = ""; }; }, [on]);
  const slots: DiscoverSlots = {};
  if (variant === 1) slots.afterSearch = <CardEntry open={open} />;
  if (variant === 2) slots.afterSearch = <FloatEntry open={open} />;
  if (variant === 3) { slots.mapOverlay = <MapEntry open={open} />; slots.quiz = "mapOnly"; slots.cravingsTitle = "Ask Plately"; slots.cravingsSub = "Tap the map and tell him what you're craving. He finds your top 5."; }
  if (variant === 4) slots.searchRight = <PillEntry open={open} />;
  if (variant === 5) { slots.mapOverlay = <HeroMapOverlay open={open} />; slots.afterMap = <HeroCard open={open} />; slots.quiz = "mapOnly"; slots.quizFirst = true; slots.cravingsTitle = "Ask Plately"; slots.cravingsSub = "Tell him what you're craving. He finds your top 5."; }
  if (variant !== 3 && variant !== 5) slots.quiz = "off";
  return (
    <>
      <style>{KEYFRAMES}</style>
      <PhoneDiscoverFunnel slots={slots} />
      {!bare && <nav aria-label="Sample entry points" className="fixed right-2 top-3 z-30 flex items-center gap-1 rounded-full bg-black/80 px-1.5 py-1 text-white">
        
        {[1, 2, 3, 4, 5].map((n) => (
          <a key={n} href={`?v=${n}`} aria-label={`Sample ${n}: ${ENTRY_NAMES[n]}`} className={`flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs ${n === variant ? "bg-pm-orange" : "bg-white/15"}`}>{n}</a>
        ))}
      </nav>}
      {on && <div className="pe-anim fixed inset-0 z-[70]" style={{ animation: "peOpen .32s cubic-bezier(.2,.9,.3,1) both" }}><PlatelyAsk real={real} autoQ={auto} onClose={() => setOn(false)} /></div>}
    </>
  );
}
