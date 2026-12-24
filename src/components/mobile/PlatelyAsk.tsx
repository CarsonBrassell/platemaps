"use client";

/**
 * "Ask Platey" SAMPLE: the popup that opens from a circle on Discover. The map above is the app's own
 * RestaurantMap (same night style, same embers). Everything animated is a canvas laid ABOVE it that only reads the
 * map's camera: places cooling out, the range circle, the scan, the final lines and pins. Nothing is added to the
 * map's style, because the map only re-feeds its own pins while its style reports "loaded". The places are
 * invented (lib/platelySample.ts); the matching rules are the ones the real version must keep.
 */
import dynamic from "next/dynamic";
import { currentPosition, ensureLocationPermission, geoPermission } from "@/lib/geoClient";
import { milesBetween } from "@/lib/geo";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapRestaurant } from "@/components/RestaurantMap";
import { PlatelyChar, foodFor, foodFromText, type FoodKind, type Mood } from "@/components/mobile/PlatelyChar";
import { PlaceSheet } from "@/components/mobile/PlaceSheet";
import { PlatelyPins } from "@/components/mobile/PlatelyPins";
import { line as sayLine } from "@/lib/platelyLines";
import { understand } from "@/lib/platelyUnderstand";
import { restrictMenu, ASK_ONLY_MILES, offTopicKind, CENTER, MAX_QUESTIONS, MILES_MAX, MILES_MIN, MILES_START, PRICE_BANDS, TARGET, altLabel, balancedPick, cravingPrice, dishMatches, flavorPick, itemTest, matchedItems, fitAny, parseCravings, pickQuestion, samplePlaces, type Parsed, type Question, type SamplePlace, type Taste } from "@/lib/platelySample";
import type { Place } from "@/lib/platelyPlace";
import type { Heard } from "@/lib/platelyPrompt";
import { heardFromText, plainCraving, searchReal, type Pick, type SearchEnv } from "@/lib/platelySearch";
import { nearbyReal, realPlaces, type RealDish, type RealRow } from "@/lib/platelyReal";
import { MARKETS, readMarket, withMarket, type Market } from "@/lib/market";

const RestaurantMap = dynamic(() => import("@/components/RestaurantMap").then((m) => m.RestaurantMap), {
  ssr: false,
  loading: () => <div className="skeleton-dark h-full w-full" />,
});

type Ctl = { map: () => MapLibreMap | null };
const CtlCtx = createContext<{ set: (c: Ctl) => void }>({ set: () => {} });
/** Only hands the live map to the parent. */
function Grab({ mapRef }: { mapRef: RefObject<MapLibreMap | null> }) {
  const { set } = useContext(CtlCtx);
  useEffect(() => { set({ map: () => mapRef.current }); }, [mapRef, set]);
  return null;
}

const nowMs = () => performance.now();
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const ease = (u: number) => 1 - Math.pow(1 - clamp01(u), 3);
const easeIO = (u: number) => { u = clamp01(u); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MI_LNG = 1 / (69 * Math.cos((CENTER.lat * Math.PI) / 180));

/* ---- The camera director ----
 * One loop owns the map camera. Every move is a new TARGET, and a critically damped spring chases it, so a retarget
 * mid-move bends the motion instead of stopping and restarting it (which is what chained flyTo calls did). While
 * nobody is working the target gently breathes, so the map is never frozen and never jerks. */
type Cam = { lng: number; lat: number; z: number; b: number };
function makeDirector(getMap: () => MapLibreMap | null) {
  let cur: Cam | null = null, tgt: Cam | null = null, w = 2.6, idle = false, raf = 0, last = 0, t0 = 0;
  const v = { lng: 0, lat: 0, z: 0, b: 0 };
  const read = (m: MapLibreMap): Cam => ({ lng: m.getCenter().lng, lat: m.getCenter().lat, z: m.getZoom(), b: m.getBearing() });
  const tick = (ts: number) => {
    raf = requestAnimationFrame(tick);
    const m = getMap(); if (!m || !tgt || !cur) return;
    const dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts;
    let T = tgt;
    if (idle) { const s = (ts - t0) / 1000; T = { ...tgt, b: tgt.b + 6 * Math.sin(s * 0.9), z: tgt.z + 0.12 * Math.sin(s * 0.6) }; }
    for (const k of ["lng", "lat", "z", "b"] as const) { const x = cur[k] - T[k]; v[k] += (-w * w * x - 2 * w * v[k]) * dt; cur[k] += v[k] * dt; }
    m.jumpTo({ center: [cur.lng, cur.lat], zoom: cur.z, bearing: cur.b });
  };
  const start = () => { const m = getMap(); if (!m) return false; if (!raf) { cur = read(m); v.lng = v.lat = v.z = v.b = 0; tgt = tgt ?? { ...cur }; last = performance.now(); t0 = last; raf = requestAnimationFrame(tick); } return true; };
  return {
    /** Chase a new target. `omega` is the stiffness: about 4 / seconds-to-settle. */
    go(t: Partial<Cam>, omega = 2.6) { if (!start()) return; tgt = { ...(tgt ?? cur!), ...t }; w = omega; },
    /** Move the target by a relative amount (a slow push in while a scan runs). */
    nudge(d: Partial<Cam>, omega = 1.2) { if (!start()) return; const b = tgt ?? cur!; tgt = { lng: b.lng + (d.lng ?? 0), lat: b.lat + (d.lat ?? 0), z: b.z + (d.z ?? 0), b: b.b + (d.b ?? 0) }; w = omega; },
    breathe(on: boolean) { if (on && !start()) return; idle = on; if (on) { tgt = tgt ?? cur; w = 2; } },
    stop() { cancelAnimationFrame(raf); raf = 0; tgt = null; idle = false; },
    target: () => tgt,
  };
}

/* ---- The animation layer ---- */
type Ghost = { lng: number; lat: number; t0: number };
type Flare = { lng: number; lat: number; at: number };
type Fx = {
  ghosts: Ghost[];
  ring: { t0: number; ms: number; maxMi: number } | null; // expanding pulse from the reader
  flares: Flare[]; flareT0: number;                         // places that survive a check glow as it passes
  range: { from: number; to: number; t0: number; ms: number } | null; // the dashed distance circle
  scanLat: { from: number; to: number; t0: number; ms: number } | null;
  pins: { lng: number; lat: number; n: number; t0?: number }[]; pinsT0: number;
  dim: { t0: number; step: number; fadeAt: number; in0?: number } | null; // finale 1: the screen goes dark, a spotlight opens on each pick
  shock: { t0: number; lng: number; lat: number } | null;   // finale 4: rings roll out from the picks
  focus: { lng: number; lat: number } | null;
  pts: { lng: number; lat: number }[]; // every place still in, for the ambient glow
  sweep: boolean;                       // radar sweep while Platey works
};
const newFx = (): Fx => ({ ghosts: [], ring: null, flares: [], flareT0: 0, range: null, scanLat: null, pins: [], pinsT0: 0, dim: null, shock: null, focus: null, pts: [], sweep: false });

function FxCanvas({ fx, getMap }: { fx: RefObject<Fx>; getMap: () => MapLibreMap | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const g = cv.getContext("2d")!;
    let raf = 0, alive = true;
    const fit = () => { const d = Math.min(3, Math.max(2, window.devicePixelRatio || 2)); const r = cv.getBoundingClientRect(); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); g.setTransform(d, 0, 0, d, 0, 0); };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(cv);
    let dimCv: HTMLCanvasElement | null = null;
    const frame = () => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const map = getMap(); const f = fx.current;
      const W = cv.clientWidth, H = cv.clientHeight;
      g.clearRect(0, 0, W, H);
      if (!map || !f) return;
      const now = nowMs();
      const pt = (lng: number, lat: number) => map.project([lng, lat]);
      const c0 = pt(CENTER.lng, CENTER.lat);
      // A circle on the ground is an ellipse on a tilted, turned map, so every ring is projected point by point.
      const ringPts = (mi: number, n = 90) => { const o: { x: number; y: number }[] = []; for (let k = 0; k <= n; k++) { const a = Math.PI / 2 - (6.2832 * k) / n; o.push(pt(CENTER.lng + Math.cos(a) * mi * MI_LNG, CENTER.lat + (Math.sin(a) * mi) / 69)); } return o; };
      const trace = (poly: { x: number; y: number }[], prog = 1) => { const last = Math.max(1, Math.floor((poly.length - 1) * prog)); g.beginPath(); g.moveTo(poly[0].x, poly[0].y); for (let k = 1; k <= last; k++) g.lineTo(poly[k].x, poly[k].y); };

      // The reader, softly breathing.
      const br = (now / 1400) % 1;
      g.save(); g.globalAlpha = 0.5 * (1 - br); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.arc(c0.x, c0.y, 7 + br * 16, 0, 6.2832); g.stroke(); g.restore();
      g.fillStyle = "#fff"; g.shadowColor = "#fff"; g.shadowBlur = 10; g.beginPath(); g.arc(c0.x, c0.y, 4.5, 0, 6.2832); g.fill(); g.shadowBlur = 0;

      // Slow radar sweep around the reader while Platey is working.
      if (f.sweep && typeof g.createConicGradient === "function") {
        const a = (now / 1500) % 6.2832; const R = Math.hypot(W, H);
        const cg = g.createConicGradient(a, c0.x, c0.y); cg.addColorStop(0, "rgba(255,170,110,.11)"); cg.addColorStop(0.09, "rgba(255,170,110,0)"); cg.addColorStop(1, "rgba(255,170,110,0)");
        g.save(); g.fillStyle = cg; g.beginPath(); g.moveTo(c0.x, c0.y); g.arc(c0.x, c0.y, R, 0, 6.2832); g.fill();
        g.strokeStyle = "rgba(255,214,184,.55)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(c0.x, c0.y); g.lineTo(c0.x + Math.cos(a) * R, c0.y + Math.sin(a) * R); g.stroke(); g.restore();
      }
      // Distance circle: drawn round stroke by stroke, then every place inside it stays lit.
      if (f.range) {
        const mi = f.range.from + (f.range.to - f.range.from) * easeIO((now - f.range.t0) / f.range.ms);
        const poly = ringPts(mi);
        const prog = f.range.from === f.range.to ? ease((now - f.range.t0) / f.range.ms) : 1;
        g.save();
        trace(poly, prog); if (prog >= 1) g.closePath(); g.fillStyle = `rgba(232,135,90,${0.07 * prog})`; if (prog >= 1) g.fill();
        g.strokeStyle = "rgba(255,176,122,.92)"; g.lineWidth = 1.6; g.setLineDash([3, 7]); g.lineDashOffset = -now / 60; g.lineCap = "round";
        g.shadowColor = "#ff9a5a"; g.shadowBlur = 8; trace(poly, prog); g.stroke();
        g.restore();
        if (now - f.range.t0 > f.range.ms) {
          for (const q of f.pts) {
            if (Math.hypot((q.lng - CENTER.lng) / MI_LNG, (q.lat - CENTER.lat) * 69) > mi) continue;
            const qp = pt(q.lng, q.lat);
            const hg = g.createRadialGradient(qp.x, qp.y, 0, qp.x, qp.y, 11); hg.addColorStop(0, "rgba(255,214,170,.4)"); hg.addColorStop(1, "rgba(255,150,80,0)");
            g.fillStyle = hg; g.beginPath(); g.arc(qp.x, qp.y, 11, 0, 6.2832); g.fill();
          }
        }
      }
      // Expanding pulse: a shock ring with a glowing tail of nested rings.
      if (f.ring) {
        const u = (now - f.ring.t0) / f.ring.ms;
        if (u > 1.15) f.ring = null;
        else {
          const mi = f.ring.maxMi * ease(Math.min(1, u)); const fade = 1 - clamp01(u - 0.8) * 4;
          g.save(); g.lineJoin = "round";
          for (let k = 5; k >= 1; k--) { trace(ringPts(mi * (1 - k * 0.035), 72)); g.closePath(); g.fillStyle = `rgba(255,150,80,${0.05 * fade})`; g.fill(); }
          g.strokeStyle = "rgba(255,226,204,.98)"; g.lineWidth = 2.6; g.shadowColor = "#ffb07a"; g.shadowBlur = 18; g.globalAlpha = fade;
          trace(ringPts(mi)); g.closePath(); g.stroke(); g.restore();
        }
      }
      // Places that survive a scan flash as the ring reaches them and then stay softly lit.
      if (f.flares.length) {
        for (const fl of f.flares) {
          const u = (now - f.flareT0 - fl.at) / 700; if (u <= 0) continue;
          const p = pt(fl.lng, fl.lat); const k = ease(u); // fades up once and holds: no flash, no pulse
          const hg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 11);
          hg.addColorStop(0, `rgba(255,214,170,${0.4 * k})`); hg.addColorStop(1, "rgba(255,150,80,0)");
          g.fillStyle = hg; g.beginPath(); g.arc(p.x, p.y, 11, 0, 6.2832); g.fill();
        }
      }
      // Horizontal scan for the menu check.
      if (f.scanLat) {
        const s = f.scanLat; const lat = s.from + (s.to - s.from) * easeIO((now - s.t0) / s.ms);
        const y = pt(CENTER.lng, lat).y;
        const gr = g.createLinearGradient(0, y - 110, 0, y); gr.addColorStop(0, "rgba(255,160,100,0)"); gr.addColorStop(1, "rgba(255,160,100,.22)");
        g.fillStyle = gr; g.fillRect(0, y - 110, W, 110);
        g.save(); g.fillStyle = "rgba(255,226,204,.95)"; g.shadowColor = "#ffb07a"; g.shadowBlur = 16; g.fillRect(0, y - 1, W, 2); g.restore();
      }
      // Places outside the scanner just disappear: the dot shrinks and fades out.
      for (let i = f.ghosts.length - 1; i >= 0; i--) {
        const gh = f.ghosts[i]; const u = (now - gh.t0) / 140;
        if (u >= 1) { f.ghosts.splice(i, 1); continue; }
        const p = pt(gh.lng, gh.lat); const zr = 3 + clamp01((map.getZoom() - 9) / 6) * 4;
        g.save(); g.fillStyle = `rgba(255,170,110,${0.9 * (1 - u)})`; g.beginPath(); g.arc(p.x, p.y, zr * (1 - u * 0.8), 0, 6.2832); g.fill(); g.restore();
      }
      // Finale 1: the map goes dark and a spotlight opens on each pick in turn, then the dark lifts.
      if (f.dim) {
        const d = f.dim; const fade = clamp01((now - d.t0 - d.fadeAt) / 1500);
        if (fade < 1) {
          const dpr = cv.width / Math.max(1, W);
          if (!dimCv) dimCv = document.createElement("canvas");
          if (dimCv.width !== cv.width || dimCv.height !== cv.height) { dimCv.width = cv.width; dimCv.height = cv.height; }
          const o = dimCv.getContext("2d")!; o.setTransform(dpr, 0, 0, dpr, 0, 0); o.globalCompositeOperation = "source-over"; o.clearRect(0, 0, W, H);
          o.fillStyle = `rgba(4,6,10,${0.9 * (d.in0 ? ease((now - d.in0) / 2600) : 1)})`; o.fillRect(0, 0, W, H); o.globalCompositeOperation = "destination-out";
          f.pins.forEach((pin, i) => {
            const u = ease((now - d.t0 - i * d.step) / 600); if (u <= 0) return; const q = pt(pin.lng, pin.lat);
            const x2 = clamp01((now - d.t0 - i * d.step) / 600); const r = 96 * (u + 0.1 * Math.sin(x2 * 3.1416)); const gr = o.createRadialGradient(q.x, q.y - 22, r * 0.55, q.x, q.y - 22, r); gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
            o.fillStyle = gr; o.beginPath(); o.arc(q.x, q.y - 22, r, 0, 6.2832); o.fill();
          });
          g.save(); g.globalAlpha = 1 - fade; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(dimCv, 0, 0); g.restore();
        }
      }
      // Finale 4: rings roll out from the middle of the picks as the pins slam down.
      if (f.shock) {
        const sp = pt(f.shock.lng, f.shock.lat);
        for (let k = 0; k < 3; k++) {
          const u = (now - f.shock.t0 - k * 190) / 1300; if (u <= 0 || u >= 1) continue;
          g.save(); g.strokeStyle = `rgba(255,190,140,${0.8 * (1 - u)})`; g.lineWidth = 4 * (1 - u) + 1; g.shadowColor = "#ff9a5a"; g.shadowBlur = 14;
          g.beginPath(); g.arc(sp.x, sp.y, ease(u) * Math.max(W, H) * 0.95, 0, 6.2832); g.stroke(); g.restore();
        }
      }
      // The final lines from the reader to each pick are drawn out slowly, a bright head leading the dashes.
      f.pins.forEach((pin, i) => {
        const base = pin.t0 ?? f.pinsT0 + i * 160; const t = (now - base) / 1100; if (t <= 0) return;
        const p = pt(pin.lng, pin.lat); const u = easeIO(t);
        const mx = (c0.x + p.x) / 2, my = (c0.y + p.y) / 2 - Math.hypot(p.x - c0.x, p.y - c0.y) * 0.18;
        const at = (k: number) => ({ x: (1 - k) * (1 - k) * c0.x + 2 * (1 - k) * k * mx + k * k * p.x, y: (1 - k) * (1 - k) * c0.y + 2 * (1 - k) * k * my + k * k * p.y });
        g.save(); g.strokeStyle = "rgba(255,176,122,.6)"; g.lineWidth = 1.6; g.setLineDash([5, 5]); g.lineDashOffset = -now / 80; g.lineCap = "round";
        g.beginPath(); g.moveTo(c0.x, c0.y);
        const steps = 60; for (let s2 = 1; s2 <= steps * u; s2++) { const q = at(s2 / steps); g.lineTo(q.x, q.y); }
        g.stroke(); g.setLineDash([]);
        if (t < 1) { const h = at(u); g.fillStyle = "#fff0e0"; g.shadowColor = "#ff9a5a"; g.shadowBlur = 16; g.beginPath(); g.arc(h.x, h.y, 3.4, 0, 6.2832); g.fill(); }
        g.restore();
      });
      f.pins.forEach((pin, i) => {
        const base = pin.t0 ?? f.pinsT0 + i * 160; const t = (now - base - 800) / 440; if (t <= 0) return;
        const u = ease(t); const p = pt(pin.lng, pin.lat);
        const on = f.focus && Math.abs(f.focus.lng - pin.lng) < 1e-9 && Math.abs(f.focus.lat - pin.lat) < 1e-9;
        const drop = (1 - u) * 34; const bounce = t < 1 ? 1 + Math.sin(t * 3.14159) * 0.28 : 1; const r = 12.5 * bounce;
        const y = p.y - 22 - drop;
        g.save(); g.globalAlpha = clamp01(t * 2);
        g.strokeStyle = on ? "rgba(57,255,20,.7)" : "rgba(255,176,122,.7)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p.x, y + r); g.lineTo(p.x, p.y - 2); g.stroke();
        g.fillStyle = on ? "#39ff14" : "#E8591A"; g.shadowColor = on ? "#39ff14" : "#E8591A"; g.shadowBlur = 16;
        g.beginPath(); g.arc(p.x, y, r, 0, 6.2832); g.fill(); g.shadowBlur = 0;
        g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
        g.fillStyle = on ? "#0b3300" : "#fff"; g.font = "600 13px 'Spline Sans Mono', monospace"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(pin.n), p.x, y + 1);
        g.restore();
      });
      // The green dot, the same one the quiz uses for the row you are on.
      if (f.focus) {
        const p = pt(f.focus.lng, f.focus.lat);
        const pulse = 1 + 0.12 * Math.sin(now / 220);
        g.save(); g.fillStyle = "rgba(57,255,20,.35)"; g.shadowColor = "#39ff14"; g.shadowBlur = 20; g.beginPath(); g.arc(p.x, p.y, 18 * pulse, 0, 6.2832); g.fill(); g.restore();
        g.fillStyle = "#39ff14"; g.strokeStyle = "#eaffe0"; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, 8, 0, 6.2832); g.fill(); g.stroke();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); };
  }, [fx, getMap]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" />;
}

