/**
 * Bottom-nav "Morph": when the active tab changes, the orange icon is flown to
 * the new one as 110 dots sampled along the icons' strokes. Approved by the
 * owner from probe/nav-motion-demo.html (the "Morph" option) — this is that
 * script, ported, not a redesign.
 *
 * Travel and shape are separate: the centre glides the whole way while the
 * shape holds together (pulled in by up to 18% mid-flight) and only re-forms
 * into the new icon over the last stretch (FORM). Going to or from the Post
 * button the dots flow over its orange disc and render cream there.
 *
 * DOM-only and framework-free so the React side (NavMorph.tsx) stays small.
 * Nothing here reads layout inside the frame loop: icons are sampled once per
 * flight (cached per tab), the loop only writes cx/cy.
 */

export const MORPH_N = 110;
export const MORPH_INK = "#A8481A"; /* --pm-orange-text */
const CREAM = "#F7F4EC";
const STAG = 40;
const DUR = 400;
const FORM = 0.2;
const SCATTER = 6;
/** Scatter peaks around halfway and is gone by here, so the dots are already
    gathering as the new shape forms on arrival. */
const SC_PEAK = 0.4;
const SC_END = 0.75;
const N = MORPH_N;

/* Which tab was lit last, and when. Lets a remounted nav (a different layout
   subtree, a variant switch) carry the flight across the remount. Module-level
   so it survives the component; a full page load resets it, which is the
   "first load: no animation" rule. */
let lastActive: string | null | undefined;
let lastAt = 0;
export function setLastActive(key: string | null) {
  lastActive = key;
  lastAt = typeof performance !== "undefined" ? performance.now() : 0;
}
/** The previous tab, only if it was seen a moment ago (a stale value means the
    nav was simply absent for a while, which should not fly anything). */
export function recentLastActive(): string | null | undefined {
  if (typeof performance === "undefined") return undefined;
  return performance.now() - lastAt < 1500 ? lastActive : undefined;
}

type Pts = {
  x: Float32Array;
  y: Float32Array;
  r: number;
  /* host centre + half-size, in row px — used for the Post disc */
  cx: number;
  cy: number;
  hr: number;
};

function bez(x1: number, y1: number, x2: number, y2: number) {
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const cx = 3 * x1 * t * (1 - t) * (1 - t) + 3 * x2 * t * t * (1 - t) + t * t * t - x;
      const d = 3 * x1 * (1 - t) * (1 - t) + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
      if (Math.abs(d) < 1e-6) break;
      t -= cx / d;
      t = Math.min(1, Math.max(0, t));
    }
    return 3 * y1 * t * (1 - t) * (1 - t) + 3 * y2 * t * t * (1 - t) + t * t * t;
  };
}
const ease = bez(0.2, 0.8, 0.3, 1);

function sstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
const hex = (c: string, i: number) => parseInt(c.substr(1 + i * 2, 2), 16);
/* w=0 cream, w=1 ink */
function mix(w: number) {
  const c = (i: number) => Math.round(hex(CREAM, i) + (hex(MORPH_INK, i) - hex(CREAM, i)) * w);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}

