"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PlatelyChar, foodFromText, type FoodKind, type Mood } from "@/components/mobile/PlatelyChar";
import { PhoneClockFade } from "@/components/mobile/PhoneClockFade";

const TRY = [
  ["Tacos", "Tacos near me"],
  ["Pizza", "Pizza under $15"],
  ["Ramen", "Date night ramen"],
] as const;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

async function glideToTop(s: HTMLElement) {
  if (calm()) {
    s.scrollTop = 0;
    return;
  }
  const from = s.scrollTop;
  const ms = Math.min(900, 520 + from * 0.35);
  const began = performance.now();
  /* Stops a flick that is still running from fighting the glide. */
  s.style.overflow = "hidden";
  try {
    for (;;) {
      const t = Math.min(1, (performance.now() - began) / ms);
      s.scrollTop = from * Math.pow(1 - t, 3.2);
      if (t === 1) return;
      await new Promise(requestAnimationFrame);
    }
  } finally {
    s.style.overflow = "";
  }
}

/**
 * The top of phone Discover (Calvin, 2026-12-22): the map runs up behind the clock,
 * Plately stands on the craving bar at the foot of it, and the bar docks under the
 * camera as the page scrolls. Tapping it from anywhere glides back up to the map
 * first, so asking always happens where the answers land.
 *
 * Returns siblings, not a box: the bar is `sticky`, and it has to stick for the
 * length of the page rather than the length of this.
 */
export function PhoneDiscoverHero({
  map,
  onAsk,
  startText = "",
  onClear,
  match,
}: {
  map: ReactNode;
  /** Send the craving to Plately. */
  onAsk: (q: string) => void;
  /** A search handed over from the feed. */
  startText?: string;
  onClear?: () => void;
  /** The restaurant somebody seems to be typing the name of, so a name still opens its page. */
  match: (typed: string) => { id: string; name: string } | null;
}) {
  const heroRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const manRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(startText);
  const [seenStart, setSeenStart] = useState(startText);
  if (seenStart !== startText) {
    setSeenStart(startText);
    setText(startText);
  }
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(!!startText);
  const [food, setFood] = useState<FoodKind | null>(null);
  const [moving, setMoving] = useState(false);
  /** Where the bar is: over the map, docked with map behind it, or docked over the page. */
  const [at, setAt] = useState<"map" | "docked" | "page">("map");
  const gliding = useRef(false);
  const live = useRef({ on, busy });
  useEffect(() => {
    live.current = { on, busy };
  }, [on, busy]);

  const scroller = () => barRef.current?.closest<HTMLElement>(".pm-phone-content") ?? null;

  /* Written straight to the elements: this runs on every frame of a scroll. */
  useEffect(() => {
    const s = scroller();
    const bar = barRef.current;
    const hero = heroRef.current;
    const man = manRef.current;
    if (!s || !bar || !hero || !man) return;
    let still: ReturnType<typeof setTimeout> | undefined;
    const draw = () => {
      const y = s.scrollTop;
      const top = parseFloat(getComputedStyle(bar).top) || 0;
      const run = Math.max(1, hero.offsetHeight - 70 - top);
      const p = Math.min(1, Math.max(0, y / run));
      man.style.transform = `translateY(${Math.max(0, p - 0.45) * 190}px) scale(${1 - 0.42 * p})`;
      man.style.opacity = p > 0.95 ? "0" : "1";
      bar.dataset.face = p > 0.86 ? "1" : "";
      setAt(p < 0.86 ? "map" : y < hero.offsetHeight - top - 20 ? "docked" : "page");
    };
    const onScroll = () => {
      draw();
      setMoving(true);
      clearTimeout(still);
      still = setTimeout(() => setMoving(false), 160);
      if (!gliding.current && live.current.on && !live.current.busy && s.scrollTop > 24) inputRef.current?.blur();
    };
    draw();
    s.addEventListener("scroll", onScroll, { passive: true });
    const size = new ResizeObserver(draw);
    size.observe(s);
    return () => {
      clearTimeout(still);
      size.disconnect();
      s.removeEventListener("scroll", onScroll);
    };
  }, []);

  async function toMap() {
    const s = scroller();
    if (!s || s.scrollTop < 2 || gliding.current) return;
    gliding.current = true;
    await glideToTop(s);
    gliding.current = false;
  }

  async function ask(raw: string) {
    const q = raw.trim().slice(0, 120);
    if (!q) {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    if (live.current.busy) return;
    setText(q);
    setFood(foodFromText(q));
    setBusy(true);
    live.current.busy = true;
    inputRef.current?.blur();
    await toMap();
    await wait(calm() ? 60 : 500);
    onAsk(q);
    setAsked(true);
    setOn(false);
    setBusy(false);
  }

  function clear() {
    setText("");
    setAsked(false);
    setFood(null);
    onClear?.();
    inputRef.current?.focus({ preventScroll: true });
  }

  const mood: Mood = moving ? "run" : busy ? "look" : asked && food ? "cheer" : on ? "ask" : "hello";
  const typed = text.trim();
  const hit = on && !busy && !asked && typed.length > 1 ? match(typed) : null;
  const say = on && !busy && at === "map" && (typed === "" || !!hit);
  /* Keeps the keyboard up while a suggestion is being tapped. */
  const hold = { onPointerDown: (e: React.PointerEvent) => e.preventDefault(), onMouseDown: (e: React.MouseEvent) => e.preventDefault() };

  return (
    <>
      <section ref={heroRef} data-feed-hero="" aria-label="Map" className="pm-photo-top pm-ask-hero">
        {map}
      </section>
      <PhoneClockFade watch="map" />
      <div ref={barRef} className="pm-ask-bar" data-at={at}>
        <span aria-hidden="true" className="pm-ask-fade" />
        <div ref={manRef} aria-hidden="true" className="pm-ask-man">
          <PlatelyChar mood={mood} food={mood === "cheer" ? food : null} />
        </div>
        <div className="pm-ask-say" data-on={say || undefined} inert={!say} {...hold}>
          {hit ? (
            <Link href={`/m/restaurant/${hit.id}`} className="flex min-h-11 min-w-0 items-center gap-1.5 px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange">
              <span className="truncate font-display text-[16px] font-semibold text-[#17140f]">{hit.name}</span>
              <span aria-hidden="true" className="shrink-0 text-pm-orange-text">→</span>
            </Link>
          ) : (
            TRY.map(([word, q]) => (
              <button key={word} type="button" aria-label={q} onClick={() => void ask(q)} className="min-h-11 rounded-full px-[11px] text-[15.5px] font-semibold text-pm-orange-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange">
                {word}
              </button>
            ))
          )}
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
          className="pm-glass pm-ask-field"
          data-focus={on || undefined}
        >
          <span aria-hidden="true" className="pm-ask-face">
            <span>
              <PlatelyChar mood="hello" />
            </span>
          </span>
          <input
            ref={inputRef}
            value={text}
            maxLength={120}
            aria-label="What are you craving?"
            placeholder="What are you craving?"
            autoComplete="off"
            enterKeyHint="search"
            onChange={(e) => {
              setText(e.target.value);
              setAsked(false);
            }}
            onFocus={(e) => {
              if (asked) e.currentTarget.select();
              setOn(true);
              void toMap();
            }}
            onBlur={() => {
              if (!live.current.busy) setOn(false);
            }}
          />
          {asked && text ? (
            <button type="button" onClick={clear} aria-label="Clear" className="text-[#2b261d]">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          ) : (
            <button type="submit" aria-label="Ask Plately" className="bg-pm-orange text-white">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
            </button>
          )}
        </form>
      </div>
    </>
  );
}
