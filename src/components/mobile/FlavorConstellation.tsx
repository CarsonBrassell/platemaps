"use client";

import { useEffect, useRef } from "react";
import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";
import { FLASH, KICK_LEN, spokeLength, type FlavorFlashSpec } from "@/lib/flavorFlashTiming";

/**
 * The flavor wheel drawn as a constellation (picked by Calvin 2026-11-24, mockup
 * ~/flavor-tree.html). Collapsed it is the familiar ring of family arcs with one
 * spoke per flavor. Tapping a family opens its stars: basics on the inner orbit
 * (the wheel's own flavors), then a regional orbit and a rare orbit, each star
 * linked to the one it grows from. Hollow stars are still to find.
 *
 * Only rendered inside PhoneFlavorProfile, which is already gated to the For me
 * accounts (lib/forMeGate.ts). Lit stars come from the caller's own snapshot:
 * a basic is lit when the wheel leans toward it, a regional or rare star when
 * one of their scored plates names it (and that lights the stars it grows from).
 *
 * Drawn imperatively into one <svg> because the open/close tween re-lays out
 * every spoke per frame; React only owns the container.
 */

/* Family, short word, colour, tree: basics split by ";", "basic>regional|regional",
   rares in (a/b). Basics are the wheel's own flavor names. */
const TREE: [string, string, string, string][] = [
  ["Heat and smoke", "Heat", "#E2622A", "Spicy>Sichuan(Mala hot pot)|Thai chili(Nam prik)|Nashville hot;Smoky>Mesquite(Binchotan)|Chipotle;Sweet heat>Gochujang(Mango habanero)|Hot honey;Charred>Al pastor;Warm spice>Berbere(Ras el hanout)"],
  ["Rich and melty", "Rich", "#C9952B", "Cheese>Burrata(Stracciatella)|Raclette;Creamy>Tahini(Labneh);Buttery>Brown butter(Beurre blanc);Rich>Pork belly;Nutty>Pesto;Premium>Wagyu(A5 wagyu)|Truffle(White truffle)|Caviar"],
  ["Meat", "Meat", "#8E3B46", "Meat>Carnitas(Lengua)|Birria(Goat birria);Cured>Prosciutto(Jamón ibérico)|Chorizo;Poultry>Yakitori(Duck tongue)|Fried chicken;Offal>Tripe(Bone marrow);Red meat>Brisket(Dry-aged);Low and slow>Barbacoa|Oxtail;Braised>Short rib(Osso buco)"],
  ["Carbs and comfort", "Carbs", "#A9865A", "Brunch>Chilaquiles(Shakshuka)|Benedict;Crispy>Tempura;Garlic, onion>Garlic noodles;Noodles>Udon(Soba)|Pad thai;Pasta>Cacio e pepe;Bread, dough>Sourdough(Injera);Carbs>Dumplings(Xiao long bao);Fried>Pani puri;Brothy>Ramen(Tsukemen)|Pho;World foods>Pupusa(Tlayuda)"],
  ["Fresh and bright", "Fresh", "#4F8A4B", "Bitter>Radicchio;Herbs>Shiso(Lovage)|Chimichurri;Fruity>Tamarind;Pickled, tangy>Giardiniera;Greens>Watercress;Fresh, light>Gazpacho(Ajo blanco);Fermented>Kimchi(Natto)|Kombucha;Citrus>Yuzu(Finger lime)|Calamansi;Sour>Verjus"],
  ["Sea", "Sea", "#2F7F86", "Raw fish>Ceviche(Aguachile)|Sashimi(Uni)|Poke;Seafood>Oysters(Percebes/Geoduck)|Fish tacos"],
  ["Sweets and sips", "Sweet", "#B8578F", "Sweet>Ube(Halo-halo)|Mochi;Drinks>Horchata(Chicha morada)|Boba|Matcha;Dessert>Churros(Kunafa)|Tres leches"],
];

const INK = "#2a2622", GREY = "#665c4e", TAN2 = "#b8a88c", LOCKC = "#857a69", ORANGE = "#a8481a", CARD = "#fffdf8";
const NS = "http://www.w3.org/2000/svg", C = 205, R0 = 78, K = 88, GAP = 26;
const HINT_KEY = "pmConstellationHint";

type Star = { name: string; on: boolean };
type Spoke = { f: number; t: number; s: Star; score: number };
type Vis = { w: number; len: number; lab: number; wd: number };