/* pair source i with target map[i]: best rotation / reversal after aligning centres */
function pairUp(sx: Float32Array, sy: Float32Array, tx: Float32Array, ty: Float32Array) {
  let mx = 0, my = 0, nx = 0, ny = 0;
  for (let i = 0; i < N; i++) {
    mx += sx[i]; my += sy[i]; nx += tx[i]; ny += ty[i];
  }
  mx /= N; my /= N; nx /= N; ny /= N;
  let best = 1e18, bk = 0, br = false;
  for (let rv = 0; rv < 2; rv++) {
    for (let k = 0; k < N; k++) {
      let cost = 0;
      for (let i = 0; i < N; i++) {
        let j = (i + k) % N;
        if (rv) j = N - 1 - j;
        const ax = sx[i] - mx - (tx[j] - nx), ay = sy[i] - my - (ty[j] - ny);
        cost += ax * ax + ay * ay;
      }
      if (cost < best) { best = cost; bk = k; br = !!rv; }
    }
  }
  const map = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    const q = (i + bk) % N;
    map[i] = br ? N - 1 - q : q;
  }
  return map;
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export class NavMorphEngine {
  private cache = new Map<string, Pts>();
  private dots: SVGCircleElement[];
  private raf = 0;
  private tok: { t0: number } | null = null;
  private px = new Float32Array(N);
  private py = new Float32Array(N);
  private pr = 1;
  private pfill = false;

  constructor(private row: HTMLElement, private svg: SVGSVGElement) {
    this.dots = Array.from(svg.querySelectorAll("circle"));
  }

  get flying() {
    return this.tok !== null;
  }
  /** True while the current flight touches the Post disc (its plus is hidden). */
  get postActive() {
    return this.pfill;
  }

  invalidate() {
    this.cache.clear();
  }

  /** Sample every icon now, while nothing is pressed or kicking. */
  warm() {
    this.row.querySelectorAll<HTMLElement>("[data-nav-icon]").forEach((el) => {
      const key = el.dataset.navIcon;
      if (key) this.sample(key);
    });
  }

  /* The icon's stroke as N points in row pixels; cached per tab. The cache is
     checked against the icon's current centre so a layout change that RO did
     not see (the Post button appearing) still resamples. */
  private sample(key: string): Pts | null {
    const host = this.row.querySelector<HTMLElement>(`[data-nav-icon="${key}"]`);
    const svg = host?.querySelector("svg");
    if (!host || !svg) return null;
    const rr = this.row.getBoundingClientRect();
    const sr = svg.getBoundingClientRect();
    if (!sr.width) return null;
    const ccx = sr.left - rr.left + sr.width / 2;
    const ccy = sr.top - rr.top + sr.height / 2;
    const hit = this.cache.get(key);
    if (hit && Math.abs(hit.cx - (key === "post" ? this.hostCentre(host, rr).x : ccx)) < 0.75 &&
        Math.abs(hit.cy - (key === "post" ? this.hostCentre(host, rr).y : ccy)) < 0.75) {
      return hit;
    }
    const cs = getComputedStyle(svg);
    const sw = parseFloat(cs.strokeWidth) || 1.8;
    const sc = sr.width / 24;
    const ox = sr.left - rr.left, oy = sr.top - rr.top;
    const els = Array.from(svg.querySelectorAll<SVGGeometryElement>("path,circle,line,rect,polyline"));
    const lens = els.map((e) => e.getTotalLength());
    const tot = lens.reduce((a, b) => a + b, 0) || 1;
    const cnt = lens.map((l) => Math.max(1, Math.floor((N * l) / tot)));
    let sum = cnt.reduce((a, b) => a + b, 0);
    const rem = lens
      .map((l, i) => ({ i, f: (N * l) / tot - Math.floor((N * l) / tot) }))
      .sort((a, b) => b.f - a.f);
    let k = 0;
    while (sum < N) { cnt[rem[k % rem.length].i]++; sum++; k++; }
    while (sum > N) { cnt[cnt.indexOf(Math.max(...cnt))]--; sum--; }
    const xs = new Float32Array(N), ys = new Float32Array(N);
    let n = 0;
    els.forEach((e, j) => {
      const closed = e.tagName === "circle" || e.tagName === "rect";
      const m = cnt[j];
      for (let i = 0; i < m; i++) {
        const f = closed ? i / m : m > 1 ? i / (m - 1) : 0.5;
        const p = e.getPointAtLength(f * lens[j]);
        xs[n] = ox + p.x * sc;
        ys[n] = oy + p.y * sc;
        n++;
      }
    });
    const c = key === "post" ? this.hostCentre(host, rr) : { x: ccx, y: ccy };
    const pts: Pts = { x: xs, y: ys, r: (sw * sc) / 2 + 0.1, cx: c.x, cy: c.y, hr: host.clientWidth / 2 };
    this.cache.set(key, pts);
    return pts;
  }

  private hostCentre(host: HTMLElement, rr: DOMRect) {
    const hr = host.getBoundingClientRect();
    return { x: hr.left - rr.left + hr.width / 2, y: hr.top - rr.top + hr.height / 2 };
  }

  cancel() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.tok = null;
    this.pfill = false;
    this.svg.style.visibility = "hidden";
  }

  /**
   * Fly the orange matter to `toKey`. From `fromKey`'s icon, or — if a flight
   * is already running — from the dots' live positions (rapid taps never jump).
   * `onLand` runs in the frame the overlay hides. Returns false (touching
   * nothing) when an icon cannot be sampled; the caller falls back to an
   * instant change.
   */
  fly(fromKey: string | null, toKey: string, onLand: () => void): boolean {
    const T = this.sample(toKey);
    if (!T) return false;
    let sx: Float32Array, sy: Float32Array, sr: number;
    if (this.tok) {
      sx = new Float32Array(this.px);
      sy = new Float32Array(this.py);
      sr = this.pr;
    } else {
      const S = fromKey ? this.sample(fromKey) : null;
      if (!S) return false;
      sx = S.x; sy = S.y; sr = S.r;
    }
    const wasFill = this.pfill;
    const involvesPost = toKey === "post" || fromKey === "post" || wasFill;
    const disc = involvesPost ? this.sample("post") : null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.tok = null;

    const tx = T.x, ty = T.y, tr = T.r;
    const map = pairUp(sx, sy, tx, ty);
    let mxs = 0, mys = 0, mxt = 0, myt = 0;
    for (let i = 0; i < N; i++) { mxs += sx[i]; mys += sy[i]; mxt += tx[i]; myt += ty[i]; }
    const dir = mxt - mxs < 0 ? -1 : 1;
    let lo = 1e9, hi = -1e9;
    const pj = new Float32Array(N), del = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pj[i] = dir * sx[i];
      if (pj[i] < lo) lo = pj[i];
      if (pj[i] > hi) hi = pj[i];
    }
    for (let i = 0; i < N; i++) del[i] = (1 - (pj[i] - lo) / (hi - lo || 1)) * STAG;
    const pfill = !!disc;
    this.pfill = pfill;
    const ox = new Float32Array(sx), oy = new Float32Array(sy); /* sx may alias live arrays */
    const csx = mxs / N, csy = mys / N, ctx = mxt / N, cty = myt / N;
    const { dots, px, py } = this;
    const dr = disc ? disc.hr : 24;

    this.svg.setAttribute("width", String(this.row.offsetWidth));
    this.svg.setAttribute("height", String(this.row.offsetHeight));
    const tok = { t0: 0 };
    this.tok = tok;

    /* Mid-flight scatter (Calvin, 2026-12-07: "they still hold their form too
       much"): each dot drifts off on its own random heading, peaking halfway,
       stretched a little along the travel axis, then gathers back as the new
       shape forms. Zero at both ends, so rest and landing frames stay exact. */
    const rx = new Float32Array(N), ry = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, s = SCATTER * (0.45 + Math.random() * 0.55);
      rx[i] = Math.cos(a) * s * 1.2;
      ry[i] = Math.sin(a) * s;
    }

    const draw = (tt: number) => {
      const done = tt >= DUR;
      for (let i = 0; i < N; i++) {
        const u = done ? 1 : Math.min(1, Math.max(0, (tt - del[i] * 0.4) / (DUR - STAG * 0.4)));
        const e = ease(u), j = map[i];
        const f = u <= FORM ? 0 : (u - FORM) / (1 - FORM), m = f * f * (3 - 2 * f); /* smoothstep: forms gradually on approach, glides into place */
        const sc = done || u >= SC_END ? 0 : u < SC_PEAK ? Math.sin((Math.PI / 2) * (u / SC_PEAK)) : 0.5 * (1 + Math.cos((Math.PI * (u - SC_PEAK)) / (SC_END - SC_PEAK)));
        const g = u * u * (3 - 2 * u); /* travel eases in and out, so the shape is mostly formed before it reaches the icon */
        const cx0 = csx + (ctx - csx) * g, cy0 = csy + (cty - csy) * g;
        const lx = ox[i] - csx + (tx[j] - ctx - (ox[i] - csx)) * m;
        const ly = oy[i] - csy + (ty[j] - cty - (oy[i] - csy)) * m;
        const x = cx0 + lx + rx[i] * sc, y = cy0 + ly + ry[i] * sc, c = dots[i];
        px[i] = x; py[i] = y;
        c.setAttribute("cx", x.toFixed(2));
        c.setAttribute("cy", y.toFixed(2));
        if (sr !== tr) c.setAttribute("r", (sr + (tr - sr) * e).toFixed(3));
        if (disc) {
          /* cream over the disc, ink off it (demo: 14..25px on a 24px radius) */
          const dd = Math.hypot(x - disc.cx, y - disc.cy);
          c.setAttribute("fill", mix(sstep(dr * 0.58, dr * 1.04, dd)));
        }
      }
      this.pr = sr + (tr - sr) * ease(Math.min(1, tt / DUR));
    };

    for (let i = 0; i < N; i++) {
      dots[i].setAttribute("r", sr.toFixed(3));
      if (!pfill) dots[i].setAttribute("fill", MORPH_INK);
    }
    draw(0);
    this.svg.style.visibility = "visible";
    const step = (now: number) => {
      if (this.tok !== tok) return;
      if (!tok.t0) tok.t0 = now;
      const tt = now - tok.t0;
      draw(tt);
      if (tt >= DUR) {
        /* land: hide the overlay and light the real icon in the same frame */
        this.raf = 0;
        this.svg.style.visibility = "hidden";
        this.tok = null;
        this.pfill = false;
        onLand();
        return;
      }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
    return true;
  }
}
