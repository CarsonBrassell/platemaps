"use client";

import { useEffect, useMemo, useRef } from "react";
import { usePathname } from "next/navigation";
import { FlavorConstellation } from "@/components/mobile/FlavorConstellation";
import { closeFlavorFlash, flavorCountLine, useFlavorFlash, type FlashPlan } from "@/lib/flavorFlash";
import { FLASH, type FlavorFlashSpec } from "@/lib/flavorFlashTiming";

/**
 * The flavor flash, one component for the phone tree and the web.
 *
 * About 3 seconds of cream over everything (feed and nav): the dish name, the
 * poster's own wheel with the dish's flavors growing, "+N flavors", then the
 * overlay leaves and the feed is underneath. Tap anywhere (or Escape) skips.
 * The wheel never moves or zooms. Mounted by `PhoneShell` for /m and by
 * `WebFlavorFlash` for everything else, so it outlives the composer's
 * navigation to the feed. See lib/flavorFlash for what it is shown and why.
 *
 * One rAF loop owns the clock: it sets the overlay's opacity and the line's
 * rise (opacity and transform only) and hands the same instant to the wheel.
 * Reduced motion skips the growth: the grown wheel is shown for a beat.
 */

const ease = (v: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3);

function Flash({ plan }: { plan: FlashPlan }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLParagraphElement>(null);
  const spec = useMemo<FlavorFlashSpec>(() => ({ before: plan.before, names: plan.names, bumps: plan.bumps, drive: { current: null } }), [plan]);

  useEffect(() => {
    const root = rootRef.current, stage = stageRef.current, line = lineRef.current;
    if (!root || !stage || !line) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = (t: number) => {
      root.style.opacity = String(ease(t / FLASH.IN) * (1 - ease((t - FLASH.OUT0) / (FLASH.OUT1 - FLASH.OUT0))));
      stage.style.transform = `scale(${0.97 + 0.03 * ease(t / 320)})`;
      const lp = ease((t - FLASH.LINE0) / FLASH.LINED);
      line.style.opacity = String(lp);
      line.style.transform = `translateY(${8 * (1 - lp)}px)`;
      spec.drive.current?.(t);
    };
    if (reduced) {
      root.style.opacity = "1";
      stage.style.transform = "none";
      line.style.opacity = "1";
      spec.drive.current?.(FLASH.RT);
      const done = setTimeout(closeFlavorFlash, FLASH.RMHOLD);
      return () => clearTimeout(done);
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = now - t0;
      if (t >= FLASH.END) { closeFlavorFlash(); return; }
      frame(t);
      raf = requestAnimationFrame(step);
    };
    frame(0);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [spec]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeFlavorFlash(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      ref={rootRef}
      onClick={closeFlavorFlash}
      data-flavor-flash
      className="fixed inset-0 z-[70] flex cursor-pointer flex-col items-center justify-center bg-[#F7F4EC] px-3 pb-6"
      style={{ opacity: 0 }}
    >
      <p role="status" className="sr-only">
        {`${plan.dishName}: ${flavorCountLine(plan.names.length)} on your flavor wheel`}
      </p>
      <div ref={stageRef} aria-hidden="true" className="flex w-full flex-col items-center">
        <h2 className="font-display mb-1 max-w-full px-6 text-center text-[26px] font-semibold leading-[1.15] text-zinc-900">
          {plan.dishName}
        </h2>
        <div className="w-full" style={{ maxWidth: "min(94%, 58vh, 540px)" }}>
          <FlavorConstellation data={plan.after} flash={spec} />
        </div>
        <p ref={lineRef} className="font-display mt-0.5 h-[34px] text-center text-[22px] font-semibold leading-[1.15] text-zinc-900" style={{ opacity: 0 }}>
          <span className="font-mono text-[20px] text-pm-orange-text">{flavorCountLine(plan.names.length).split(" ")[0]}</span>{" "}
          {flavorCountLine(plan.names.length).split(" ").slice(1).join(" ")}
        </p>
      </div>
    </div>
  );
}

/** Renders nothing until a flash is opened. */
export function FlavorFlash() {
  const plan = useFlavorFlash();
  return plan ? <Flash plan={plan} /> : null;
}

/** The web mount (root layout). The phone tree has its own, inside `.pm-phone-shell`. */
export function WebFlavorFlash() {
  const path = usePathname();
  if (path === "/m" || path.startsWith("/m/")) return null;
  return <FlavorFlash />;
}