/** How far he will look: all of San Diego County. */
const COUNTY_MILES = 70;
/** The distance slider, the same range as the one Carson built for the old Discover quiz. Its far end means anywhere. */
const SLIDER = { min: 0.5, max: 25, step: 0.5 };
/** The most pins the slider puts up: his best few, then others spread over the distance, so dragging out shows farther places. */
const SLIDER_PINS = 15;

/** Menus by restaurant id, a hundred at a time and three requests at once. */
async function menusFor(ids: string[]): Promise<Record<string, RealDish[]>> {
  const out: Record<string, RealDish[]> = {}; const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) parts.push(ids.slice(i, i + 100));
  await Promise.all([0, 1, 2].map(async (lane) => {
    for (let k = lane; k < parts.length; k += 3) {
      const m = (await (await fetch(`/api/restaurants/dishes?ids=${parts[k].join(",")}`)).json()) as { dishes?: Record<string, RealDish[]> };
      Object.assign(out, m.dishes ?? {});
    }
  }));
  return out;
}

/** Asks the server to read the craving with Haiku. Null on any failure, so the caller falls back to the local parser. */
/** Local dev shows who read the craving, so the Haiku agent can be told apart from the word matching. */
const DEV = process.env.NODE_ENV === "development";

type Answer = Heard & { remaining: number | null; taste: { likes: string[]; dislikes: string[] } | null };
async function aiParse(text: string): Promise<Answer | { limited: true } | null> {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), DEV ? 28_000 : 6000); // a local agent is slower than the API
    const r = await fetch(withMarket("/api/plately/parse"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal: ctl.signal });
    clearTimeout(t); if (r.status === 429) { const j429 = await r.json().catch(() => null) as { code?: string } | null; return j429?.code === "limit" ? { limited: true } : null; } if (!r.ok) return null;
    const j = (await r.json()) as Partial<Answer>;
    return Array.isArray(j.alts) && Array.isArray(j.wants) ? { ...(j as Answer), remaining: typeof j.remaining === "number" ? j.remaining : null, taste: j.taste ?? null } : null;
  } catch { return null; }
}

/** The person's own taste and prompts left, from the free GET (no model call, nothing counted). Shaped like a parse answer with no alternatives, so the local parse is used. */
async function freeTaste(): Promise<{ alts: Parsed[]; reply: string; remaining: number | null; want: string[]; taste: { likes: string[]; dislikes: string[] } | null } | null> {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch("/api/plately/parse", { signal: ctl.signal }); clearTimeout(t); if (!r.ok) return null;
    const j = await r.json() as { remaining?: number; taste?: { likes: string[]; dislikes: string[] } | null };
    return { alts: [], reply: "", remaining: typeof j.remaining === "number" ? j.remaining : null, want: [], taste: j.taste ?? null };
  } catch { return null; }
}
/** Plain cravings ("tacos") skip the model's second look too; set true to let Haiku choose among those as well (costs about $0.00014 more a question). */
const PICK_CLEAR = false;

/** Asks the server's second look: Haiku picks the best 5 from the short list (ids only; the server builds the prompt from the database). Null on any failure, so the caller keeps its own ranking. */
async function aiPick(text: string, list: SamplePlace[]): Promise<{ id: string; dish: string | null; why: string }[] | null> {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch("/api/plately/pick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, places: list.slice(0, 14).map((p) => ({ id: p.id, mi: Math.round(p.mi * 10) / 10, plate: p.plate })) }), signal: ctl.signal });
    clearTimeout(t); if (!r.ok) return null;
    const j = await r.json() as { picks?: { id: string; dish: string | null; why: string }[] };
    return Array.isArray(j.picks) ? j.picks : null;
  } catch { return null; }
}

