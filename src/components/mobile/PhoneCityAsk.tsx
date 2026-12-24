"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Dialog } from "@/components/feed/Dialog";
import { anotherDialogOpen } from "@/lib/anotherDialog";
import { useAuth } from "@/lib/auth";
import { currentPosition, geoPermission } from "@/lib/geoClient";
import { MARKETS, marketAt, parseMarket, readMarket, writeMarket, type Market } from "@/lib/market";
import { useMarket } from "@/lib/useMarket";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const PRIMARY = `min-h-11 w-full rounded-full bg-pm-orange px-5 text-sm font-medium text-[#F7F4EC] transition-transform active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS}`;
const QUIET = `flex min-h-11 w-full items-center justify-center rounded-full text-sm text-zinc-700 ${FOCUS}`;

/** The city this device was last asked about, kept while it is still there. */
const ASKED_KEY = "pm_city_asked";
/* Sign-in, legal and the composer: nobody mid-form is asked about a trip. */
const QUIET_PREFIXES = [
  "/m/account",
  "/m/post",
  "/m/terms",
  "/m/privacy",
  "/m/forgot-password",
  "/m/reset-password",
  "/m/verify-email",
];
/* The splash holds 2.4s over everything; a sheet sliding in under it is never seen arriving. */
const SHOW_DELAY_MS = 2600;
/* The app stays alive in the background for days, so coming back to it counts
   as opening it, at most this often. */
const RECHECK_MS = 10 * 60_000;
/* A fix vaguer than this (a browser guessing from its IP address) can name the wrong city. */
const MAX_ACCURACY_M = 25_000;

function readAsked(): Market | null {
  try {
    const v = window.localStorage.getItem(ASKED_KEY);
    return v ? parseMarket(v) : null;
  } catch {
    return null;
  }
}

function writeAsked(city: Market | null) {
  try {
    if (city) window.localStorage.setItem(ASKED_KEY, city);
    else window.localStorage.removeItem(ASKED_KEY);
  } catch {
    /* Private mode: it may ask again next open. */
  }
}

/**
 * "You're in Denver. Switch?" (Calvin, 2026-12-23), on opening the app in a
 * city other than the one it is showing.
 *
 * - Only for a phone that already shares its location. It reads the permission
 *   first and never raises the system prompt.
 * - The position is compared here, on the device, and goes nowhere.
 * - It never switches by itself, and it asks once per visit: either answer is
 *   kept until the phone is seen outside that city, so staying in San Diego
 *   from a Denver hotel is asked about once, and the next trip asks again.
 *
 * Changing it later is phone Settings, "Your city".
 */
export function PhoneCityAsk({ onSwitch }: { onSwitch: () => void }) {
  const pathname = usePathname() ?? "";
  const market = useMarket();
  const { account, loading } = useAuth();
  /* The covered city the phone is in, once known and not yet asked about. */
  const [here, setHere] = useState<Market | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    let last = -Infinity;
    function check() {
      if (document.visibilityState !== "visible" || performance.now() - last < RECHECK_MS) return;
      last = performance.now();
      void geoPermission().then((permission) => {
        if (!live || permission !== "granted") return;
        currentPosition(
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
          (at) => {
            if (!live || at.accuracy > MAX_ACCURACY_M) return;
            const city = marketAt(at);
            const asked = readAsked();
            if (asked && asked !== city) writeAsked(null);
            setHere(city && asked !== city ? city : null);
          },
          () => {},
        );
      });
    }
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  const quiet = QUIET_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  /* A brand-new account gets the tour first; its card would open on top of this. */
  const touring = loading || account?.tourSeen === false;
  const eligible = here !== null && here !== market && !quiet && !touring;

  useEffect(() => {
    if (!eligible) return;
    /* Restarted by every press, so it never slides in under a moving finger, and
       it waits out a dialog or a full-screen map, both of which lock the page. */
    let t = 0;
    function arm() {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        if (anotherDialogOpen("[data-city-ask]") || document.body.style.overflow === "hidden") arm();
        else setOpen(true);
      }, SHOW_DELAY_MS);
    }
    arm();
    document.addEventListener("pointerdown", arm, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("pointerdown", arm, true);
      setOpen(false);
    };
  }, [eligible]);

  /* Closing it any way at all is an answer. */
  const answered = useCallback(() => {
    if (here) writeAsked(here);
    setHere(null);
    setOpen(false);
  }, [here]);

  if (!open || !eligible) return null;
  return (
    <CitySheet
      there={MARKETS[here].label}
      showing={MARKETS[market].label}
      onStay={answered}
      onGo={() => {
        answered();
        if (readMarket() !== here) writeMarket(here);
        onSwitch();
      }}
    />
  );
}

function CitySheet({
  there,
  showing,
  onStay,
  onGo,
}: {
  there: string;
  showing: string;
  onStay: () => void;
  onGo: () => void;
}) {
  /* Dialog focuses its X, which draws a ring around "close" on a sheet nobody
     tapped to open. The question takes the focus instead, so it is also what a
     screen reader reads first. This runs after Dialog's own effect because a
     parent's effects follow its child's. */
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => bodyRef.current?.focus(), []);

  return (
    <div data-city-ask>
      <Dialog title={`You're in ${there}`} variant="sheet" look="glass" onClose={onStay}>
        <div ref={bodyRef} tabIndex={-1} className="px-5 pb-4 outline-none">
          <p className="text-[15px] leading-snug text-zinc-700">
            PlateMaps is showing {showing}. Switch to see {there} restaurants and plates?
          </p>
          <button type="button" className={`mt-4 ${PRIMARY}`} onClick={onGo}>
            Switch to {there}
          </button>
          <button type="button" className={`mt-1 ${QUIET}`} onClick={onStay}>
            Stay in {showing}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
