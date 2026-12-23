"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PlatelyChar, foodFromText, type FoodKind, type Mood } from "@/components/mobile/PlatelyChar";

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
 * The top of phone Discover (Calvin, 2026-12-22): the craving bar holds under the
 * camera for the whole page, two pieces of glass like the Feed bar's, with the map
 * running behind it and the clock. Plately stands at the foot of the map and his
 * face moves into the bar once he has scrolled past. Tapping the bar glides back up
 * to the map first, so asking always happens where the answers land.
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
  /** What is behind the bar. */
  const [at, setAt] = useState<"map" | "page">("map");
  /** At the top of the page, where Plately and what he says are in view. */
  const [atTop, setAtTop] = useState(true);
  const gliding = useRef(false);
  const live = useRef({ on, busy });
  useEffect(() => {
    live.current = { on, busy };
  }, [on, busy]);

  const scroller = () => barRef.current?.closest<HTMLElement>(".pm-phone-content") ?? null;

  useEffect(() => {
    const s = scroller();
    const bar = barRef.current;
    const hero = heroRef.current;
    if (!s || !bar || !hero) return;
    let still: ReturnType<typeof setTimeout> | undefined;
    const draw = () => {
      const y = s.scrollTop;
      const foot = hero.offsetHeight - (parseFloat(getComputedStyle(bar).top) || 0);
      /* He is 113px tall: his face is in one place or the other, never both. */
      bar.dataset.face = y > foot - 125 ? "1" : "";
      setAt(y < foot - 26 ? "map" : "page");
      setAtTop(y < 30);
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
  const say = on && !busy && atTop && (typed === "" || !!hit);
  /* Keeps the keyboard up while a suggestion is being tapped. */
  const hold = { onPointerDown: (e: React.PointerEvent) => e.preventDefault(), onMouseDown: (e: React.MouseEvent) => e.preventDefault() };

  return (
    <>
      <div ref={barRef} className="pm-ask-bar" data-at={at}>
        <form
          id="pm-ask-form"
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
              // Tapping into the bar starts Plately (his own box, keyboard up, the ideas still there); the bar stays for a handed-over search.
              if (!asked && !live.current.busy && !text.trim()) { e.currentTarget.blur(); onAsk(""); return; }
              if (asked) e.currentTarget.select();
              setOn(true);
              void toMap();
            }}
            onBlur={() => {
              if (!live.current.busy) setOn(false);
            }}
          />
        </form>
        {asked && text ? (
          <button type="button" onClick={clear} aria-label="Clear" className="pm-glass pm-ask-go text-[#2b261d]">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        ) : (
          <button type="submit" form="pm-ask-form" aria-label="Ask Plately" className="pm-glass pm-ask-go text-pm-orange-text">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
          </button>
        )}
      </div>
      <section ref={heroRef} aria-label="Map" className="pm-photo-top pm-ask-hero">
        {map}
        <div aria-hidden="true" className="pm-ask-man">
          <PlatelyChar mood={mood} food={mood === "cheer" ? food : null} />
        </div>
        {/* Plately himself is a way in: a tap on him starts Plately (empty, ready to type). It used to fall through to the map underneath. */}
        <button type="button" aria-label="Ask Plately" onClick={() => onAsk("")} className="absolute bottom-1 left-[22px] z-[3] h-[124px] w-[104px] rounded-2xl focus-visible:outline-2 focus-visible:outline-pm-orange" style={{ touchAction: "manipulation" }} />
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
      </section>
    </>
  );
}