/** A number that rolls to its new value instead of jumping. */
function useRolling(target: number) {
  const [v, setV] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    let raf = 0; const from = cur.current; const t0 = nowMs(); const ms = 500;
    const step = () => { const u = clamp01((nowMs() - t0) / ms); cur.current = Math.round(from + (target - from) * ease(u)); setV(cur.current); if (u < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

/** Where Platey can start from when we don't know where the person is (outside San Diego, or location off). Names match the neighborhoods people type. */
const START_SPOTS: Record<Market, Record<string, { lat: number; lng: number }>> = { sd: {
  Downtown: { lat: 32.7157, lng: -117.1611 }, Gaslamp: { lat: 32.711, lng: -117.16 }, "Little Italy": { lat: 32.723, lng: -117.169 }, "East Village": { lat: 32.7115, lng: -117.1550 },
  "North Park": { lat: 32.7415, lng: -117.1297 }, Hillcrest: { lat: 32.748, lng: -117.162 }, "Mission Valley": { lat: 32.768, lng: -117.15 }, "Old Town": { lat: 32.755, lng: -117.195 },
  "Pacific Beach": { lat: 32.794, lng: -117.235 }, "Ocean Beach": { lat: 32.749, lng: -117.25 }, "Point Loma": { lat: 32.737, lng: -117.225 }, "La Jolla": { lat: 32.847, lng: -117.274 },
  UTC: { lat: 32.87, lng: -117.22 }, Convoy: { lat: 32.829, lng: -117.157 }, Coronado: { lat: 32.686, lng: -117.183 }, "Chula Vista": { lat: 32.64, lng: -117.084 },
  "La Mesa": { lat: 32.767, lng: -117.023 }, Encinitas: { lat: 33.037, lng: -117.292 }, Carlsbad: { lat: 33.158, lng: -117.35 },
}, denver: {
  Downtown: { lat: 39.7447, lng: -104.9937 }, LoDo: { lat: 39.7528, lng: -104.9992 }, RiNo: { lat: 39.7685, lng: -104.9797 }, "Capitol Hill": { lat: 39.7335, lng: -104.98 },
  LoHi: { lat: 39.76, lng: -105.011 }, "Cherry Creek": { lat: 39.719, lng: -104.953 }, "Wash Park": { lat: 39.7005, lng: -104.972 }, DTC: { lat: 39.611, lng: -104.893 },
  Aurora: { lat: 39.7294, lng: -104.8319 }, Lakewood: { lat: 39.7047, lng: -105.0814 }, Littleton: { lat: 39.6133, lng: -105.0166 }, Golden: { lat: 39.7555, lng: -105.2211 }, Boulder: { lat: 40.015, lng: -105.2705 },
} };
const zoomForMiles = (mi: number) => Math.log2((156543 * Math.cos((CENTER.lat * Math.PI) / 180) * 150) / (Math.max(mi, 0.5) * 1609.34));
const toMap = (p: SamplePlace): MapRestaurant => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, rating: 0, hours: null });

type Winner = { p: SamplePlace; why?: string; dish: string; price: number | null; via?: "name" | "cuisine" | "menu" | null; word: string | null; terms: string[]; tag?: string; away: number };

/** Places an open question ("feed me") already brought up this visit, so asking again brings up others. */
const SHOWN = new Set<string>();

export function PlatelyAsk({ finale = 6, demo = false, onClose, onAgain, autoQ, real = false }: { finale?: number; demo?: boolean; onClose?: () => void; onAgain?: () => void; autoQ?: string; real?: boolean }) {
  // The real app is calm (Calvin, 2026-12-23): a short wait, then named pins. The sample page keeps the full show.
  const calm = real;
  // Invented places for the sample, or the app's real restaurants and menus when `real` is set.
  const [all, setAll] = useState<SamplePlace[]>(() => (real ? [] : samplePlaces()));
  const [ready, setReady] = useState(!real);
  /* Where the search starts when we don't know where the person is: outside San Diego, or location off or refused. */
  const [startPick, setStartPick] = useState<string | null>(null);
  const [fb, setFb] = useState<"off" | "outside" | null>(null);
  const fbRef = useRef<"off" | "outside" | null>(null);
  const [startName, setStartName] = useState<string | null>(null);
  const locOnce = useRef<{ perm: string; fix: { lat: number; lng: number } | null } | null>(null);
  const moveStart = (name: string) => { setReady(false); setAll([]); setStartPick(name); }; // the places are measured again from the new spot
  const [alive, setAlive] = useState<SamplePlace[]>(all);
  const aliveRef = useRef<SamplePlace[]>(all);
  const rowsRef = useRef<RealRow[]>([]); // every restaurant in the county, so a search can reach past the menus loaded up front
  const loadFailed = useRef(false);
  const menusRef = useRef(new Map<string, SamplePlace>()); // every place whose menu is here
  const hoodRef = useRef<Place | null>(null); // the neighborhood they named: distances are measured from it, not from them
  const nearMi = useRef(COUNTY_MILES); // everything this close is already loaded
  const searchRef = useRef<{ said: Heard; query: string } | null>(null); // the finished search, so the slider can redo it without asking Haiku again
  const [within, setWithin] = useState<number | null>(null); // the slider's miles; null until there are results, and for anything but a wide open ask
  const dragId = useRef(0);
  const dragT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(dragT.current), []);
  const ctl = useRef<Ctl | null>(null);
  // The director only reads the ref inside its frame loop, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [dir] = useState(() => makeDirector(() => ctl.current?.map() ?? null));
  const fx = useRef<Fx>(newFx());
  useEffect(() => () => dir.stop(), [dir]);
  const [line, setLine] = useState("Hi! I'm Platey. What are you craving?");
  const [mood, setMood] = useState<Mood>("hello");
  const [food, setFood] = useState<FoodKind | null>(null);
  const foodRef = useRef<FoodKind | null>(null); // the dish he pulled out, so he can cheer with it at the end
  const [status, setStatus] = useState("Ready");
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [chips, setChips] = useState<string[]>([]);
  const [q, setQ] = useState<Question | null>(null);
  const [phase, setPhase] = useState<"idle" | "working" | "asking" | "done">("idle");
  const [winners, setWinners] = useState<Winner[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [miles, setMiles] = useState(MILES_START);
  const milesRef = useRef(MILES_START);
  const limitRef = useRef(MILES_MAX);                          // the chosen radius: nothing farther is ever picked, pinned or listed
  const presetMiles = useRef<number | null>(null);             // "Widen" re-runs the same craving at a new radius without asking again
  const realCache = useRef<{ q: string; res: Answer } | null>(null); // the last message Haiku read, so asking it again is free
  const parseCache = useRef<{ q: string; res: Awaited<ReturnType<typeof aiParse | typeof freeTaste>> } | null>(null); // a widen must not buy a second model call
  const ranBefore = useRef(false);
  const [widen, setWiden] = useState<number | null>(null);
  const [menuOf, setMenuOf] = useState<Winner | null>(null);
  const [sel, setSel] = useState<Winner | null>(null);
  const [reaching, setReaching] = useState(false);
  const [anim, setAnim] = useState<string | null>(null);
  const bandRef = useRef<((x: number) => boolean) | null>(null); // the price band they chose, so the dish shown fits it
  const tasteRef = useRef<Taste | null>(null); // their flavor lean (own wheel) plus what Haiku thinks this craving wants
  const [heard, setHeard] = useState<string | null>(null); // dev only: who read the last craving
  const [left, setLeft] = useState<number | null>(null); // prompts left today; null when it is not counted (signed out, no key)
  useEffect(() => { fetch("/api/plately/parse").then((r) => (r.ok ? r.json() : null)).then((j: { remaining?: number; taste?: { likes: string[]; dislikes: string[] } | null } | null) => { if (j && typeof j.remaining === "number") setLeft(j.remaining); if (j?.taste) tasteRef.current = { ...j.taste, want: [] }; }).catch(() => {}); }, []);
  const selRef = useRef<Winner | null>(null);
  const popRef = useRef<HTMLButtonElement>(null);
  const bearIdx = useRef(0);
  const answer = useRef<((v: string) => void) | null>(null);
  const runId = useRef(0);
  const finalBounds = useRef<[[number, number], [number, number]] | null>(null);
  const count = useRolling(alive.length);

  const ctxValue = useMemo(() => ({ set: (c: Ctl) => { ctl.current = c; } }), []);
  const Field = useCallback(({ mapRef }: { mapRef: RefObject<MapLibreMap | null> }) => <Grab mapRef={mapRef} />, []);
  const getMap = useCallback(() => ctl.current?.map() ?? null, []);
  const frame = useMemo(() => ({ lat: CENTER.lat, lng: CENTER.lng, zoom: zoomForMiles(6.6) }), []);

  const pins = useMemo(() => winners.map((w) => ({ id: w.p.id, name: w.p.name, lng: w.p.lng, lat: w.p.lat })), [winners]);
  const openPin = (id: string) => { const w = winners.find((x) => x.p.id === id); if (w) { selRef.current = w; setSel(w); setMenuOf(w); } };
  const setAliveBoth = (rows: SamplePlace[]) => { aliveRef.current = rows; fx.current.pts = rows.map((p) => ({ lng: p.lng, lat: p.lat })); setAlive(rows); };
  useEffect(() => { fx.current.pts = all.map((p) => ({ lng: p.lng, lat: p.lat })); }, [all]);
  // Real mode: the nearest places with a menu, loaded once. The matching itself is the same code the sample runs.
  useEffect(() => {
    if (!real) return;
    let off = false;
    (async () => {
      setLine("One sec, I'm pulling up the real menus…"); setStatus("Loading restaurants");
      try {
        // Where the person is: opening Platey is the explained ask (the module asks once per device). Outside San Diego, or
        // with location off, he works from North Park so the map is never empty.
        if (!locOnce.current) {
          const perm = await Promise.race([ensureLocationPermission(), new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 6000))]);
          const fix = perm === "granted" ? await new Promise<{ lat: number; lng: number } | null>((res) => { setTimeout(() => res(null), 5000); currentPosition({ timeout: 5000, maximumAge: 300_000 }, (p) => res(p), () => res(null)); }) : null;
          locOnce.current = { perm, fix };
        }
        const { perm, fix } = locOnce.current;
        if (perm === "granted" || perm === "denied") locState.current = perm;
        const market = readMarket(), spots = START_SPOTS[market];
        const inCity = !!fix && milesBetween(fix, MARKETS[market].center) < 60;
        if (inCity && !startPick) { CENTER.lat = fix.lat; CENTER.lng = fix.lng; fbRef.current = null; setFb(null); setStartName(null); }
        else {
          // Outside the city the app is showing, location off, or the person chose a spot: start from a spot in it and say which.
          const kind = fbRef.current ?? (fix ? "outside" : "off"); fbRef.current = kind; setFb(kind);
          const name = startPick && spots[startPick] ? startPick : "Downtown"; const c = spots[name];
          CENTER.lat = c.lat; CENTER.lng = c.lng; setStartName(name);
        }
        const d = (await (await fetch(withMarket("/api/restaurants", market))).json()) as { restaurants?: RealRow[] };
        rowsRef.current = d.restaurants ?? [];
        const near = nearbyReal(rowsRef.current, CENTER, COUNTY_MILES, 700, market === "sd"); // the closest menus up front; `farther` fetches the rest when these are not enough
        const menus = await menusFor(near.map((r) => r.id));
        if (off) return;
        const rows = realPlaces(near, menus);
        if (rows.length < 20) throw new Error("too few");
        menusRef.current = new Map(rows.map((p) => [p.id, p])); nearMi.current = near.length < 700 ? COUNTY_MILES : near[near.length - 1].mi;
        aliveRef.current = rows; setAlive(rows); setAll(rows); setReady(true); ctl.current?.map()?.jumpTo({ center: [CENTER.lng, CENTER.lat], zoom: zoomForMiles(6.6) });
        if (runId.current === 0) { // a craving sent early is already being answered
          setLine(fbRef.current ? `${fbRef.current === "outside" ? `You're outside ${MARKETS[market].label}` : "Location is off"}, so I'm searching from ${startPick ?? "Downtown"}. Change the spot below if you like. What are you craving?` : "Hi! I'm Platey. What are you craving?"); setStatus("Ready");
        }
      } catch {
        if (!off) { loadFailed.current = true; setLine("I couldn't load the restaurants just now. Close me and try again in a moment."); setStatus("Couldn't load"); }
      }
    })();
    return () => { off = true; };
  }, [real, startPick]);
  const say = (m: Mood, l: string, s?: string, f?: FoodKind | null) => { setMood(m); setFood(f !== undefined ? f : foodRef.current); setLine(l); if (s) setStatus(s); };

  /** Platey sticks a hand out and moves the map: his arm reaches over it for as long as the camera is moving. */
  const reachFor = (ms: number) => { setReaching(true); setTimeout(() => setReaching(false), ms + 200); };

  /** Eases the camera to frame what is left (plus the reader), so the map keeps moving in as the field narrows. */
  const frameLeft = (ms = 1200, extra: { lng: number; lat: number }[] = []) => {
    const m = ctl.current?.map(); if (!m || calm) return;
    const pts = [...aliveRef.current.map((p) => ({ lng: p.lng, lat: p.lat })), { lng: CENTER.lng, lat: CENTER.lat }, ...extra];
    const b: [[number, number], [number, number]] = [[Math.min(...pts.map((p) => p.lng)), Math.min(...pts.map((p) => p.lat))], [Math.max(...pts.map((p) => p.lng)), Math.max(...pts.map((p) => p.lat))]];
    const bearing = [-8, 7, -6, 8][bearIdx.current++ % 4]; reachFor(ms + 300);
    const cam = m.cameraForBounds(b, { padding: { top: 100, bottom: cardPad(false), left: 40, right: 40 }, maxZoom: 14, bearing });
    if (cam && cam.center) { const c = cam.center as unknown as { lng: number; lat: number }; dir.go({ lng: c.lng, lat: c.lat, z: cam.zoom ?? 12, b: bearing }, 4.4 / (ms / 1000 + 0.5)); }
  };

  /** Drops the places that fail `keep`. `at(p)` says when (ms from now) each one goes; it cools out as a ghost ember. */
  const eliminate = async (keep: (p: SamplePlace) => boolean, at: (p: SamplePlace) => number, total: number) => {
    const out = aliveRef.current.filter((p) => !keep(p)).sort((a, b) => at(a) - at(b));
    if (calm) { const ids = new Set(out.map((p) => p.id)); setAliveBoth(aliveRef.current.filter((p) => !ids.has(p.id))); return; }
    const t0 = nowMs(); let i = 0;
    while (i < out.length || nowMs() - t0 < total) {
      const el = nowMs() - t0; const gone: SamplePlace[] = [];
      while (i < out.length && at(out[i]) <= el) gone.push(out[i++]);
      if (gone.length) {
        gone.forEach((p) => fx.current.ghosts.push({ lng: p.lng, lat: p.lat, t0: nowMs() }));
        const ids = new Set(gone.map((p) => p.id));
        setAliveBoth(aliveRef.current.filter((p) => !ids.has(p.id)));
      }
      if (i >= out.length && el >= total) break;
      await sleep(30);
    }
  };

  /** The slider: the dashed circle and the camera follow the thumb, and the count says how many places are inside. */
  const showCircle = (m: number) => {
    milesRef.current = m; setMiles(m);
    fx.current.range = m > 0 ? { from: m, to: m, t0: nowMs() - 5000, ms: 1 } : null;
    dir.go({ lng: CENTER.lng, lat: CENTER.lat, z: zoomForMiles(Math.max(m, 1) * 1.25), b: 0 }, 5);
  };
  const countWithin = (m: number) => { const seen = new Set<string>(); let n = 0; for (const p of aliveRef.current) if (p.mi <= m && !seen.has(p.id)) { seen.add(p.id); n++; } return n; };
  const ask = (qq: Question, dishLabel?: string | null) => new Promise<string>((res) => { setQ(qq); setPick(null); say(qq.id === "distance" ? "paper" : qq.id === "price" ? "coin" : "menu", qq.id === "distance" ? sayLine("askDistance") : qq.id === "cuisine" && qq.ask.startsWith("What kind") ? sayLine("askCuisine") : qq.id === "price" ? (dishLabel ? sayLine("askPriceDish", { x: dishLabel }) : sayLine("askPrice")) : qq.ask, "Waiting on you"); setPhase("asking"); answer.current = res; fx.current.sweep = false; if (qq.id === "distance") showCircle(MILES_START); });

  /** What the real search works with: every restaurant, the menus already here, and how to get more of them. */
  const env = (): SearchEnv => ({
    rows: rowsRef.current, market: readMarket(), home: { lat: CENTER.lat, lng: CENTER.lng }, loaded: menusRef.current, complete: nearMi.current, seen: SHOWN,
    // Best effort, both: without them he still searches the menus already here.
    load: async (need) => { try { for (const p of realPlaces(need, await menusFor(need.map((r) => r.id)))) menusRef.current.set(p.id, p); } catch { /* offline */ } },
    serving: async (words) => {
      try {
        const r = await fetch(withMarket("/api/plately/farther"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ words }), signal: AbortSignal.timeout(8000) });
        return new Set(r.ok ? ((await r.json()) as { ids?: string[] }).ids ?? [] : []);
      } catch { return new Set<string>(); }
    },
  });
  const toWinner = (k: Pick): Winner => ({ p: k.p, dish: k.dish ?? "", price: k.price, via: k.via, word: null, terms: [], tag: k.tag, away: k.away });

  /** Calm mode: holds every pick, with room at the sides for the names and above the card for Platey. */
  const frameFinal = (ms: number) => {
    const m = ctl.current?.map(); if (!m || !finalBounds.current) return;
    // The app's map stops at the county edge and zoom 9. With the card over the lower half, picks from all over the county need more room than that.
    // Bounds first: setMinZoom works on a copy of the camera, and setting bounds after it is lost when that copy lands.
    if (m.getMinZoom() > 7) { m.setMaxBounds(readMarket() === "denver" ? [[-107.6, 37.6], [-102.4, 42]] : [[-119.6, 30.6], [-114.4, 35]]); m.setMinZoom(7); }
    const cam = m.cameraForBounds(finalBounds.current, { padding: { top: 120, bottom: cardPad(true, CALM_CARD) + 80, left: 60, right: 90 }, maxZoom: 16.5, bearing: 0 });
    if (cam?.center) m.easeTo({ center: cam.center as [number, number], zoom: cam.zoom, bearing: 0, duration: ms, easing: easeIO });
  };

  const frameOn = (picks: SamplePlace[]) => {
    const rows = hoodRef.current ? picks : [...picks, CENTER]; // with where you are, so near and far read at a glance; a neighborhood fills the map on its own
    const lngs = rows.map((p) => p.lng), lats = rows.map((p) => p.lat);
    finalBounds.current = [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
    frameFinal(700);
  };

  const show = (picks: Pick[]) => { fx.current.flares = []; setAliveBoth(picks.map((k) => k.p)); setWinners(picks.map(toWinner)); };

  /** The real app: he says his line, the search runs, and the named pins go up. No radar, no camera moves, no questions. */
  const answerReal = async (query: string, said: Heard, id: number) => {
    setAsked(query); setPhase("working"); setQ(null); setSel(null); selRef.current = null; fx.current.sweep = false; setChips([]);
    const fk = said.wants.length === 1 ? foodFor(said.alts[0]?.dish ?? null) ?? foodFromText(query) : null; foodRef.current = fk; setFood(fk);
    say(fk ? "food" : "think", said.reply || sayLine("think"), "Reading your craving", fk);
    const [r] = await Promise.all([searchReal(said, query, env()), sleep(Math.min(2200, 900 + said.reply.length * 14))]); // long enough to read
    if (r.vague) r.picks.forEach((k) => SHOWN.add(k.p.id));
    if (id !== runId.current) return;
    hoodRef.current = r.place; searchRef.current = { said, query };
    const reach = Math.max(0, ...r.picks.map((k) => k.p.mi));
    setWithin(r.vague && r.picks.length ? Math.min(SLIDER.max, Math.max(SLIDER.min, Math.ceil(reach / SLIDER.step) * SLIDER.step)) : null);
    dir.stop(); setChips(r.chips); show(r.picks); setPhase("done"); setMood(r.picks.length ? "found" : "shrug"); setLine(r.line);
    await sleep(80); if (id === runId.current && r.picks.length) frameOn(r.picks.map((k) => k.p));
  };

  const run = (query: string) => (real ? runReal(query) : runShow(query));

  /** The real app. Haiku reads the message when he can (signed in, key set, under the daily cap); plain word matching otherwise. */
  const runReal = async (query: string) => {
    const id = ++runId.current; foodRef.current = null;
    if (ranBefore.current) { // a second ask on the same map: nothing of the last answer left on screen
      Object.assign(fx.current, newFx()); setAliveBoth(all); setWinners([]); setMenuOf(null); setSel(null); selRef.current = null; finalBounds.current = null;
    }
    ranBefore.current = true;
    setPhase("working"); say("think", sayLine("think"), "Reading your craving");
    const asked0 = nowMs(); setHeard(null);
    const plain = plainCraving(query); // just a dish ("tacos"): there is nothing to work out, so nothing is spent
    const ai = plain ? null : realCache.current?.q === query ? realCache.current.res : await aiParse(query); if (id !== runId.current) return;
    if (ai && "limited" in ai) { setLeft(0); say("hello", sayLine("limit"), "Daily limit reached"); setPhase("idle"); return; }
    if (ai) realCache.current = { q: query, res: ai };
    if (DEV) setHeard(ai ? `Haiku agent · ${((nowMs() - asked0) / 1000).toFixed(1)}s` : plain ? "Plain food, no AI needed" : "Word matching");
    // A craving sent from Discover can get here before the first menus do. Searching then would count the same places twice.
    while (!menusRef.current.size && !loadFailed.current) { await sleep(120); if (id !== runId.current) return; }
    if (!menusRef.current.size) { setLine("I couldn't load the restaurants just now. Close me and try again in a moment."); setStatus("Couldn't load"); setPhase("idle"); return; }
    if (ai && ai.remaining !== null) setLeft(ai.remaining);
    // Haiku decides whether this is a search or just a chat. Without him, a hello is answered and anything else gets places.
    if (ai ? !ai.show : offTopicKind(query, parseCravings(query)[0]) === "greet") { setText(""); say("hello", ai?.reply || sayLine("greet"), "Ready"); setPhase("idle"); return; }
    await answerReal(query, ai ?? heardFromText(query, rowsRef.current, readMarket()), id);
  };

  /** The demo page's full show, on invented places. */
  const runShow = async (query: string) => {
    const id = ++runId.current; foodRef.current = null;
    // Clearly not food ("what's 6 + 9"): answer at once, no scan and no model call (nothing is spent, so nothing goes uncounted).
    const u = understand(query, all);
    if (u.kind === "off") { setText(""); say(u.reply === "greet" ? "hello" : "shrug", sayLine(u.reply), u.reply === "help" ? "What I can do" : "Food only"); setPhase("idle"); return; }
    { const k = offTopicKind(query, parseCravings(query)[0]); if (k) { setText(""); say(k === "greet" ? "hello" : "shrug", sayLine(k === "greet" ? "greet" : "offTopic"), "Food only"); setPhase("idle"); return; } }
    if (ranBefore.current) { // a second run on the same map (Widen): back to every place, nothing of the last answer left on screen
      Object.assign(fx.current, newFx()); setAliveBoth(all); setWinners([]); setMenuOf(null); setSel(null); selRef.current = null; finalBounds.current = null; bandRef.current = null;
    }
    ranBefore.current = true; setWiden(null);
    setPhase("working"); say("think", sayLine("think"), "Reading your craving");
    // Haiku reads the sentence when it is available (signed in, key set, under the daily cap); otherwise the built-in parser does.
    // A craving the built-in parser already understands (a dish or a cuisine in every part) costs nothing: no model call at all.
    // Only the person's own taste is read, which is free. Vague or complex ones ("something cozy", "pho or ribs") go to Haiku.
    const clear = !u.weak; // the rules understood it (a dish, a cuisine, a mood, an area, "anything"): no model call
    const res = parseCache.current?.q === query ? parseCache.current.res : clear ? await freeTaste() : await aiParse(query); if (id !== runId.current) return;
    if (res && !("limited" in res)) parseCache.current = { q: query, res };
    if (res && "limited" in res) { setLeft(0); say("hello", sayLine("limit"), "Daily limit reached"); setPhase("idle"); return; }
    const ai = res; if (ai && ai.remaining !== null) setLeft(ai.remaining);
    // Haiku looked and found no food in it (the call was already counted against the limits): same friendly answer, no scan.
    if (u.weak && ai && ai.alts.length === 0 && !parseCravings(query)[0].dish && !parseCravings(query)[0].cuisine) { setText(""); say("shrug", sayLine("offTopic"), "Food only"); setPhase("idle"); return; }
    if (ai) tasteRef.current = { likes: ai.taste?.likes ?? tasteRef.current?.likes ?? [], dislikes: ai.taste?.dislikes ?? tasteRef.current?.dislikes ?? [], want: ai.want };
    const heat = /\b(spicy|extra hot)\b/i.test(query); const alts = !u.weak && u.alts.length ? u.alts : ai && ai.alts.length ? ai.alts.map((x) => (heat ? { ...x, spicy: true } : x)) : parseCravings(query); const multi = alts.length > 1; const parsed: Parsed = alts[0];
    let missing: string[] = [];
    const merged: Parsed = multi ? { ...parsed, cuisine: null, cuisineLabel: null, dish: null, dishLabel: null, terms: alts.map(altLabel), band: null } : parsed;
    const priceOf = multi ? (p: SamplePlace) => { const a = fitAny(p, alts).alt; return cravingPrice(p, a >= 0 ? alts[a].dish : null, a >= 0 ? alts[a].terms : []); } : undefined;
    if (!u.weak && u.note) say("think", u.note, "Heads up"); setAsked(query); setPhase("working"); setQ(null); setSel(null); selRef.current = null; fx.current.sweep = true;
    setChips(multi ? alts.map(altLabel) : [parsed.cuisineLabel, parsed.dishLabel, ...parsed.terms, parsed.band ? "cheap" : null].filter(Boolean) as string[]);
    const what = parsed.dishLabel ?? parsed.terms.join(" ");
    const fk = !multi ? (foodFor(parsed.dish) ?? foodFromText(query)) : null; foodRef.current = fk; setFood(fk); // a dish he can draw: he pulls it out of his hand
    if (parsed.spicy || /\b(spicy|hot sauce|fire|heat)\b/i.test(query)) { say("hot", sayLine("hot"), "Reading your craving"); await sleep(1700); if (id !== runId.current) return; }
    if (fk) say("food", sayLine("food", { x: parsed.dishLabel ?? query.trim().toLowerCase().slice(0, 24) }), "Reading your craving", fk); else say("think", sayLine("think"), "Reading your craving");
    if (!fk) reachFor(1200);
    dir.go({ lng: CENTER.lng, lat: CENTER.lat, z: zoomForMiles(6.6), b: 0 }, 3.2);
    await sleep(fk ? 2100 : 1500);
    if (!multi && parsed.cuisine) {
      say("sweep", sayLine("cuisine", { x: parsed.cuisineLabel ?? "" }), `Keeping ${parsed.cuisineLabel} only`);
      const MS = 2100, MAXMI = Math.max(...aliveRef.current.map((p) => p.mi)) + 0.3;
      fx.current.ring = { t0: nowMs(), ms: MS, maxMi: MAXMI }; dir.nudge({ z: 0.6, b: 9 }, 1.5);
      const stay = aliveRef.current.filter((p) => p.group === parsed.cuisine);
      fx.current.flares = stay.map((p) => ({ lng: p.lng, lat: p.lat, at: ringAt(p.mi, MAXMI, MS) })); fx.current.flareT0 = nowMs();
      await eliminate((p) => p.group === parsed.cuisine, (p) => ringAt(p.mi, MAXMI, MS), MS);
      if (aliveRef.current.length) { say("idea", sayLine("cuisineFound", { x: parsed.cuisineLabel ?? "" }), `${aliveRef.current.length} ${parsed.cuisineLabel} places`); await sleep(900); }
      frameLeft(1000); await sleep(450);
    }
    if (!multi && (parsed.dish || parsed.terms.length || parsed.any || parsed.hood || parsed.not || parsed.diet)) {
      say("menu", sayLine("search", { x: what }), `Searching ${what}: name, cuisine, menu`);
      const MS = 2250, MAXMI = Math.max(...aliveRef.current.map((p) => p.mi)) + 0.3;
      fx.current.ring = { t0: nowMs(), ms: MS, maxMi: MAXMI }; dir.nudge({ z: 0.6, b: 9 }, 1.5);
      const stay = aliveRef.current.filter((p) => fitAny(p, alts).ok);
      const at = (p: SamplePlace) => ringAt(p.mi, MAXMI, MS);
      fx.current.flares = stay.map((p) => ({ lng: p.lng, lat: p.lat, at: at(p) })); fx.current.flareT0 = nowMs();
      await eliminate((p) => fitAny(p, alts).ok, at, MS);
      if (aliveRef.current.length) {
        const total = aliveRef.current.length;
        say("idea", sayLine("found", { n: total, x: what }), `${total} places with ${what}`, fk); await sleep(900);
      }
      frameLeft(1000); await sleep(450);
    }
    if (multi) {
      const names = alts.map(altLabel).join(" or ");
      say("look", sayLine("searchMulti", { x: names }), `Searching ${names}`);
      const MS = 2400, MAXMI = Math.max(...aliveRef.current.map((p) => p.mi)) + 0.3;
      fx.current.ring = { t0: nowMs(), ms: MS, maxMi: MAXMI }; dir.nudge({ z: 0.6, b: 9 }, 1.5);
      const stay = aliveRef.current.filter((p) => fitAny(p, alts).ok);
      const at = (p: SamplePlace) => ringAt(p.mi, MAXMI, MS);
      fx.current.flares = stay.map((p) => ({ lng: p.lng, lat: p.lat, at: at(p) })); fx.current.flareT0 = nowMs();
      await eliminate((p) => fitAny(p, alts).ok, at, MS);
      missing = alts.filter((_, i) => !aliveRef.current.some((p) => fitAny(p, alts).alt === i)).map(altLabel);
      if (aliveRef.current.length) { say("idea", sayLine("foundMulti", { n: aliveRef.current.length, x: names }), `${aliveRef.current.length} places found`); await sleep(900); }
      frameLeft(1000); await sleep(450);
    }
    if (parsed.band) { say("drive", sayLine("cheap"), "Cheap only"); await eliminate((p) => p.band === "$" || p.band === "$$", (p) => p.mi * 160, 1000); }
    /** With two cravings, a distance or price cut must not wipe out one of them: that craving keeps its two nearest. */
    const guard = (keep: (p: SamplePlace) => boolean) => {
      if (!multi) return keep;
      const extra = new Set<string>();
      alts.forEach((_, i) => {
        const mine = aliveRef.current.filter((x) => fitAny(x, alts).alt === i);
        if (mine.length && !mine.some(keep)) [...mine].sort((a, b) => a.mi - b.mi).slice(0, 2).forEach((x) => extra.add(x.id));
      });
      return (x: SamplePlace) => keep(x) || extra.has(x.id);
    };
    const asks: string[] = [];
    // Miles is the one question and it is asked every time there is more than one place left, even when few remain.
    while ((ASK_ONLY_MILES ? true : aliveRef.current.length > TARGET) && asks.length < (ASK_ONLY_MILES ? 1 : MAX_QUESTIONS)) {
      const qq = pickQuestion(aliveRef.current, asks, merged, priceOf);
      if (!qq) break;
      asks.push(qq.id);
      const preset = presetMiles.current; presetMiles.current = null;
      const v = preset !== null && qq.id === "distance" ? String(preset) : await ask(qq, merged.dishLabel);
      if (id !== runId.current) return;
      say("nod", sayLine("ack")); await sleep(1100); if (id !== runId.current) return;
      setPhase("working"); setQ(null); fx.current.sweep = true; fx.current.flares = [];
      if (qq.id === "distance") {
        const mi = Math.min(MILES_MAX, Math.max(MILES_MIN, Number(v) || 0));
        say("paper", mi === 0 ? sayLine("noLimit") : sayLine("circle", { x: `${mi} mi` }), `Within ${mi} mi`);
        const pool = aliveRef.current;
        const inside = pool.filter((p) => p.mi <= mi);
        limitRef.current = mi;
        if (inside.length === 0) {
          // Nothing inside the limit: show nothing as a pick, say so, and offer to widen to the nearest match.
          setAliveBoth(pool); fx.current.range = mi > 0 ? { from: mi, to: mi, t0: nowMs(), ms: 800 } : null; await sleep(900);
          await eliminate(() => false, () => 0, 200);
          const nearest = pool.length ? Math.min(...pool.map((p) => p.mi)) : null;
          const what = merged.dishLabel ?? (merged.terms.join(" ") || merged.cuisineLabel || "that");
          if (nearest !== null) { const w = Math.min(MILES_MAX, Math.max(1, Math.ceil(nearest))); setWiden(w); say("shrug", `Nothing with ${what} within ${mi} mi. The closest is ${nearest.toFixed(1)} mi away.`, `0 matches within ${mi} mi`); }
          else say("shrug", `I can't find ${what} anywhere within ${MILES_MAX} miles.`, `0 matches within ${MILES_MAX} mi`);
          fx.current.range = null; setWinners([]); setPhase("done"); return;
        } else {
          fx.current.range = { from: mi, to: mi, t0: nowMs(), ms: 800 }; // the circle draws itself round while Platey's hands circle
          await sleep(950);
          await eliminate((p) => p.mi <= mi, () => 0, 200); // whatever is outside goes at once
          await sleep(250);
          say("paper", sayLine("move"));
          frameLeft(1100); await sleep(1100);
        }
      } else if (qq.id === "price") {
        const band = PRICE_BANDS.find((b) => b.value === v)!; bandRef.current = band.test;
        say("coin", sayLine("price", { x: band.label }), `${band.label} for ${merged.dishLabel ?? "a meal"}`);
        fx.current.range = null; dir.nudge({ b: -10, z: 0.25 }, 1.6); // price: a sideways swing
        await eliminate(guard((p) => band.test(priceOf ? priceOf(p) : cravingPrice(p, parsed.dish, parsed.terms))), (p) => ((p.lat * 977 + p.lng * 463) % 1 + 1) % 1 * 1100, 1300);
        frameLeft(1200); await sleep(500);
      } else if (qq.id === "style" || qq.id === "diet") {
        const keep: Record<string, (p: SamplePlace) => boolean> = {
          quick: (p) => p.style !== "sit", sit: (p) => p.style !== "quick",
          veg: (p) => p.veg >= 2, any: () => true,
        };
        const lines: Record<string, [string, string]> = {
          quick: ["Quick bite. Dropping the white-tablecloth spots…", "Quick bite"],
          sit: ["Sit-down it is. Dropping the counter-only places…", "Sit-down"], veg: ["Checking menus for vegetarian dishes…", "Vegetarian options"], any: ["Easy. Keeping them all.", "No filter"],
        };
        say("drive", lines[v][0], lines[v][1]);
        if (v === "any") await sleep(500);
        else { await sleep(700); await eliminate(guard(keep[v]), (p) => ((p.lat * 977 + p.lng * 463) % 1 + 1) % 1 * 1100, 1300); }
        frameLeft(1200); await sleep(500);
      } else {
        say("drive", sayLine("narrow")); dir.nudge({ b: 8, z: -0.3 }, 1.6); // kind of food: a slow pull back and turn
        await eliminate((p) => p.group === v, (p) => p.mi * 220, 1300); frameLeft(1200);
      }
    }
    fx.current.range = null;
    if (aliveRef.current.length === 0) { say("shrug", sayLine("none"), "0 exact matches"); setPhase("done"); return; }
    const ranked = balancedPick(aliveRef.current, alts, aliveRef.current.length, tasteRef.current);
    let final = ranked.slice(0, TARGET);
    const why = new Map<string, { dish: string | null; why: string }>();
    if (ranked.length > TARGET) {
      say("phone", sayLine("rank", { n: TARGET }), "Picking the best 5");
      // With the model on, Haiku chooses from the best dozen by our own ranking (the server builds the prompt; the radius was already enforced);
      // without it, or when it fails, the ranking alone chooses. Either way the cut to 5 plays out in about a second and a half.
      // A vibe or activity ask ("cool vibes", "watch the game") is the model's to choose, from places that could fit, not only the top rated.
      const sports = /\b(game|games|match|sports?|football|nfl|nba|fight|ufc|watch)\b/i.test(query);
      const tight = /\b(sports|pub|public house|tavern|brewery|brewing|taproom|taphouse|tap house|beer hall|irish|bar (?:&|and) grill|alehouse|drafthouse|gastropub)\b/i;
      const venue = /\b(bar|pub|tavern|brewery|brewing|taproom|taphouse|alehouse|grill|sports|lounge|cantina|rooftop|patio|gastropub|drafthouse)\b/i;
      const dull = /\b(coffee|cafe|caf[eé]|bakery|bake|bakeshop|donuts?|smoothie|juice|a[cç]ai|boba|tea|ice cream|creamery|yogurt|denmark|danish|dessert|desserts|brunch|breakfast|pastry|sweets)\b/i;
      const byReviews = (x: SamplePlace, y: SamplePlace) => (y.reviews ?? 0) - (x.reviews ?? 0);
      const pool = u.kind === "search" && u.vibe ? ranked.filter((x) => !dull.test(x.name + " " + x.cuisine)) : ranked;
      const first = sports ? [...pool.filter((x) => tight.test(x.name + " " + x.cuisine))].sort(byReviews).slice(0, 10) : pool.filter((x) => venue.test(x.name + " " + x.cuisine)).slice(0, 7);
      const cand = u.kind === "search" && u.vibe ? [...new Map([...first, ...pool.filter((x) => venue.test(x.name + " " + x.cuisine)).slice(0, 4), ...pool.slice(0, 4), ...pool, ...ranked].map((x) => [x.id, x])).values()].slice(0, 14) : ranked.slice(0, 8);
      const picks = ai && (!clear || PICK_CLEAR || (u.kind === "search" && u.vibe)) ? await aiPick(query, cand) : null; if (id !== runId.current) return;
      const byId = new Map(ranked.map((x) => [x.id, x]));
      const chosen: SamplePlace[] = [];
      for (const pk of picks ?? []) { const pl = byId.get(pk.id); if (pl && pl.mi <= limitRef.current && !chosen.includes(pl)) { chosen.push(pl); why.set(pl.id, { dish: pk.dish, why: pk.why }); } }
      for (const pl of (u.kind === "search" && u.vibe ? ranked.filter((x) => !/\b(coffee|cafe|caf[eé]|bakery|donuts?|smoothie|juice|a[cç]ai|boba|ice cream|denmark|danish|dessert|brunch|breakfast|pastry)\b/i.test(x.name + " " + x.cuisine)).concat(ranked) : ranked)) { if (chosen.length >= TARGET) break; if (!chosen.includes(pl)) chosen.push(pl); }
      final = chosen.slice(0, TARGET);
      const keep = new Set(final.map((x) => x.id));
      const cutMs = Math.min(1500, ranked.length * 120), rankOf = new Map(ranked.map((x, i) => [x.id, i]));
      await eliminate((p) => keep.has(p.id), (p) => ((rankOf.get(p.id) ?? 0) / ranked.length) * cutMs, cutMs);
      frameLeft(1100); await sleep(500);
    }
    final = final.filter((p) => p.mi <= limitRef.current); // the radius is a hard limit, whatever the ranking or the model says
    const rows = makeRows(final, alts, multi).map((r) => {
      const m = why.get(r.p.id); if (!m) return r;
      const ra = alts[Math.max(0, fitAny(r.p, alts).alt)], test = ra.dish || ra.terms.length ? itemTest(ra) : null;
      const d0 = m.dish ? r.p.menu.find((x) => x.name === m.dish) : null;
      const d = d0 && (!test || test(d0)) ? d0 : null; // the model's dish only when it is the dish they named
      return { ...r, why: m.why || undefined, ...(d ? { dish: d.name, price: d.price } : {}) };
    });
    const note = (missing.length ? `Nothing for ${missing.join(" or ")}, so these are all ${alts.map(altLabel).filter((l) => !missing.includes(l)).join(" or ")}. ` : "") + (!u.weak && u.kind === "search" && u.note && alts.every((x) => x.any) ? `Here ${final.length === 1 ? "is the best-rated one" : `are the ${final.length} best-rated`} that fit. ${u.note}` : final.length === TARGET ? sayLine("done5", { n: TARGET }) : (final.length === 1 ? sayLine("done1") : sayLine("doneN", { n: final.length })));
    await reveal(final, rows, note, id);
  };

  /** An "anything" ask: a real, priced dish that respects what was ruled out ("no seafood", "spicy"), the cheapest when they asked for cheap. */
  const anyDish = (pf: SamplePlace, a: Parsed) => (a.band === "$" ? [...pf.menu].sort((x, y) => x.price - y.price) : pf.menu)[0] ?? null;
  const makeRows = (final: SamplePlace[], alts: ReturnType<typeof parseCravings>, multi: boolean): Winner[] => final.flatMap((p) => {
    const f0 = fitAny(p, alts); const a = alts[f0.alt >= 0 ? f0.alt : 0];
    const pf = restrictMenu(p, a); // only dishes this craving may show: no drinks or add-ons, nothing ruled out, a diet only by dishes that show it
    const f = fitAny(pf, alts);
    const inBand = bandRef.current; const mine = (a.dish || a.terms.length) ? matchedItems(pf, a) : [];
    const fitting = inBand ? mine.filter((m) => inBand(m.price)).sort((x, y) => y.price - x.price)[0] : undefined; // the dish they asked about, at the price they chose
    const cheap = a.band === "$" ? [...mine].sort((x, y) => x.price - y.price)[0] : undefined;
    let d = flavorPick(pf, alts, tasteRef.current, inBand).item ?? cheap ?? fitting ?? (a.dish || a.terms.length ? f.best : anyDish(pf, a)) ?? null;
    // One last check at the end of every path: the dish shown must be the dish they named (a fish taco, not a shrimp taco).
    const test = a.named ? null : itemTest(a);
    if (test && d && (!test(d) || (mine.length && !mine.includes(d)))) d = mine.find(test) ?? null; // the dish line, not a neighbour in the same section
    if (!d && !a.named) return []; // never fall back to the first menu row: no dish that fits, no place
    return [{ p, dish: d?.name ?? p.menu[0]?.name ?? p.name, price: d?.price ?? null, via: f.via, word: a.dish, terms: a.terms, tag: multi ? altLabel(a) : undefined, away: p.mi }];
  });

  /** The big finish. Which one plays is `finale`: 0 is the original spin, 1 to 5 are the new grand reveals. */
  const reveal = async (final: SamplePlace[], rows: Winner[], note: string, id: number) => {
    dir.stop(); fx.current.sweep = false; fx.current.range = null;
    setWinners(rows); setPhase("done");
    say("cheer", note, `${final.length} exact matches`, foodRef.current);
    await sleep(120);
    const m = ctl.current?.map();
    const f = fx.current; const live = () => id === runId.current;
    const dot = (p: SamplePlace, i: number, t0?: number) => ({ lng: p.lng, lat: p.lat, n: i + 1, t0 });
    let camAll: (ms: number) => void = () => {};
    let b: [[number, number], [number, number]] | null = null;
    if (m && final.length) {
      const pad = { top: 110, bottom: cardPad(true), left: 55, right: 55 };
      b = [[Math.min(...final.map((p) => p.lng), CENTER.lng), Math.min(...final.map((p) => p.lat), CENTER.lat)], [Math.max(...final.map((p) => p.lng), CENTER.lng), Math.max(...final.map((p) => p.lat), CENTER.lat)]];
      finalBounds.current = b; m.resize();
      camAll = (ms: number) => { const cam = m.cameraForBounds(b!, { padding: pad, maxZoom: 14, bearing: 0 }); reachFor(ms); if (cam?.center) m.flyTo({ center: cam.center as [number, number], zoom: cam.zoom, bearing: 0, duration: ms, curve: 1.6, essential: true, easing: easeIO }); };
    }
    const hop = (p: SamplePlace, ms: number, zoom: number) => { if (!m) return; reachFor(ms); m.flyTo({ center: [p.lng, p.lat], zoom, bearing: 0, duration: ms, curve: 1.4, essential: true, easing: easeIO, padding: { top: 90, bottom: cardPad(true), left: 40, right: 40 } }); };

    if (finale === 1) {
      // Lights out. The map goes dark and a spotlight opens on each pick in turn, then the dark lifts.
      camAll(1600); await sleep(1500); if (!live()) return;
      const t = nowMs(); f.dim = { t0: t, step: 750, fadeAt: final.length * 750 + 500 };
      f.pins = final.map((p, i) => dot(p, i, t + i * 750 - 200));
      await sleep(final.length * 750 + 1800);
    } else if (finale === 2) {
      // Fly-in. The camera starts far out and tilted, then dives onto the picks while Platey drops in from above.
      if (m && b) {
        const cam = m.cameraForBounds(b, { padding: { top: 110, bottom: cardPad(true), left: 55, right: 55 }, maxZoom: 14, bearing: 0 });
        if (cam?.center) { m.jumpTo({ center: cam.center as [number, number], zoom: Math.max(4, (cam.zoom ?? 12) - 3.2), bearing: -55 }); reachFor(3800); m.flyTo({ center: cam.center as [number, number], zoom: cam.zoom, bearing: 0, duration: 3800, curve: 1.9, essential: true, easing: easeIO }); }
      }
      setAnim("plDrop 1.1s cubic-bezier(.3,.9,.4,1) .5s both");
      await sleep(3300); if (!live()) return;
      f.pins = final.map((p, i) => dot(p, i)); f.pinsT0 = nowMs();
      await sleep(2000);
    } else if (finale === 6) {
      // Lights out and fly-in together. The lights sink while the camera dives from far out and tilted, settling with a
      // spring (no hard stop). Then one spotlight opens per pick with the camera gliding to lean toward each, and
      // finally the lights rise slowly as the camera pulls back to hold all five.
      const STEP = 740; const t0 = nowMs(); f.dim = { t0: t0 + 1e9, step: STEP, fadeAt: final.length * STEP + 700, in0: t0 };
      let home: Cam | null = null;
      if (m && b) {
        const cam = m.cameraForBounds(b, { padding: { top: 110, bottom: cardPad(true), left: 55, right: 55 }, maxZoom: 14, bearing: 0 });
        if (cam?.center) {
          const c = cam.center as unknown as { lng: number; lat: number }; home = { lng: c.lng, lat: c.lat, z: cam.zoom ?? 12, b: 0 };
          m.jumpTo({ center: [c.lng, c.lat], zoom: Math.max(4, home.z - 3.8), bearing: -80 });
          dir.go({ ...home, z: home.z + 0.5, b: 14 }, 1.35); setTimeout(() => dir.go(home!, 2.0), 1800);
        }
      }
      setAnim("plDrop 1.1s cubic-bezier(.3,.9,.4,1) .6s both");
      await sleep(2600); if (!live()) return;
      const t = nowMs(); f.dim = { t0: t, step: STEP, fadeAt: final.length * STEP + 700, in0: t0 };
      f.pins = final.map((p, i) => dot(p, i, t + i * STEP - 200));
      dir.breathe(true); // the sway rides on top of every lean
      for (let i = 0; i < final.length; i++) {
        const sg = i % 2 ? 1 : -1;
        setMood(i % 2 ? "cheer" : "idea"); setLine(`Number ${i + 1}: ${rows[i].p.name}`); // the bulb lights on every other pick
        if (home) dir.go({ lng: home.lng + (final[i].lng - home.lng) * 0.5, lat: home.lat + (final[i].lat - home.lat) * 0.5, z: home.z + 1.1, b: sg * 14 }, 2.0);
        await sleep(STEP * 0.55); if (!live()) return;
        dir.nudge({ b: -sg * 8, z: 0.25 }, 1.4); // mid-lean the camera keeps turning and creeps in
        await sleep(STEP * 0.45); if (!live()) return;
      }
      dir.breathe(false); setMood("cheer"); setLine(note);
      if (home) { dir.go({ ...home, z: home.z - 0.35, b: -5 }, 1.6); await sleep(800); if (!live()) return; dir.go(home, 1.8); }
      await sleep(1500); dir.stop();
    } else if (finale === 3) {
      // Countdown. Platey takes you to #5, then #4, down to #1, and pulls back to show all five.
      f.pins = [];
      for (let k = final.length - 1; k >= 0; k--) {
        setLine(`Number ${k + 1}: ${rows[k].p.name}`); hop(final[k], 1000, 14.6); await sleep(1150); if (!live()) return;
        f.pins = [...f.pins, dot(final[k], k, nowMs() - 250)]; await sleep(k === 0 ? 1300 : 900);
      }
      setLine(note); camAll(2200); await sleep(2300);
    } else if (finale === 4) {
      // Shockwave. All five slam down at once, rings roll out across the map, and the camera shudders.
      camAll(1300); await sleep(1300); if (!live()) return;
      const t = nowMs(); const mid = { lng: final.reduce((a, p) => a + p.lng, 0) / final.length, lat: final.reduce((a, p) => a + p.lat, 0) / final.length };
      f.pins = final.map((p, i) => dot(p, i, t - 330)); f.shock = { t0: t + 130, ...mid };
      setAnim("plSlam .9s cubic-bezier(.3,.8,.4,1) both");
      if (m) { for (let k = 0; k < 14; k++) { await sleep(34); if (!live()) return; const amp = 11 * (1 - k / 14) * (k % 2 ? 1 : -1); m.panBy([amp, amp * 0.45], { animate: false }); } }
      await sleep(1500); f.shock = null;
    } else if (finale === 5) {
      // The hero shot. Dive onto #1 alone, hold on it, then pull back and let the other four land around it.
      f.pins = []; hop(final[0], 2300, 16); await sleep(2500); if (!live()) return;
      f.pins = [dot(final[0], 0, nowMs() - 250)]; f.focus = { lng: final[0].lng, lat: final[0].lat }; setLine(`Number 1: ${rows[0].p.name}`);
      await sleep(1900); if (!live()) return;
      f.focus = null; setLine(note); camAll(2300); await sleep(1800); if (!live()) return;
      const t = nowMs(); f.pins = [f.pins[0], ...final.slice(1).map((p, i) => dot(p, i + 1, t + i * 260 - 250))];
      await sleep(2200);
    } else {
      // 0: the original. Platey spins on the spot, the camera swoops, the pins drop one by one.
      setAnim("plSpin2 1.5s cubic-bezier(.3,.7,.3,1) both"); setTimeout(() => setAnim(null), 1700);
      camAll(2200);
      await sleep(1500); if (!live()) return;
      f.pins = final.map((p, i) => dot(p, i)); f.pinsT0 = nowMs();
      await sleep(2600);
    }
    if (!live()) return;
    setMood("found");
  };

  // Demo for the finale samples: skip the questions and go straight to the reveal with five tacos picks.
  useEffect(() => {
    if (!demo) return;
    let off = false;
    (async () => {
      for (let i = 0; i < 80 && !ctl.current?.map(); i++) await sleep(150);
      await sleep(1800); if (off) return;
      const alts = parseCravings("tacos"); const final = balancedPick(all, alts, TARGET);
      setAliveBoth(final);
      const id = ++runId.current;
      await reveal(final, makeRows(final, alts, false), "Found your 5. Every one is exactly that!", id);
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  // While nobody is typing or tapping, the camera breathes on its own: a slow sway, never a restart.
  useEffect(() => {
    if (phase === "done") { dir.stop(); return; }
    if (phase !== "idle" && phase !== "asking") { dir.breathe(false); return; }
    if (calm) return;
    const t = setTimeout(() => dir.breathe(true), 500);
    return () => clearTimeout(t);
  }, [phase, dir, calm]);

  const locState = useRef<"granted" | "denied" | null>(null); // set when real mode asked for location on open
  const pending = useRef<string | null>(null);              // a craving typed while the menus were still loading
  const send = () => { const v = text.replace(/\s+/g, " ").trim(); if (v.length < 2 || !/[a-z0-9\u00c0-\u024f]/i.test(v) || phase !== "idle") return; if (left === 0) { say("hello", sayLine("limit"), "Daily limit reached"); return; }
    if (!ready) { pending.current = v; setText(""); setAsked(v); say("think", "One sec, pulling up the menus. I'll start right away!", "Loading restaurants"); return; }
    void (async () => {
    if (locState.current === "granted" || fbRef.current) { setText(""); void run(v); return; } // with no usable location he starts from a San Diego spot instead of refusing
    // Platey needs to know where you are: ask again if location is off (the system prompt if iOS never got an answer), and say where to turn it on if iOS already blocked it.
    // Local dev carries on from the default centre, since a browser that blocks location could never be used to test.
    if (!DEV && (await geoPermission()) !== "granted" && (await ensureLocationPermission()) === "denied") { say("hello", "I need your location to find places near you. Turn it on in Settings → PlateMaps → Location, then ask me again!", "Location is off"); return; }
    setText(""); void run(v);
  })(); };
  useEffect(() => { if (!autoQ) return; const t = setTimeout(() => { void run(autoQ); }, 2200); return () => clearTimeout(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready && pending.current) { const v = pending.current; pending.current = null; void run(v); } }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // Closing stops whatever he is in the middle of: every step of a run checks its id, so a bumped one ends it quietly.
  useEffect(() => () => { runId.current++; pending.current = null; }, []);
  const reset = () => { runId.current++; if (onAgain) onAgain(); else location.reload(); };

  const zoomBy = (by: number) => {
    const m = ctl.current?.map(); if (!m) return;
    const c = m.getContainer(); // around the middle of the map they can see, not the part behind the card
    m.easeTo({ zoom: m.getZoom() + by, around: m.unproject([c.clientWidth / 2, (c.clientHeight * (1 - CALM_CARD)) / 2]), duration: 250 });
  };
  /** The slider moved: the same search again inside that many miles, fetching farther menus when it passes what is loaded. */
  const applyWithin = async (v: number) => {
    const search = searchRef.current; if (!search) return;
    const id = runId.current, turn = ++dragId.current, miles = v >= SLIDER.max ? COUNTY_MILES : v;
    if (miles > nearMi.current) setLine("Looking farther out…");
    const { picks } = await searchReal(search.said, search.query, env(), { limit: SLIDER_PINS, within: miles });
    if (id !== runId.current || turn !== dragId.current) return; // they kept dragging
    if (selRef.current && !picks.some((k) => k.p.id === selRef.current?.p.id)) { selRef.current = null; setSel(null); }
    show(picks);
    setLine(picks.length ? `${picks.length} ${picks.length === 1 ? "place" : "places"} ${v >= SLIDER.max ? readMarket() === "denver" ? "all over the Denver area" : "all over the county" : `within ${v} ${v === 1 ? "mile" : "miles"}`}.` : "Nothing that close. Drag it out a bit.");
    if (picks.length) frameOn(picks.map((k) => k.p));
  };
  const slide = (v: number) => { setWithin(v); dragId.current++; clearTimeout(dragT.current); dragT.current = setTimeout(() => void applyWithin(v), 220); };

  /** Hover, focus or a touch on a result turns its dot green on the map and eases the camera to it, like the quiz. */
  const focusOn = (p: SamplePlace | null) => {
    const m = ctl.current?.map(); if (!m) return;
    if (calm) { if (p) m.easeTo({ center: [p.lng, p.lat], offset: [0, -Math.round(cardPad(true, CALM_CARD) / 2) + 20], duration: 350, easing: easeIO }); return; }
    fx.current.focus = p ? { lng: p.lng, lat: p.lat } : null;
    if (p) m.easeTo({ center: [p.lng, p.lat], zoom: Math.max(m.getZoom(), 13), bearing: 0, offset: [0, -Math.round(cardPad(true) / 2) + 20], duration: 450, easing: easeIO });
    else if (finalBounds.current) { const cam = m.cameraForBounds(finalBounds.current, { padding: { top: 110, bottom: cardPad(true), left: 55, right: 55 }, maxZoom: 14 }); if (cam?.center) m.easeTo({ center: cam.center as [number, number], zoom: cam.zoom, duration: 500, easing: easeIO }); }
  };

  /** First tap lights the dot and shows where it is; the little "Open menu" tag then goes to its page. */
  const choose = (w: Winner) => {
    if (selRef.current?.p.id === w.p.id) { setMenuOf(w); return; }
    selRef.current = w; setSel(w); focusOn(w.p);
  };
  useEffect(() => {
    if (!sel) return;
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const m = ctl.current?.map(); const el = popRef.current; if (!m || !el) return;
      const pt = m.project([sel.p.lng, sel.p.lat]);
      el.style.transform = `translate(${Math.round(pt.x)}px, ${Math.round(pt.y - 16)}px) translate(-50%, -100%)`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sel]);

  return (
    <CtlCtx.Provider value={ctxValue}>
      <style>{`@keyframes plIn{from{opacity:0;transform:translateY(10px) scale(.97)}}@keyframes plUp{from{transform:translateY(100%)}}@keyframes plSpin2{0%{transform:perspective(800px) rotateY(0) translateY(0) scale(1)}30%{transform:perspective(800px) rotateY(360deg) translateY(-54px) scale(1.14)}64%{transform:perspective(800px) rotateY(720deg) translateY(0) scale(1.06)}80%{transform:perspective(800px) rotateY(720deg) translateY(-12px) scale(1.02)}100%{transform:perspective(800px) rotateY(720deg) translateY(0) scale(1)}}@keyframes plDrop{0%{transform:translateY(-300px) scale(.9)}55%{transform:translateY(0) scale(1.08,.9)}75%{transform:translateY(-14px) scale(.97,1.04)}100%{transform:translateY(0) scale(1)}}@keyframes plSlam{0%{transform:translateY(0) scale(1)}25%{transform:translateY(-60px) scale(1.18)}45%{transform:translateY(0) scale(1.14,.86)}65%{transform:translateY(-10px) scale(.98,1.03)}100%{transform:translateY(0) scale(1)}}@keyframes plPop{from{opacity:0;transform:translateY(26px) scale(.9)}}@keyframes plPulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
      <div className="fixed inset-0 z-[70] flex flex-col" style={{ background: "#F7F4EC" }}>
        {/* The real map, full-bleed behind everything */}
        <div className="absolute inset-0 overflow-hidden bg-[#191c22]">
          <div className="h-full [&>div]:h-full [&_.map-fun-tiles]:h-full [&_.map-fun-tiles]:rounded-none [&_.maplibregl-ctrl]:hidden" aria-hidden={!(calm && phase === "done")}
            onClickCapture={calm ? (e) => { if (!(e.target as Element).closest("[data-pin]")) e.stopPropagation(); } : undefined /* moving the map is free; only his pins open a place */}>
            <RestaurantMap restaurants={alive.map(toMap)} commentsByRestaurant={{}} mode="discover" searchField={Field} openingView={frame} />
          </div>
          <FxCanvas fx={fx} getMap={getMap} />
          {!calm && <div className="absolute inset-0" style={{ touchAction: "pan-y" }} />}
          {calm && !menuOf && (
            <div className="absolute right-3 top-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] z-20 flex w-11 flex-col overflow-hidden rounded-full bg-black/70 text-white">
              <button type="button" onClick={() => zoomBy(1)} aria-label="Zoom in" className="flex h-11 items-center justify-center text-xl leading-none active:bg-white/20 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange">+</button>
              <button type="button" onClick={() => zoomBy(-1)} aria-label="Zoom out" className="flex h-11 items-center justify-center text-xl leading-none active:bg-white/20 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pm-orange">−</button>
            </div>
          )}
          {calm && phase === "done" && <PlatelyPins pins={pins} selected={sel?.p.id ?? null} getMap={getMap} onOpen={openPin} />}
          {onClose && !menuOf && (
            <button type="button" onClick={onClose} aria-label="Close Ask Platey" className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white focus-visible:outline-2 focus-visible:outline-pm-orange">✕</button>
          )}
          {!calm && sel && phase === "done" && !menuOf && (
            <button ref={popRef} type="button" onClick={() => setMenuOf(sel)} className="absolute left-0 top-0 z-10 flex h-11 items-end pb-1" style={{ animation: "plIn .3s both" }}>
              <span className="mono-label whitespace-nowrap rounded-full bg-white px-3 py-1 text-[10px] text-pm-orange-text">Open menu →</span>
            </button>
          )}
          {!calm && <div className="pointer-events-none absolute left-3 top-3 text-white">
            <div className="font-mono text-4xl leading-none tabular-nums">{count}</div>
            <div className="mono-label mt-1 text-[10px] text-[#f3b894]">{phase === "done" ? "exact matches" : "places left"}</div>
          </div>}
          <div className={`pointer-events-none absolute left-3 flex flex-col items-start ${calm ? "top-3" : "top-[84px]"}`}>
          {!calm && <div className="pointer-events-none flex w-fit max-w-[calc(100vw-84px)] items-center gap-2 rounded-full bg-[#191c22]/85 px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-pm-orange" style={{ boxShadow: "0 0 8px #E8591A", animation: phase === "working" ? "plPulse .9s infinite" : undefined }} />
            <span className="mono-label truncate text-[10px] text-[#f3d9c8]">{status}</span>
          </div>}
            {heard && <span className="mono-label mt-1.5 rounded-full bg-[#191c22]/85 px-3 py-1 text-[10px] text-white">Read by: {heard}</span>}
            {chips.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {chips.map((c, i) => <span key={c} className="mono-label rounded-full bg-white px-3 py-1 text-[10px] text-pm-orange-text" style={{ animation: `plIn .45s ${i * 0.15}s both` }}>{c.length > 22 ? `${c.slice(0, 21)}…` : c}</span>)}
            </div>
            )}
          </div>
          <button type="button" onClick={reset} aria-label="Start over" className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-lg text-white">×</button>
        </div>

        {/* Floating card, Platey perched on its edge */}
        <div className="absolute inset-x-2.5 bottom-3 flex flex-col rounded-[28px] bg-white shadow-[0_10px_40px_rgba(0,0,0,.35)]" data-plcard={phase === "done" ? "done" : phase === "asking" ? "ask" : phase === "working" ? "work" : "idle"} style={{ height: phase === "done" ? (calm ? `${CALM_CARD * 100}%` : "52%") : phase === "asking" ? 196 : phase === "working" ? 176 : 244, transition: phase === "done" && !calm ? "height 1s cubic-bezier(.34,1.35,.5,1)" : "height .8s cubic-bezier(.3,.8,.3,1)" }}>
          <PlatelyChar halo food={food} style={anim ? { animation: anim } : undefined} mood={reaching && phase === "working" && (mood === "drive" || mood === "circle") ? "reach" : mood} className={`pointer-events-none absolute right-5 ${phase === "done" ? (calm ? "-top-[70px] h-[80px] w-[70px]" : "-top-[112px] h-[126px] w-[112px]") : "-top-[128px] h-[144px] w-[128px]"}`} />
          {calm && phase === "done" && within != null && (
            <label className="absolute -top-14 left-0 right-[96px] flex h-12 items-center gap-3 rounded-full bg-[#191c22]/90 pl-4 pr-3">
              <style>{`input.plmi{-webkit-appearance:none;appearance:none;background:transparent;height:44px;margin:0}input.plmi::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:rgba(255,255,255,.35)}input.plmi::-moz-range-track{height:4px;border-radius:2px;background:rgba(255,255,255,.35)}input.plmi::-webkit-slider-thumb{-webkit-appearance:none;width:30px;height:30px;margin-top:-13px;border-radius:9999px;background:var(--pm-orange);border:2px solid #fff}input.plmi::-moz-range-thumb{width:26px;height:26px;border-radius:9999px;background:var(--pm-orange);border:2px solid #fff}`}</style>
              <span className="w-[52px] shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-white">{within}{within >= SLIDER.max ? "+" : ""} mi</span>
              <input type="range" min={SLIDER.min} max={SLIDER.max} step={SLIDER.step} value={within} onChange={(e) => slide(Number(e.target.value))} aria-label="Distance in miles" aria-valuetext={within >= SLIDER.max ? "Anywhere in the county" : `${within} miles`}
                className="plmi min-w-0 flex-1 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange" />
            </label>
          )}
          {phase !== "done" ? (
            <div className="flex min-h-0 flex-1 flex-col px-3.5 pb-3.5 pt-3.5">
              <div key={line} className="w-fit max-w-[92%] rounded-2xl rounded-bl-sm bg-[#F7F4EC] px-4 py-3 font-display text-base font-semibold leading-tight text-zinc-900" style={{ animation: "plIn .4s both" }}>{line}</div>
              {phase === "asking" && q && (
                q.id === "distance" ? (
                <div className="mt-2.5">
                  <div className="flex items-baseline justify-between"><span className="font-mono text-2xl font-semibold text-zinc-900">{miles} mi</span>{/* eslint-disable-next-line react-hooks/refs */}
                  <span className="mono-label text-[11px] text-pm-orange-text">{countWithin(miles)} places inside</span></div>
                  <input type="range" min={MILES_MIN} max={MILES_MAX} step={1} value={miles} aria-label="How many miles" onChange={(e) => showCircle(Number(e.target.value))} className="mt-1 h-11 w-full accent-[#E8591A]" />
                  <div className="flex items-center justify-between"><span className="mono-label text-[10px] text-zinc-500">{MILES_MIN} mi · {MILES_MAX} mi</span>
                    <button type="button" onClick={() => answer.current?.(String(milesRef.current))} className="min-h-11 rounded-full bg-pm-orange px-6 text-sm font-semibold text-white" style={{ background: "#E8591A" }}>Go</button></div>
                </div>
                ) : (
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {q.options.map((o, i) => (
                    <button key={o.value} type="button" onClick={() => { setPick(o.value); setTimeout(() => answer.current?.(o.value), 280); }}
                      className={`mono-label min-h-11 whitespace-nowrap rounded-full px-3 text-[11px] transition-all duration-200 ${pick === o.value ? "scale-105 text-white" : "bg-[#F7F4EC] text-zinc-900"}`}
                      style={{ animation: `plIn .35s ${i * 0.07}s both`, ...(pick === o.value ? { background: "#E8591A" } : {}) }}>
                      {o.label} <span className={pick === o.value ? "text-white/80" : "text-pm-orange-text"}>· {o.count}</span>
                    </button>
                  ))}
                </div>
                )
              )}
              <div className={`mt-auto ${phase === "asking" ? "hidden" : ""}`}>
                {phase === "idle" && fb && startName && (
                  <label className="mono-label mb-2 flex min-h-9 items-center justify-center gap-2 text-[10px] text-zinc-500">
                    Searching from
                    <select value={startName} onChange={(e) => moveStart(e.target.value)} aria-label="Where to search from" className="min-h-9 rounded-full bg-[#F7F4EC] px-3 text-[11px] text-pm-orange-text">
                      {Object.keys(START_SPOTS[readMarket()]).map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                )}
                {phase === "idle" && (
                  <div className="mb-2 flex gap-2 overflow-x-auto">
                    {["pasta, italian", "tacos near me", "ramen"].map((s) => <button key={s} type="button" onClick={() => setText(s)} className="mono-label min-h-9 shrink-0 rounded-full bg-[#F7F4EC] px-3 text-[10px] text-pm-orange-text">{s}</button>)}
                  </div>
                )}
                <div className="flex h-[52px] items-center rounded-full bg-[#F7F4EC] pl-5 pr-1.5">
                  <input autoFocus={!autoQ} value={text} onChange={(e) => setText(e.target.value)} maxLength={120} enterKeyHint="send" onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()} disabled={phase !== "idle"}
                    placeholder={phase === "idle" ? "Type what you're craving…" : asked ? `${asked} · on it…` : "Platey is on it…"} className="min-w-0 flex-1 bg-transparent text-base text-zinc-900 outline-none placeholder:text-zinc-500" autoComplete="off" />
                  <button type="button" onClick={send} className="min-h-11 rounded-full px-5 text-sm font-semibold text-white" style={{ background: "#E8591A", opacity: phase === "idle" && text.trim() ? 1 : 0.45 }}>Send</button>
                </div>
                {left !== null && phase === "idle" && <div className="mono-label mt-1.5 text-center text-[10px] text-zinc-500">{left === 0 ? "No prompts left today" : `${left} of 10 prompts left today`}</div>}
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col px-3.5 pb-3 pt-3.5">
              <div className="w-fit max-w-[62%] rounded-2xl rounded-bl-sm bg-[#F7F4EC] px-3 py-2 font-display text-sm font-semibold text-zinc-900" style={{ animation: "plIn .4s both" }}>{line}</div>
              <ul className="mt-2 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto" onMouseLeave={calm ? undefined : () => focusOn(selRef.current?.p ?? null)}>
                {winners.map((w, i) => { const { p, dish, price, via, tag, away } = w; return (
                  <li key={p.id} style={{ animation: calm ? undefined : `plPop .55s ${0.55 + i * 0.14}s cubic-bezier(.3,1.5,.5,1) both` }}>
                    <button type="button" onClick={() => choose(w)}
                      onMouseEnter={calm ? undefined : () => focusOn(p)} onFocus={calm ? undefined : () => focusOn(p)} onBlur={calm ? undefined : () => focusOn(selRef.current?.p ?? null)}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[#d9ffd0] focus-visible:bg-[#d9ffd0] focus-visible:outline-2 focus-visible:outline-pm-orange ${sel?.p.id === p.id ? "bg-[#d9ffd0]" : "bg-[#F7F4EC]"}`}>
                      <span className="mono-label flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] text-white" style={{ background: "#E8591A" }}>{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-base font-semibold text-zinc-900">{p.name}</span>
                        {w.why && <span className="block text-xs italic text-zinc-700">{w.why}</span>}
                        <span className="block truncate text-xs text-pm-grey-text">{dish ? `${dish}${price ? ` · $${price.toFixed(0)}` : ""} · ` : ""}{p.cuisine} · {p.hood}{via === "name" ? " · named for it" : ""}{tag ? ` · for ${tag}` : ""}</span>
                      </span>
                      <span className="mono-label shrink-0 text-right text-[10px] text-pm-orange-text">{p.plate != null ? `${p.plate}% · ` : ""}{away.toFixed(1)} mi<br /><span className="text-pm-grey-text">{sel?.p.id === p.id ? (calm ? "Open →" : "Open menu →") : "Show on map"}</span></span>
                    </button>
                  </li>
                ); })}
                {winners.length === 0 && <li className="text-sm text-pm-grey-text">{calm ? "No places in that distance." : "Nothing matched exactly. Nothing approximate is shown."}</li>}
              </ul>
              {widen !== null && winners.length === 0 && <button type="button" onClick={() => { presetMiles.current = widen; void run(asked ?? ""); }} className="mono-label mt-2 min-h-11 self-center rounded-full px-5 text-[11px] text-white" style={{ background: "#E8591A" }}>Widen to {widen} mi</button>}
              <button type="button" onClick={reset} className="mono-label mt-2 min-h-11 self-center rounded-full bg-zinc-900 px-5 text-[11px] text-white">Ask again</button>
            </div>
          )}
        </div>

        {/* Their menu */}
        {menuOf && real && <PlaceSheet key={menuOf.p.id} id={String(menuOf.p.id)} name={menuOf.p.name} onClose={() => setMenuOf(null)} />}
        {menuOf && !real && (
          <div className="absolute inset-0 z-10 flex flex-col" style={{ background: "#F7F4EC", animation: "plUp .45s cubic-bezier(.3,.8,.3,1) both" }}>
            <div className="flex items-start gap-3 px-4 pb-3 pt-4">
              <div className="min-w-0 flex-1">
                <div className="mono-label text-[10px] text-pm-grey-text">{menuOf.p.cuisine} · {menuOf.p.hood} · {menuOf.p.mi.toFixed(1)} mi</div>
                <h2 className="truncate font-display text-2xl font-semibold text-zinc-900">{menuOf.p.name}</h2>
                <div className="mono-label mt-0.5 text-[10px] text-pm-orange-text">{menuOf.p.plate != null ? `${menuOf.p.plate}% plate score` : "Not rated yet"}</div>
              </div>
              <button type="button" onClick={() => setMenuOf(null)} aria-label="Back to results" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-lg text-zinc-900">×</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
              {[...new Set(menuOf.p.menu.map((m) => m.section))].map((sec) => (
                <section key={sec} className="mb-4">
                  <h3 className="mono-label mb-2 text-[10px] text-pm-grey-text">{sec}</h3>
                  <ul className="overflow-hidden rounded-2xl bg-white">
                    {menuOf.p.menu.filter((m) => m.section === sec).map((m) => {
                      const hit = menuOf.word ? dishMatches(m.name, m.section, menuOf.word) : menuOf.terms.some((t) => m.name.toLowerCase().includes(t));
                      return (
                        <li key={m.name} className="flex items-center justify-between gap-3 border-b border-[#F7F4EC] px-4 py-3 last:border-b-0" style={hit ? { background: "#fff6ef" } : undefined}>
                          <span className="min-w-0 text-sm text-zinc-900">{hit && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-pm-orange align-middle" />}{m.name}</span>
                          <span className="mono-label shrink-0 text-xs text-zinc-900">${m.price.toFixed(2)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        )}
      </div>
    </CtlCtx.Provider>
  );
}

/** Calm mode's results card is shorter, so the map stays the main thing. A share of the screen's height. */
const CALM_CARD = 0.4;

/** Bottom camera padding so the map frames what is visible above the floating card. */
function cardPad(done: boolean, share = 0.52) {
  const h = typeof window === "undefined" ? 780 : window.innerHeight;
  const sizes: Record<string, number> = { idle: 244, work: 176, ask: 196 };
  const el = typeof document === "undefined" ? null : document.querySelector("[data-plcard]");
  const k = el?.getAttribute("data-plcard") ?? "idle";
  return (done ? Math.round(h * share) : sizes[k] ?? 244) + 40;
}

/** When the expanding scanner (radius = maxMi * ease(u)) reaches a place that is `mi` away, in ms. */
const ringAt = (mi: number, maxMi: number, ms: number) => (1 - Math.cbrt(1 - clamp01(mi / maxMi))) * ms;