const hsh = (n: string, k: number) => { let h = k * 7919; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) | 0; return ((h >>> 0) % 1000) / 1000; };
const mix = (hex: string, t: number) => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * t)); return `rgb(${c})`; };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const pt = (r: number, d: number): [number, number] => [C + r * Math.cos((d * Math.PI) / 180), C + r * Math.sin((d * Math.PI) / 180)];
const arcD = (r: number, a1: number, a2: number, rev?: boolean) => { const [x1, y1] = pt(r, rev ? a2 : a1), [x2, y2] = pt(r, rev ? a1 : a2); return `M${x1} ${y1}A${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} ${rev ? 0 : 1} ${x2} ${y2}`; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const words = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/* The word-list wheel (lib/flavorWheelLive.ts) carries Pasta and Noodles where the
   hand-built and scored wheels carry one "Pasta, noodles"; draw whichever the wheel has. */
const PASTA_NOODLES = "Pasta, noodles>Udon(Soba)|Cacio e pepe";
const PASTA_AND_NOODLES = "Pasta>Cacio e pepe|Carbonara;Noodles>Udon(Soba)|Dan dan";
const splitTree = TREE.map(([a, b, c, t]) => [a, b, c, t.replace(PASTA_NOODLES, PASTA_AND_NOODLES)] as [string, string, string, string]);
const treeFor = (has: (n: string) => boolean) => (!has("Pasta, noodles") && (has("Pasta") || has("Noodles")) ? splitTree : TREE);

/** The wheel's own flavor names: the first tier of every family in TREE, in either pasta form. */
export const FLAVOR_BASICS: ReadonlySet<string> = new Set([...TREE, ...splitTree].flatMap(([, , , tree]) => tree.split(";").map((bs) => bs.split(">")[0])));

/** What one basic spoke looks like at an instant of the post flash (see `flashSpoke` in mount). */
type SpokeOv = { len: number; lit: boolean; op: number; top: boolean; hot: boolean; tip: number };

/*
 * `flash` turns the same drawing into the post-flash wheel: the whole wheel at
 * rest, no focus, no taps. Instead of `settle()` the overlay drives it by
 * calling `flash.drive.current(ms)`, and each call redraws the basics with that
 * instant's lengths, dimming and labels (spokes the posted dish grows rise from
 * the `before` wheel's length to `data`'s). The arcs, lengths, colours and
 * labels are `draw()` exactly as the profile uses it.
 */
function mount(svg: SVGSVGElement, note: HTMLDivElement, data: FlavorWheel, flash?: FlavorFlashSpec, fit?: boolean) {
  const store = { get: () => { try { return localStorage.getItem(HINT_KEY); } catch { return "1"; } }, set: () => { try { localStorage.setItem(HINT_KEY, "1"); } catch { /* private mode */ } } };
  const scoreOf = new Map(data.wheel.map(([n, s]) => [n, s]));
  const maxS = Math.max(0.01, ...data.wheel.map(([, s]) => s));
  /* Everything the person's scored plates say, to match regional and rare stars by name. */
  const plates = words(Object.entries(data.flavors).map(([k, v]) => `${k.replace("|", " ")} ${v.read}`).join(" \n "));
  const named = (n: string) => new RegExp(`(^|[^a-z])${words(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(plates);

  const PAR: Record<string, string> = {};
  const fams = treeFor((n) => scoreOf.has(n)).map(([full, word, col, tree]) => {
    const b: Star[] = [], r: Star[] = [], x: Star[] = [];
    tree.split(";").forEach((bs) => {
      const [bn, rest] = bs.split(">");
      const B = { name: bn, on: (scoreOf.get(bn) ?? 0) > 0 };
      b.push(B);
      (rest || "").split("|").filter(Boolean).forEach((rs) => {
        const m = rs.match(/^([^(]+)(?:\((.*)\))?$/)!;
        const R = { name: m[1], on: named(m[1]) };
        r.push(R); PAR[R.name] = B.name;
        (m[2] || "").split("/").filter(Boolean).forEach((xs) => { const X = { name: xs, on: named(xs) }; x.push(X); PAR[X.name] = R.name; });
      });
    });
    /* Local preview only: localhost/?sim fakes a mostly-found sky. */
    if (location.hostname === "localhost" && location.search.includes("sim")) [...b, ...r, ...x].forEach((q) => { q.on = hsh(q.name, 3) < 0.7; });
    /* A star you reached lights the path back to its basic. */
    x.forEach((X) => { if (X.on) { const R = r.find((q) => q.name === PAR[X.name]); if (R) R.on = true; } });
    r.forEach((R) => { if (R.on) { const B = b.find((q) => q.name === PAR[R.name]); if (B) B.on = true; } });
    return { full, word, col, tiers: [b, r, x] as Star[][] };
  });

  const S: Spoke[] = [];
  fams.forEach((f, fi) => f.tiers.forEach((list, ti) => list.forEach((s) => S.push({ f: fi, t: ti, s, score: 0.4 + 0.65 * clamp((scoreOf.get(s.name) ?? 0) / maxS) }))));
  const IDX: Record<string, number> = {};
  S.forEach((x, i) => (IDX[x.f + "|" + x.s.name] = i));
  const all = S.map((_, i) => i);
  const KIDS = S.map((x) => all.filter((i) => S[i].f === x.f && S[i].t === x.t + 1 && PAR[S[i].s.name] === x.s.name));
  const SUB: number[][] = [];
  const subOf = (i: number): number[] => SUB[i] || (SUB[i] = [i, ...KIDS[i].flatMap(subOf)]);
  S.forEach((_, i) => subOf(i));
  const LW = S.map((_, i) => (KIDS[i].length ? 0 : 1));
  const famOrder = (fi: number) => {
    const sub = (p: number): number[] => { const k = KIDS[p].map(sub), h = Math.floor(k.length / 2); return [...k.slice(0, h).flat(), p, ...k.slice(h).flat()]; };
    return all.filter((i) => S[i].f === fi && S[i].t === 0).flatMap(sub);
  };
  const ORD0 = all;
  /* ALL: every family open at once, each in its own slice of the ring. */
  const ALL = -1, ORDA = fams.flatMap((_, fi) => famOrder(fi));
  const ORD = fams.map((_, fi) => { const o: number[] = []; let put = false; S.forEach((x, i) => { if (x.f !== fi) o.push(i); else if (!put) { o.push(...famOrder(fi)); put = true; } }); return o; });

  function target(fo: number | null): Vis[] {
    if (fo === ALL) return S.map((_, i) => ({ w: LW[i], len: 0, lab: 0, wd: 6.5 }));
    const nL = fo == null ? 0 : S.reduce((a, x, i) => a + (x.f === fo ? LW[i] : 0), 0);
    const nO = S.filter((x) => x.t === 0 && x.f !== fo).length, A = fo == null ? 1 : (0.8 * nO) / (0.2 * nL);
    return S.map((x, i) => {
      const on = x.s.on, len = on ? x.score * K : 5;
      if (fo == null) return x.t === 0 ? { w: 1, len, lab: 1, wd: 6.5 } : { w: 0, len: 0, lab: 0, wd: 6.5 };
      if (x.f === fo) return { w: LW[i] * A, len: 0, lab: 0, wd: 6.5 };
      return x.t === 0 ? { w: 1, len: on ? x.score * K * 0.32 : 3, lab: 0, wd: 2.6 } : { w: 0, len: 0, lab: 0, wd: 2.6 };
    });
  }
  function layout(vis: Vis[], rot: number, fo: number | null) {
    const W = vis.reduce((a, v) => a + v.w, 0), u = 360 / W, L: { s: number; e: number; m: number }[] = [];
    let c = 0;
    (fo == null ? ORD0 : fo === ALL ? ORDA : ORD[fo]).forEach((i) => { const v = vis[i], s = -90 + rot + c * u, e = -90 + rot + (c + v.w) * u; c += v.w; L[i] = { s, e, m: (s + e) / 2 }; });
    return L;
  }
  function rotFor(vis: Vis[], fo: number) {
    const L = layout(vis, 0, fo), idx = all.filter((i) => S[i].f === fo);
    const mid = (Math.min(...idx.map((i) => L[i].s)) + Math.max(...idx.map((i) => L[i].e))) / 2;
    return (((-90 - mid) + 540) % 360) - 180;
  }

  /* Whole-sky star spots, worked out once: a loose scatter that starts close to
     the ring, then a few passes pushing apart any stars that crowd, so the sky
     fills its open space instead of piling up in clumps. A child always stays
     a little further out than its parent. */
  let skyP: { a: number; r: number }[] | null = null;
  /* A link leaves its parent heading outward and curls into the child, every
     one bending the same way round, so a family reads as a spiral arm. */
  const SWIRL = 9;
  const link = (qr: number, qa: number, cr: number, ca: number) => {
    const d = cr - qr;
    return [pt(qr, qa), pt(qr + d * 0.55, qa + SWIRL), pt(cr - d * 0.45, ca - SWIRL * 0.35), pt(cr, ca)];
  };
  function sky() {
    if (skyP) return skyP;
    const L = layout(target(ALL), 0, ALL), P: { a: number; r: number }[] = [];
    S.forEach((x, i) => {
      const sub = SUB[i], s0 = Math.min(...sub.map((j) => L[j].s)), s1 = Math.max(...sub.map((j) => L[j].e)), cw = s1 - s0, nm = x.s.name;
      P[i] = { a: (s0 + s1) / 2 + (hsh(nm, 1) - 0.5) * (x.t ? Math.min(cw * 1.4 + 6, 20) : Math.min(cw * 0.5, 8)), r: [92, 118, 150][x.t] + [22, 96, 120][x.t] * hsh(nm, 2) };
    });
    /* basics: neighbours alternate a little nearer and a little farther, so the first row isn't a line */
    fams.forEach((_, fi) => all.filter((i) => S[i].f === fi && S[i].t === 0).sort((u, v) => P[u].a - P[v].a).forEach((i, k) => { P[i].r = 93 + (k % 2) * 13 + 5 * hsh(S[i].s.name, 2); }));
    const MIN = 13, RMIN = R0 + 14, RMAX = 280;
    for (let it = 0; it < 40; it++) {
      const xy = P.map((q) => pt(q.r, q.a));
      const d = xy.map(() => [0, 0]);
      for (let i = 0; i < xy.length; i++) for (let j = i + 1; j < xy.length; j++) {
        const dx = xy[j][0] - xy[i][0], dy = xy[j][1] - xy[i][1], dd = Math.hypot(dx, dy) || 0.01;
        if (dd >= MIN) continue;
        /* basics hold their spot near the ring; the outer stars do the moving */
        const wi = S[i].t ? 1 : 0.15, wj = S[j].t ? 1 : 0.15, push = (MIN - dd) / dd / (wi + wj);
        d[i][0] -= dx * push * wi; d[i][1] -= dy * push * wi; d[j][0] += dx * push * wj; d[j][1] += dy * push * wj;
      }
      xy.forEach(([px, py], i) => {
        const nx = px + d[i][0] - C, ny = py + d[i][1] - C;
        P[i] = { a: (Math.atan2(ny, nx) * 180) / Math.PI, r: Math.max(RMIN, Math.min(RMAX, Math.hypot(nx, ny))) };
      });
      S.forEach((x, i) => { if (x.t) { const q = P[IDX[x.f + "|" + PAR[x.s.name]]]; if (q && P[i].r < q.r + 10) P[i].r = Math.min(RMAX, q.r + 10); } });
    }
    /* Untangle: where two links cross, swap the two stars if that lowers the
       total crossings (same tier only, and a child must stay outside its parent). */
    const par = S.map((x) => (x.t ? IDX[x.f + "|" + PAR[x.s.name]] : -1));
    const E = all.filter((i) => par[i] >= 0);
    const poly = (i: number) => {
      const q = P[par[i]], c = P[i], [A, B, C, D] = link(q.r, q.a, c.r, c.a), o: [number, number][] = [];
      for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; o.push([0, 1].map((z) => w[0] * A[z] + w[1] * B[z] + w[2] * C[z] + w[3] * D[z]) as [number, number]); }
      return o;
    };
    const segX = (a: number[], b: number[], c: number[], d: number[]) => {
      const o = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    const cross = (A: [number, number][], B: [number, number][]) => { for (let m = 0; m < 6; m++) for (let n = 0; n < 6; n++) if (segX(A[m], A[m + 1], B[n], B[n + 1])) return true; return false; };
    const count = () => {
      const pl = E.map(poly), bb = pl.map((q) => [Math.min(...q.map((z) => z[0])), Math.max(...q.map((z) => z[0])), Math.min(...q.map((z) => z[1])), Math.max(...q.map((z) => z[1]))]); let n = 0;
      for (let u = 0; u < E.length; u++) for (let v = u + 1; v < E.length; v++) {
        const a = E[u], b = E[v];
        if (par[a] === par[b] || par[a] === b || par[b] === a) continue;
        if (bb[u][0] > bb[v][1] || bb[v][0] > bb[u][1] || bb[u][2] > bb[v][3] || bb[v][2] > bb[u][3]) continue;
        if (cross(pl[u], pl[v])) n++;
      }
      return n;
    };
    const okR = (i: number) => (par[i] < 0 || P[i].r >= P[par[i]].r + 6) && S.every((_, k) => par[k] !== i || P[k].r >= P[i].r + 6);
    let best = count();
    for (let pass = 0; pass < 4 && best > 0; pass++) {
      let moved = false;
      for (let u = 0; u < E.length && best > 0; u++) for (let v = u + 1; v < E.length && best > 0; v++) {
        const a = E[u], b = E[v];
        if (S[a].t !== S[b].t) continue;
        const da = P[a], db = P[b];
        if (Math.hypot(...pt(da.r, da.a).map((z, k) => z - pt(db.r, db.a)[k])) > 130) continue;
        P[a] = db; P[b] = da;
        if (okR(a) && okR(b)) { const n = count(); if (n < best) { best = n; moved = true; continue; } }
        P[a] = da; P[b] = db;
      }
      if (!moved) break;
    }
    /* what swapping can't fix, a small sideways nudge often can */
    for (let pass = 0; pass < 3 && best > 0; pass++) for (const i of E) {
      if (best === 0) break;
      const old = P[i], [ox, oy] = pt(old.r, old.a);
      for (const da of [5, -5, 10, -10, 16, -16]) {
        const [nx, ny] = pt(old.r, old.a + da);
        if (Math.hypot(nx - ox, ny - oy) > 40 || all.some((k) => { if (k === i) return false; const [kx, ky] = pt(P[k].r, P[k].a); return Math.hypot(kx - nx, ky - ny) < 11; })) continue;
        P[i] = { a: old.a + da, r: old.r };
        const n = count();
        if (n < best) { best = n; break; }
        P[i] = old;
      }
    }
    /* keep each angle on the same turn as its slice, so the fly-out tween is short */
    S.forEach((_, i) => { const m = L[i].m; while (P[i].a - m > 180) P[i].a -= 360; while (P[i].a - m < -180) P[i].a += 360; });
    return (skyP = P);
  }
  /* the untangle is the one slow step: do it while idle so the tap is instant */
  if (!flash) setTimeout(sky, 900);

  /* --- post flash: per-instant overrides for the basic spokes --- */
  const fClamp = (v: number) => Math.max(0, Math.min(1, v));
  const fEase = (v: number) => 1 - Math.pow(1 - fClamp(v), 3);
  /* One bump's kick: 0 up to 1 (a quick out, at about a quarter of the bump) and back to 0, so it adds nothing once finished. */
  const fKick = (v: number) => (v <= 0 || v >= 1 ? 0 : Math.sin(Math.PI * Math.pow(v, 0.55)));
  const before = flash ? new Map(flash.before.wheel.map(([n, s]) => [n, s])) : null;
  const maxBefore = flash ? Math.max(0.01, ...flash.before.wheel.map(([, s]) => s)) : 1;
  const basicNames = S.filter((x) => x.t === 0).map((x) => x.s.name);
  const topOf = (sc: Map<string, number>) => basicNames.filter((n) => (sc.get(n) ?? 0) > 0).sort((a, b) => (sc.get(b) ?? 0) - (sc.get(a) ?? 0)).slice(0, 3);
  const topBefore = before ? topOf(before) : [], topAfter = topOf(scoreOf);
  let flashT = 0;
  function flashSpoke(name: string): SpokeOv | undefined {
    if (!flash || !before) return undefined;
    const t = flashT, s0 = before.get(name) ?? 0, s1 = scoreOf.get(name) ?? 0, a = spokeLength(s0, maxBefore), b = spokeLength(s1, maxS);
    const topNow = t >= FLASH.UND0 ? topAfter : topBefore, i = flash.names.indexOf(name);
    if (i < 0) {
      const k = fEase((t - FLASH.UND0) / (FLASH.UND1 - FLASH.UND0));
      const dim = fEase((t - FLASH.DIM0) / FLASH.DIMD) * (1 - k);
      return { len: a + (b - a) * k, lit: (t >= FLASH.UND0 ? s1 : s0) > 0, op: 1 - 0.72 * dim, top: topNow.includes(name), hot: false, tip: -1 };
    }
    /* The real change a -> b is applied a share per bump (it may be tiny, nil or negative); each bump also kicks the tip out by a fixed KICK_LEN and back. The last bump lands on b exactly. */
    const n = Math.max(1, Math.min(3, flash.bumps[name] ?? 1)), t0 = FLASH.GROW + i * FLASH.STAG;
    let prog = 0, kick = 0, lastQ = 0, done = true;
    for (let k = 0; k < n; k++) {
      const q = (t - (t0 + k * FLASH.BUMP_GAP)) / FLASH.BUMP_D;
      prog += fEase(q) / n;
      kick += KICK_LEN * fKick(q);
      if (q < 1) done = false;
      if (q > 0 && q < 1) lastQ = q;
    }
    /* The pulse belongs to the bump in flight, so each bump restarts it. */
    const tip = lastQ > 0 ? lastQ : -1;
    const q0 = (t - t0) / FLASH.BUMP_D, lit = s0 > 0 || q0 > 0.08;
    const len = done ? b : s0 <= 0 && q0 < 0.08 ? a : a + (b - a) * prog + kick;
    return { len: Math.max(3, len), lit, op: 1, top: topNow.includes(name) || q0 > 0, hot: q0 > 0.08, tip };
  }

  let focus: number | null = null, cur = target(null), rot = 0, anim = 0, dead = false;
  const el = (p: Element, t: string, a: Record<string, string | number>, txt?: string) => {
    const e = document.createElementNS(NS, t);
    for (const k in a) e.setAttribute(k, String(a[k]));
    if (txt != null) e.textContent = txt;
    p.appendChild(e);
    return e;
  };

  /* `fit`: at rest the box closes in on what is drawn, since the rays only
     reach as far as the scores do and the rest was blank card. It eases out to
     the full sky as a family opens, and stays there while one swaps for another. */
  const FULL = [-85, -85, 580, 580];
  let restBox: number[] | null = null, hold = false;
  function frame(ft: number) {
    if (!fit || flash) return;
    if (ft === 0 && !hold && !anim) {
      /* Only what can be seen: the tap areas are transparent and reach further. */
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      svg.querySelectorAll<SVGGraphicsElement>("path,circle,line,rect,text").forEach((n) => {
        const hidden = (a: string) => { const v = n.getAttribute(a); return v == null || v === "none" || v === "transparent"; };
        if (n.tagName !== "text" && hidden("fill") && hidden("stroke")) return;
        const b = n.getBBox(), m = n.getCTM(), v = svg.getCTM();
        if (!m || !v || !(b.width || b.height)) return;
        const to = v.inverse().multiply(m);
        for (const [px, py] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
          const q = new DOMPoint(px, py).matrixTransform(to);
          x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
        }
      });
      if (x1 > x0 && y1 > y0) restBox = [x0 - 8, y0 - 8, x1 - x0 + 16, y1 - y0 + 16];
    }
    const from = restBox ?? FULL, t = hold ? 1 : ft;
    svg.setAttribute("viewBox", from.map((v, i) => v + (FULL[i] - v) * t).join(" "));
  }

  function draw(vis: Vis[], rot: number, fo: number | null, ft: number, moving: boolean) {
    svg.replaceChildren();
    const L = layout(vis, rot, fo), staticCollapsed = !moving && ft === 0;
    const top = S.filter((x) => x.t === 0 && x.s.on).sort((a, b) => b.score - a.score).slice(0, 3);
    const hint = staticCollapsed && !flash && !store.get();
    fams.forEach((f, fi) => {
      let famA1: number | null = null, famA2 = 0;
      const idx = all.filter((i) => S[i].f === fi && (fo === fi || fo === ALL || S[i].t === 0) && vis[i].w > 1e-3);
      if (!idx.length) return;
      const s0 = Math.min(...idx.map((i) => L[i].s)), s1 = Math.max(...idx.map((i) => L[i].e)), span = s1 - s0;
      if (span < 0.6) return;
      const ins = Math.min(3, span * 0.2), a1 = s0 + ins, a2 = s1 - ins, nm = ((((a1 + a2) / 2) % 360) + 360) % 360, bot = nm > 0 && nm < 180;
      famA1 = a1; famA2 = a2;
      const arc = el(svg, "path", { d: arcD(R0, a1, a2), fill: "none", stroke: f.col, "stroke-width": 4, "stroke-linecap": "round" });
      if (hint) {
        const dl = `${0.5 + 0.14 * fi}s`;
        arc.setAttribute("class", "pmc-hintarc"); (arc as SVGElement).style.animationDelay = dl;
        el(svg, "path", { d: arcD(R0, a1, a2), fill: "none", stroke: "#fff", "stroke-width": 3, "stroke-linecap": "round", pathLength: 100, "stroke-dasharray": "16 300", "stroke-dashoffset": 16, opacity: 0.9, class: "pmc-sweep", style: `animation-delay:${dl}` });
      }
      const op = fo == null || fo === ALL ? 1 : fo === fi ? 1 - ft : Math.max(0, 1 - ft * 1.6);
      if (op > 0.02) {
        const rr = bot ? R0 + 18 : R0 + 9, need = f.word.length * 7.2;
        if ((rr * (a2 - a1) * Math.PI) / 180 > need) {
          const id = "pmc-p" + fi;
          el(svg, "path", { id, d: arcD(rr, a1, a2, bot), fill: "none" });
          const t = el(svg, "text", { "font-size": 12.5, "font-weight": 700, fill: f.col, "text-anchor": "middle", opacity: op });
          el(t, "textPath", { href: "#" + id, startOffset: "50%" }, f.word);
        }
      }
      if (famA1 != null && !moving && fo !== fi) {
        const hit = el(svg, "path", { d: arcD(R0 + 8, famA1, famA2), fill: "none", stroke: "transparent", "stroke-width": 30, style: "cursor:pointer", role: "button", "aria-label": `Open ${f.full}` });
        hit.addEventListener("click", () => { store.set(); go(fi); });
      }
    });
    const ff = fo == null ? null : fo === ALL ? { word: "All flavors", col: INK, tiers: [S.map((x) => x.s)] } : fams[fo];
    if (ff && ft > 0) {
      const stars = ff.tiers.flat(), got = stars.filter((s) => s.on).length, g = el(svg, "g", { opacity: ft });
      el(g, "text", { x: C, y: C - 10, "text-anchor": "middle", "font-size": fo === ALL ? 14 : 16, "font-weight": 800, fill: ff.col }, ff.word);
      el(g, "text", { x: C, y: C + 7, "text-anchor": "middle", "font-size": 12, "font-weight": 600, fill: GREY }, `${got} of ${stars.length} found`);
      el(g, "text", { x: C, y: C + 24, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: ORANGE }, "tap to fold");
      if (!moving) { const c = el(svg, "circle", { cx: C, cy: C, r: R0 - 12, fill: "transparent", style: "cursor:pointer", role: "button", "aria-label": "Fold back" }); c.addEventListener("click", () => go(null)); }
    }
    if (ft < 1 && !flash) {
      const g = el(svg, "g", { opacity: 1 - ft });
      const a = el(g, "g", { class: hint ? "pmc-ctrA" : "" });
      ["tap to see", "entire", "constellation"].forEach((s, i) => el(a, "text", { x: C, y: C + (i - 1) * 14 + 4, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: ORANGE }, s));
      if (hint) { const b = el(g, "g", { class: "pmc-ctrB" }); ["tap a", "family"].forEach((s, i) => el(b, "text", { x: C, y: C + (i - 0.5) * 15 + 4, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: ORANGE }, s)); }
    }
    if (fo == null && !moving) { const c = el(svg, "circle", { cx: C, cy: C, r: R0 - 12, fill: "transparent", style: "cursor:pointer", role: "button", "aria-label": "See entire constellation" }); c.addEventListener("click", () => { store.set(); go(ALL); }); }
    /* spokes: the basics, around the ring */
    const hitLines: Element[] = [];
    S.forEach((x, i) => {
      const v = vis[i];
      const ov = flashSpoke(x.s.name), len = ov ? ov.len : v.len;
      if (v.w < 1e-3 || x.t > 0 || len < 0.5) return;
      const d = L[i].m, lk = ov ? !ov.lit : !x.s.on, isTop = ov ? ov.top : fo == null && top.includes(x);
      const gp = ov ? el(svg, "g", { opacity: ov.op }) : svg;
      const [x1, y1] = pt(R0 + GAP, d), [x2, y2] = pt(R0 + GAP + len, d);
      el(gp, "line", { x1, y1, x2, y2, stroke: lk ? TAN2 : fams[x.f].col, "stroke-width": lk ? Math.min(5, v.wd) : isTop ? 8 : v.wd, "stroke-linecap": "round", opacity: lk ? 0.45 : 1 });
      /* The bar itself opens its family too: a wide invisible hit line from the
         ring out past the label, so a thumb on the spoke or its word works. */
      if (!moving && fo !== x.f) {
        const [hx1, hy1] = pt(R0 + 8, d), [hx2, hy2] = pt(R0 + GAP + len + (v.lab > 0.04 ? 9 + x.s.name.length * 6.5 : 6), d);
        const hit = el(svg, "line", { x1: hx1, y1: hy1, x2: hx2, y2: hy2, stroke: "transparent", "stroke-width": 16, "stroke-linecap": "round", style: "cursor:pointer", "aria-label": `Open ${fams[x.f].full}` });
        hit.addEventListener("click", () => { store.set(); go(x.f); });
        hitLines.push(hit);
      }
      if (v.lab < 0.04) return;
      const [lx, ly] = pt(R0 + GAP + len + 9, d), nd = ((d % 360) + 360) % 360, flip = nd > 90 && nd < 270;
      el(gp, "text", { x: lx, y: ly, dy: "0.35em", "text-anchor": flip ? "end" : "start", transform: `rotate(${flip ? d + 180 : d} ${lx} ${ly})`, opacity: v.lab,
        "font-size": lk ? 13 : ov?.hot ? 13 : isTop ? 14 : 11.5, "font-weight": lk ? 700 : ov?.hot || isTop ? 800 : 600, fill: lk ? LOCKC : INK }, lk ? "?" : (ov?.hot ? "+ " : "") + x.s.name);
      /* The tip pulse: a ring that opens out from the end of a growing spoke. Scaled, not resized. */
      if (ov && ov.hot && ov.tip >= 0) { const [tx, ty] = pt(R0 + GAP + len, d); el(gp, "circle", { cx: 0, cy: 0, r: 18, fill: "none", stroke: fams[x.f].col, "stroke-width": 3, opacity: 0.6 * (1 - ov.tip), transform: `translate(${tx} ${ty}) scale(${(5 + 13 * ov.tip) / 18})` }); }
    });
    hitLines.forEach((h) => svg.appendChild(h)); // above the labels, so taps on a word land
    /* open family: the constellation */
    const allMode = fo === ALL;
    if (fo != null && ft > 0) (allMode ? fams.map((_, k) => k) : [fo]).forEach((fo) => {
      const f = fams[fo], RO = [130, 190, 244], DR = [8, 6, 4.5], cw = (n: string, fs: number) => n.length * fs * 0.57;
      const P: Record<number, { a: number; r: number; g: number; s0: number; s1: number; lk: boolean }> = {};
      const famI = all.filter((i) => S[i].f === fo);
      const fs0 = Math.min(...famI.map((i) => L[i].s)), fs1 = Math.max(...famI.map((i) => L[i].e));
      const gT = (t: number) => (t === 0 ? clamp(ft * 1.8) : t === 1 ? clamp((ft - 0.25) / 0.5) : clamp((ft - 0.5) / 0.5));
      const gs = gT(1), whole = allMode;
      if (gs > 0.01) for (let k = 0; k < (allMode ? 14 : 46); k++) {
        const a = fs0 - 4 + (fs1 - fs0 + 8) * hsh(f.word, k * 3 + 1), r = R0 + 30 + 190 * Math.sqrt(hsh(f.word, k * 3 + 2)) * gs, [sx, sy] = pt(r, a);
        el(svg, "circle", { cx: sx, cy: sy, r: 0.8 + 1.4 * hsh(f.word, k * 3 + 3), fill: mix(f.col, 0.55), opacity: 0.35 * gs });
      }
      famI.forEach((i) => {
        const x = S[i], g = gT(x.t), sub = SUB[i], s0 = Math.min(...sub.map((j) => L[j].s)), s1 = Math.max(...sub.map((j) => L[j].e)), cwid = s1 - s0, nm = x.s.name;
        /* The whole sky scatters far more: deep radial bands that overlap, and
           children allowed to wander past their slice, so stars don't stack. */
        const a = allMode ? sky()[i].a : (s0 + s1) / 2 + (x.t ? (hsh(nm, 1) - 0.5) * Math.min(cwid * 0.5, 14) : 0);
        const rr = allMode ? sky()[i].r : RO[x.t] + (hsh(nm, 2) - 0.5) * 2 * [7, 15, 17][x.t];
        P[i] = { a, r: R0 + (rr - R0) * g, g, s0, s1, lk: !x.s.on };
      });
      famI.forEach((i) => {
        const x = S[i];
        if (x.t === 0) return;
        const c = P[i], q = P[IDX[fo + "|" + PAR[x.s.name]]];
        if (!q || c.g < 0.02) return;
        const [A, B, C, D] = link(q.r, q.a, c.r, c.a), d = `M${A[0]} ${A[1]}C${B[0]} ${B[1]} ${C[0]} ${C[1]} ${D[0]} ${D[1]}`, w = (c.lk ? 1.2 : x.t === 1 ? 2.4 : 1.8) * (allMode ? 0.8 : 1);
        /* found links glow, and once settled a spark runs out along them */
        if (!c.lk) el(svg, "path", { d, fill: "none", stroke: f.col, "stroke-width": w + 5, "stroke-linecap": "round", opacity: 0.11 * c.g });
        el(svg, "path", { d, fill: "none", stroke: c.lk ? TAN2 : mix(f.col, x.t === 1 ? 0.25 : 0.5), "stroke-width": w, "stroke-dasharray": c.lk ? "2 4" : "", "stroke-linecap": "round", opacity: c.g * (c.lk ? 0.7 : 1) });
        if (!c.lk && c.g >= 1) el(svg, "path", { d, class: "pmc-flow", pathLength: 100, fill: "none", stroke: CARD, "stroke-width": w * 0.7, "stroke-dasharray": "7 93", "stroke-linecap": "round", style: `animation-delay:${(-6 * hsh(x.s.name, 7) - (x.t === 2 ? 0.9 : 0)).toFixed(2)}s` });
      });
      famI.forEach((i) => {
        const x = S[i], c = P[i];
        if (c.g < 0.01) return;
        const lk = c.lk, dr = DR[x.t] * (allMode ? 0.62 : 1) * Math.min(1, c.g * 1.4), [cx, cy] = pt(c.r, c.a);
        /* found stars carry a halo that twinkles; a found rare is a four-point sparkle */
        if (!lk) el(svg, "circle", { cx, cy, r: dr + (allMode ? 2.5 : 4) * (x.t === 0 ? 1 : 0.8), fill: f.col, opacity: 0.16, class: c.g >= 1 ? "pmc-tw" : "", style: `transform-origin:${cx}px ${cy}px;animation-delay:${(-5 * hsh(x.s.name, 9)).toFixed(2)}s` });
        if (!lk && x.t === 2) { const k = dr * 2.1; el(svg, "path", { d: `M${cx} ${cy - k}Q${cx} ${cy} ${cx + k} ${cy}Q${cx} ${cy} ${cx} ${cy + k}Q${cx} ${cy} ${cx - k} ${cy}Q${cx} ${cy} ${cx} ${cy - k}Z`, fill: f.col }); }
        if (lk || x.t !== 2) el(svg, "circle", { cx, cy, r: dr, fill: lk ? CARD : x.t === 0 ? f.col : mix(f.col, 0.3), stroke: lk ? TAN2 : "none", "stroke-width": lk ? 1.4 : 0 });
        if (c.g < 0.7) return;
        const op = (c.g - 0.7) / 0.3, fs = x.t === 2 ? 11 : 11.5, nm = ((c.a % 360) + 360) % 360, bot = nm > 0 && nm < 180;
        const rl = c.r - DR[x.t] - 4 - fs * 0.55, half = Math.min(c.s1 - c.s0, 40) / 2, a1 = c.a - half, a2 = c.a + half;
        const room = (rl * (a2 - a1) * Math.PI) / 180 - 4 + (x.t ? 10 : 0), cut = (l: string) => l.slice(0, Math.max(1, Math.floor((room + 6) / (fs * 0.57)) - 1)) + "…";
        let txt = x.s.name, two: string[] | null = null;
        if (cw(txt, fs) > room && txt.includes(" ")) { const w = txt.split(" "), h = Math.ceil(w.length / 2); two = [w.slice(0, h).join(" "), w.slice(h).join(" ")]; }
        if (two) two = two.map((l) => (cw(l, fs) > room + 6 ? cut(l) : l));
        if (!two && cw(txt, fs) > room + 6) txt = cut(txt);
        if (whole && (two || txt.endsWith("…"))) return; // the whole sky only names stars that fit
        const at = { "font-size": fs, "font-weight": x.t === 0 ? 700 : x.t === 1 ? 600 : 500, "font-style": x.t === 2 && !lk ? "italic" : "normal", fill: lk ? LOCKC : x.t === 0 ? f.col : x.t === 1 ? INK : GREY, "text-anchor": "middle", dy: "0.35em", opacity: op * (lk ? 0.85 : 1) };
        const lines = two || [txt];
        lines.forEach((ln, q) => {
          const off = lines.length === 1 ? 0 : (q === 0) !== bot ? 0 : -fs * 1.1, id = `pmc-s${i}_${q}`;
          el(svg, "path", { id, d: arcD(rl + off, a1 - 25, a2 + 25, bot), fill: "none" });
          el(el(svg, "text", at), "textPath", { href: "#" + id, startOffset: "50%" }, ln);
        });
      });
    });
  }

  function info() {
    /* At rest the hint is one small centred line tucked under the wheel, with
       no rule and no strip of its own (Calvin, 2026-11-28). The ruled strip
       comes back with a family's numbers once one is open. */
    note.className = focus != null ? NOTE_OPEN : fit ? "" : NOTE_REST;
    if (focus == null) { note.innerHTML = fit ? "" : "Tap a family to see its stars"; return; }
    const f = focus === ALL ? { word: "all flavors", col: INK, tiers: [0, 1, 2].map((t) => S.filter((x) => x.t === t).map((x) => x.s)) } : fams[focus], stars = f.tiers.flat(), got = stars.filter((s) => s.on).length, pct = Math.round((got / stars.length) * 100);
    const nextReg = f.tiers[1].find((s) => !s.on && f.tiers[0].some((b) => b.on && b.name === PAR[s.name])) ?? f.tiers[1].find((s) => !s.on);
    const names = ["Basics", "Regional", "Rare"];
    note.innerHTML = `<div><b style="color:${INK}">${pct}%</b> of ${esc(f.word)} found</div>` +
      `<div style="height:4px;border-radius:9px;background:#efe6d4;margin:6px 0 4px"><i style="display:block;height:100%;border-radius:9px;width:${pct}%;background:${f.col}"></i></div>` +
      `<div style="font-size:12px;margin:-2px 0 6px">${f.tiers.map((l, ti) => `${names[ti]} ${l.filter((s) => s.on).length}/${l.length}`).join(" · ")}</div>` +
      (nextReg ? `Next to find: <b style="color:${INK}">${esc(nextReg.name)}</b>.` : "Every regional star found.");
  }

  const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  function tween(to: number | null, done?: () => void) {
    const from = cur, tgt = target(to), r0 = rot, r1 = to == null || to === ALL ? 0 : rotFor(tgt, to), fo = to == null ? focus : to;
    const t0 = focus == null ? 0 : 1, t1 = to == null ? 0 : 1, st = performance.now();
    const D = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 560;
    focus = to;
    const step = (now: number) => {
      if (dead) return;
      const p = Math.min(1, (now - st) / D), e = ease(p);
      cur = from.map((a, i) => ({ w: a.w + (tgt[i].w - a.w) * e, len: a.len + (tgt[i].len - a.len) * e, lab: a.lab + (tgt[i].lab - a.lab) * e, wd: a.wd + (tgt[i].wd - a.wd) * e }));
      rot = r0 + (r1 - r0) * e;
      if (p < 1) { draw(cur, rot, fo, t0 + (t1 - t0) * e, true); frame(t0 + (t1 - t0) * e); anim = requestAnimationFrame(step); }
      else { anim = 0; if (done) done(); else settle(); }
    };
    anim = requestAnimationFrame(step);
  }
  function settle() { draw(cur, rot, focus, focus == null ? 0 : 1, false); hold = false; frame(focus == null ? 0 : 1); info(); }
  function go(to: number | null) {
    if (anim) return;
    if (focus != null && to != null && to !== focus) { hold = true; tween(null, () => tween(to)); }
    else if (to !== focus) tween(to);
  }
  /* while something is open, a tap anywhere that isn't one of the wheel's own targets folds it */
  const away = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.("[data-keep-wheel]")) return; const h = (e.target as Element | null)?.closest?.("[aria-label]"); if (focus != null && !(h && h !== svg && (!h.isConnected || svg.contains(h)))) go(null); };
  if (flash) {
    /* The overlay owns the clock; the wheel draws the instant it is handed. Nothing here is tappable. */
    const paint = () => draw(cur, 0, null, 0, true);
    flash.drive.current = (t) => { flashT = t; paint(); };
    paint();
    return () => { dead = true; flash.drive.current = null; };
  }
  document.addEventListener("click", away);
  settle();
  return () => { dead = true; if (anim) cancelAnimationFrame(anim); document.removeEventListener("click", away); };
}

/* The line under the wheel, in its two states. `info()` swaps between them. */
const NOTE_REST = "-mt-3 text-center text-[12px] text-zinc-500";
const NOTE_OPEN = "min-h-11 border-t border-[#efe6d4] pt-2.5 text-[13px] text-[#665c4e]";

export function FlavorConstellation({
  data,
  flash,
  fit,
}: {
  data: FlavorWheel;
  flash?: FlavorFlashSpec;
  /** Trim the empty space around the wheel at rest, and the line under it (the
   *  wheel's own middle already says to tap). */
  fit?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!svgRef.current || !noteRef.current) return;
    return mount(svgRef.current, noteRef.current, data, flash, fit);
  }, [data, flash, fit]);
  return (
    <div>
      <style>{`
        .pmc-sweep{animation:pmc-sw 7s cubic-bezier(.45,0,.3,1) infinite both}@keyframes pmc-sw{0%{stroke-dashoffset:16}16%,100%{stroke-dashoffset:-100}}
        .pmc-hintarc{animation:pmc-th 7s ease-in-out infinite both}@keyframes pmc-th{0%,100%{stroke-width:4}6%{stroke-width:7.5}16%{stroke-width:4}}
        .pmc-ctrA{animation:pmc-ca 7s .5s infinite both}@keyframes pmc-ca{0%,3%{opacity:1}8%,42%{opacity:0}48%,100%{opacity:1}}
        .pmc-ctrB{animation:pmc-cb 7s .5s infinite both}@keyframes pmc-cb{0%,3%{opacity:0}8%,42%{opacity:1}48%,100%{opacity:0}}
        .pmc-flow{animation:pmc-fl 6s linear infinite both}@keyframes pmc-fl{0%{stroke-dashoffset:7;opacity:0}6%{opacity:.9}26%{opacity:.9}34%,100%{stroke-dashoffset:-100;opacity:0}}
        .pmc-tw{animation:pmc-tk 5s ease-in-out infinite both}@keyframes pmc-tk{0%,100%{opacity:.16;transform:scale(1)}50%{opacity:.34;transform:scale(1.35)}}
        @media (prefers-reduced-motion: reduce){.pmc-sweep,.pmc-hintarc,.pmc-ctrA,.pmc-ctrB,.pmc-tw{animation:none}.pmc-ctrB,.pmc-flow{opacity:0}.pmc-flow{animation:none}}
      `}</style>
      <svg ref={svgRef} viewBox="-85 -85 580 580" className="my-1 block h-auto w-full" style={{ touchAction: "manipulation", overflow: flash ? "visible" : undefined }} role="img" aria-label={`Flavor constellation: ${data.wheel.slice(0, 3).map(([n]) => n).join(", ")} lead`} />
      <div ref={noteRef} className={fit ? "" : NOTE_REST} aria-live="polite" />
    </div>
  );
}
