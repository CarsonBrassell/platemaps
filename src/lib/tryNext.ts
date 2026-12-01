import type { FlavorWheel } from "@/lib/flavorWheelSnapshots";

/**
 * Try next, the per-person half (2026-11-30).
 *
 * A line-for-line port of the "Try next" half of probe/for-me/profile-page/carson/compute.mjs, run
 * with the whole menu pool loaded and the defaults NOVEL .6, RARE 0, VEC 1, REP 3, HISTL 1, FMT 1,
 * KNOWNW .75, TOPC 3000, LR .04, top-300 rerank. No formula is changed here; if compute.mjs moves,
 * this moves with it (and `TRY_NEXT_VERSION` is bumped so the cached picks are recomputed).
 *
 * Pure: no I/O, no imports that run. The person-independent half lives in the `try_next_pool` table
 * (probe/for-me/try-next-auto/SPEC.md): each row already carries the dish's 41 scores, its z-scores,
 * its commonness cost (`novel` = 0.6 * log2(1 + commonness)), its flavor-neighbourhood score (`near`)
 * and the per-restaurant flags. This file adds the person: their wheel, their feedback, their
 * filters, the variety rerank and the citations.
 */

/** Bump when the formula (here or in the pool table) changes; it is part of the cache signature. */
export const TRY_NEXT_VERSION = "tn2";

export const AX = "spicy,sweet,sour,salty,bitter,smoky,rich,crispy,meat,redmeat,poultry,seafood,rawfish,offal,sweetheat,dessert,citrus,funky,allium,cheese,lowslow,braised,brothy,warmspice,herbs,carbs,drinks,brunch,creamy,charred,fresh,fried,buttery,nutty,pickled,premium,fruity,greens,noodles,bread,cured".split(",");
export const LABEL: Record<string, string> = { spicy: "Spicy", sweet: "Sweet", sour: "Sour", salty: "Salty", bitter: "Bitter", smoky: "Smoky", rich: "Rich", crispy: "Crispy", meat: "Meat", redmeat: "Red meat", poultry: "Poultry", seafood: "Seafood", rawfish: "Raw fish", offal: "Offal", sweetheat: "Sweet heat", dessert: "Dessert", citrus: "Citrus", funky: "Fermented", allium: "Garlic, onion", cheese: "Cheese", lowslow: "Low and slow", braised: "Braised", brothy: "Brothy", warmspice: "Warm spice", herbs: "Herbs", carbs: "Carbs", drinks: "Drinks", brunch: "Brunch", creamy: "Creamy", charred: "Charred", fresh: "Fresh, light", fried: "Fried", buttery: "Buttery", nutty: "Nutty", pickled: "Pickled, tangy", premium: "Premium", fruity: "Fruity", greens: "Greens", noodles: "Pasta, noodles", bread: "Bread, dough", cured: "Cured" };

const DI = AX.indexOf("drinks");
const MI = AX.indexOf("meat");
const DSI = AX.indexOf("dessert");
/** Salty was never scored in the whole-database run (constant fill), so with that pool it sits out. */
const SALT = AX.indexOf("salty");
const DK = new Set(["drinks", "sweet", "bitter", "citrus", "fruity"]);
const isDr = (s: number[]) => s[DI] >= 7;

/** The wheel's own corpus constants (mean/sd per axis, before and after clipping), from the 1,500-dish base sample. */
export type WheelConsts = { mu: number[]; sd: number[]; m1: number[]; s1: number[]; m2: number[]; v2: number[] };

/** One of the person's plates: its 41 scores, the rating as posted, and the crowd-adjusted rating when there is one. */
export type TryNextPlate = { restaurant: string; dish: string; rating: number | null; adj?: number | null; s: number[] };

/** Dishes the person said they liked / found okay / disliked / was shown, as "dish @ spot". */
export type TryNextFeedback = {
  liked?: string[];
  okay?: string[];
  disliked?: string[];
  seen?: string[];
  reasons?: Record<string, string[]>;
  niche?: boolean;
  avoid?: string[];
};

/** A row of try_next_pool, with z0..z40 gathered into `z`. */
export type PoolRow = {
  id: number;
  restaurant: string;
  rkey: string;
  dish: string;
  dkey: string;
  description: string;
  section?: string | null;
  s: number[];
  z: number[];
  novel: number;
  near: number;
  known: boolean;
  bigchain: boolean;
  meat: boolean;
  fmt: string;
};

export type TryNextInput = {
  plates: TryNextPlate[];
  /** Restaurants (already norm()-ed) the person has posted at but whose plate has no vector; they still count as "been". */
  beenKeys?: string[];
  feedback?: TryNextFeedback;
  wheel: WheelConsts;
  /** The top 3000 by raw fit, already past the SQL filters (the filters are applied again here, harmlessly). */
  candidates: PoolRow[];
  /** The pool rows named in the feedback (whether or not they are eligible). */
  feedbackRows?: PoolRow[];
  count?: number;
};

export const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const key = (dish: string, spot: string) => norm(dish) + "@" + norm(spot);
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

const LR = 0.04;
const NTOPC = 3000;
const VEC = 1, REP = 3, HISTL = 1, FMT = 1, KNOWNW = 0.75;

type WheelRow = TryNextPlate & { e: number };

/** The wheel: [label, score, how sure] per flavor (compute.mjs `res`, minus the World foods line, which never feeds the picks). */
export function wheelOf(plates: TryNextPlate[], wc: WheelConsts): { rows: WheelRow[]; res: [string, number, number][] } {
  const cv = (x: number, a: number) => (AX[a] === "drinks" ? x : 10 * Math.pow(Math.max(0, x) / 10, 1.3));
  const clip = (z: number) => Math.max(-2.5, Math.min(2.5, z)), c3 = (z: number) => Math.max(-3, Math.min(3, z));
  const z1 = (s: number[], a: number) => clip((cv(s[a], a) - wc.mu[a]) / wc.sd[a]);
  const z2 = (s: number[], a: number) => c3((z1(s, a) - wc.m1[a]) / wc.s1[a]);
  const ZF = (s: number[], a: number) => (isDr(s) && !DK.has(AX[a]) ? 0 : z2(s, a) - wc.m2[a]);
  const rows: WheelRow[] = plates.map((m) => {
    const R = m.adj !== undefined && m.adj !== null ? m.adj : m.rating;
    const w = R == null ? 0.8 : R >= 94 ? Math.min(1.5, 1.3 + ((R - 94) / 2) * 0.2) : R >= 80 ? 1 + ((R - 80) / 14) * 0.3 : R >= 70 ? 0.7 + ((R - 70) / 10) * 0.3 : R >= 60 ? 0.4 + ((R - 60) / 10) * 0.3 : Math.max(-1, -(60 - R) / 20);
    return { ...m, e: w * (m.dish.trim() ? 1 : 0.5) };
  });
  const sumAbs = rows.reduce((s, x) => s + Math.abs(x.e), 0), K = (5 * sumAbs) / rows.length, den = sumAbs + K;
  const res: [string, number, number][] = AX.filter((x) => x !== "salty").map((id) => {
    const k = AX.indexOf(id);
    const nu = rows.reduce((s, x) => s + x.e * ZF(x.s, k), 0) / den;
    const e2 = rows.filter((x) => DK.has(id) || !isDr(x.s)).reduce((s, x) => s + x.e * x.e, 0);
    return [LABEL[id], +nu.toFixed(2), +((nu * den) / Math.sqrt(e2 * wc.v2[k])).toFixed(2)];
  });
  return { rows, res };
}

type Prep = {
  rows: WheelRow[];
  res: [string, number, number][];
  prof: Record<number, number>;
  wantsDrinks: boolean;
  /** "yes": every pick must be built on meat; "no": none may be; "any". */
  meatMode: "yes" | "no" | "any";
  avoidAx: number[];
  needMeat: boolean;
  avoidWords: string[];
  gone: Set<string>;
  been: Set<string>;
  byKey: Map<string, PoolRow>;
  fb: TryNextFeedback;
};

/**
 * Everything about the person that the pool query and the ranking need: their wheel, the flavor
 * weights (`prof`), the meat gate, the turn-offs, the dishes already answered. `lookup` is every
 * pool row that feedback may name.
 */
export function prepTryNext(
  input: Pick<TryNextInput, "plates" | "beenKeys" | "feedback" | "wheel">,
  lookup: PoolRow[],
): Prep {
  const FB = input.feedback ?? {};
  const { rows, res } = wheelOf(input.plates, input.wheel);
  const W: Record<number, number> = {};
  for (const [label, sc, t] of res) { const k = AX.findIndex((x) => LABEL[x] === label); if (k >= 0 && sc > 0 && t >= 1) W[k] = sc; }
  const been = new Set(rows.map((r) => norm(r.restaurant)));
  for (const b of input.beenKeys ?? []) been.add(b);
  const wantsDrinks = W[DI] != null;
  const prof: Record<number, number> = {};
  for (const [label, sc, t] of res) { const k = AX.findIndex((x) => LABEL[x] === label); if (k >= 0) prof[k] = Math.abs(t) >= 1 ? sc : sc * 0.3; }
  const byKey = new Map<string, PoolRow>();
  for (const c of [...lookup].sort((a, b) => a.id - b.id)) byKey.set(c.dkey + "@" + c.rkey, c);
  const gone = new Set<string>();
  const lists: [string[] | undefined, number][] = [[FB.liked, 1], [FB.okay, 0.5], [FB.disliked, -1], [FB.seen, 0]];
  for (const [list, sign] of lists) for (const e of list || []) {
    const [dish, spot] = e.split(" @ "), k = key(dish, spot || ""); gone.add(k);
    const c = byKey.get(k); if (!c) continue;
    if (sign) c.z.forEach((z, a) => { prof[a] = (prof[a] ?? 0) + sign * LR * z; });
  }
  const mains = rows.filter((r) => !isDr(r.s) && !(r.s[DSI] >= 5));
  const fbMeat = (FB.disliked || []).map((e) => byKey.get(key(e.split(" @ ")[0], e.split(" @ ")[1] ?? ""))).filter((x): x is PoolRow => !!x);
  const meatYes = mains.filter((r) => r.s[MI] >= 5).length + fbMeat.filter((c) => !c.meat).length;
  const meatShare = meatYes / Math.max(1, mains.length + fbMeat.length);
  const meatMode = meatShare >= 0.8 ? "yes" : meatShare <= 0.2 ? "no" : "any";
  const why = Object.values(FB.reasons || {}).flat();
  const avoidAx = [...new Set(why.map((r) => AX.indexOf(r)).filter((a) => a >= 0))];
  const needMeat = why.includes("meatless");
  const avoidWords = [...new Set(why.filter((r) => AX.indexOf(r) < 0 && !["meatless", "generic"].includes(r)).map((r) => r.toLowerCase()))];
  return { rows, res, prof, wantsDrinks, meatMode, avoidAx, needMeat, avoidWords, gone, been, byKey, fb: FB };
}

type Cand = { d: PoolRow; z: number[]; hits: number[]; raw: number; fit: number; rare?: number; u?: number[]; sim?: number };

const unit = (v: number[]) => { const n = Math.sqrt(v.reduce((t, x) => t + x * x, 0)) || 1; return v.map((x) => x / n); };
const dot = (a: number[], b: number[]) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d; };

/** The ranked Try next cards, `FlavorWheel["next"]`. Empty when nothing qualifies. */
export function rankTryNext(input: TryNextInput): FlavorWheel["next"] {
  const lookup = [...(input.feedbackRows ?? []), ...input.candidates];
  const P = prepTryNext(input, lookup);
  const { prof, fb: FB } = P;
  const wc = input.wheel; void wc;

  // ranked0: the person-dependent filters (the person-independent ones are the pool table's `eligible`).
  const niche = !!FB.niche, avoidR = (FB.avoid || []).map(norm);
  const turnOff = (s: number[]) => P.avoidAx.some((a) => s[a] >= 6) || (P.needMeat && !(s[MI] >= 5));
  const meatGate = (s: number[]) => P.meatMode === "yes" ? s[MI] >= 5 : P.meatMode === "no" ? !(s[MI] >= 5) : true;
  const profKeys = Object.keys(prof).map(Number);
  const sorted = [...input.candidates].sort((a, b) => a.id - b.id);
  const ranked0: Cand[] = sorted
    .filter((d) => !P.gone.has(d.dkey + "@" + d.rkey) && !(niche && d.bigchain) && !avoidR.some((a) => d.rkey.includes(a)) && meatGate(d.s) && !turnOff(d.s) && !P.been.has(d.rkey) && (P.wantsDrinks || d.z[DI] < 1))
    .map((d) => {
      const z = d.z;
      const hits = profKeys.filter((k) => k !== SALT && prof[k] > 0 && d.s[k] >= 5).sort((a, b) => prof[b] * z[b] - prof[a] * z[a]);
      const raw = profKeys.reduce((t, k) => t + prof[k] * z[k], 0);
      return { d, z, hits, raw, fit: raw };
    })
    .sort((a, b) => b.raw - a.raw);

  // Commonness: `novel` is NOVEL * log2(1 + commonness), worked out offline for the whole pool.
  const headC = ranked0.splice(0, NTOPC);
  for (const c of headC) c.fit = c.raw - c.d.novel;
  headC.sort((a, b) => b.fit - a.fit);
  ranked0.unshift(...headC);

  // Format preference, learned from feedback.
  const fmtW = new Map<string, number[]>();
  for (const [list, w] of [[FB.liked, 1], [FB.okay, 0.5], [FB.disliked, -1]] as [string[] | undefined, number][]) for (const e of list || []) {
    const [dish, spot] = e.split(" @ "), x = P.byKey.get(key(dish, spot || "")); if (!x) continue;
    (fmtW.get(x.fmt) || fmtW.set(x.fmt, []).get(x.fmt)!).push(w);
  }
  const allW = [...fmtW.values()].flat(), meanW = allW.reduce((t, x) => t + x, 0) / Math.max(1, allW.length);
  const fmtTrust = (n: number) => Math.max(0, Math.min(1, (n - 1) / 9));
  const fmtPref = (d: PoolRow) => { const v = fmtW.get(d.fmt); return v && v.length >= 2 ? fmtTrust(v.length) * (v.reduce((t, x) => t + x, 0) / v.length - meanW) : 0; };

  const rerank = (list: Cand[]) => {
    const top = list.slice(0, 300);
    if (!top.length) return list;
    for (const r of top) { r.rare = -r.d.near; }
    const m = (a: number[]) => a.reduce((t, x) => t + x, 0) / a.length, sd = (a: number[]) => { const mm = m(a); return Math.sqrt(m(a.map((x) => (x - mm) ** 2))) || 1; };
    const fm = sd(top.map((r) => r.fit)), rv = top.map((r) => r.rare as number), rm = m(rv), rs = sd(rv);
    for (const r of top) r.fit += VEC * fm * ((r.rare as number) - rm) / rs;
    for (const r of top) r.fit += FMT * fm * fmtPref(r.d);
    for (const r of top) if (r.d.known) r.fit -= KNOWNW * fm;
    for (const r of top) if (P.avoidWords.some((w) => new RegExp("(^|[^a-z])" + w + "([^a-z]|$)", "i").test(r.d.dish + " " + (r.d.description || "")))) r.fit -= fm;
    /* Variety: every dish already shown and every pick placed above pulls down dishes with a similar makeup. */
    const shownU = ([[FB.liked, HISTL], [FB.okay, 1], [FB.disliked, 1], [FB.seen, 1]] as [string[] | undefined, number][])
      .flatMap(([l, w]) => (l || []).map((e) => { const [dish, spot] = e.split(" @ "); return P.byKey.get(key(dish, spot || "")); }).filter((x): x is PoolRow => !!x).map((x) => [unit(x.z), w] as [number[], number]));
    for (const r of top) { r.u = unit(r.z); r.sim = Math.max(0, ...shownU.map(([v, w]) => w * dot(r.u as number[], v))); }
    const out: Cand[] = [], pool = top.slice();
    while (pool.length) {
      let bi = 0, bv = -Infinity;
      pool.forEach((r, i) => { const v = r.fit - REP * fm * Math.max(0, r.sim as number); if (v > bv) { bv = v; bi = i; } });
      const [p] = pool.splice(bi, 1); out.push(p);
      for (const r of pool) r.sim = Math.max(r.sim as number, dot(r.u as number[], p.u as number[]));
    }
    return out.concat(list.slice(300));
  };
  const ranked = rerank(ranked0);

  const N = input.count ?? 12;
  const picks: Cand[] = [], spots = new Set<string>();
  for (const c of ranked) {
    if (picks.length === N) break;
    if (spots.has(c.d.rkey) || picks.some((p) => p.d.dkey === c.d.dkey)) continue;
    spots.add(c.d.rkey); picks.push(c);
  }

  const plateName = (r: { dish: string; restaurant: string }) => (/forgot|^number \d|^#?\d+$/i.test(r.dish.trim()) || !r.dish.trim() ? r.restaurant : r.dish.trim());
  const lab = (k: number) => LABEL[AX[k]], low = (k: number) => lab(k).toLowerCase();
  const good = P.rows.filter((r) => r.rating == null || r.rating >= 70);
  const cite = (c: Cand): [string, string][] => {
    const used = new Set<WheelRow>(), from: [string, string][] = [];
    for (const k of c.hits) {
      if (from.length === 3) break;
      const own = good.filter((r) => r.s[k] >= 5 && isDr(r.s) === isDr(c.d.s)).sort((a, b) => (Number(used.has(a)) - Number(used.has(b))) || b.s[k] - a.s[k] || (b.rating ?? 0) - (a.rating ?? 0))[0];
      if (!own) continue;
      used.add(own);
      from.push([from.length ? low(k) : lab(k), plateName(own)]);
    }
    return from;
  };
  const card = (p: Cand) => ({
    dish: p.d.dish,
    spot: p.d.restaurant,
    ing: p.d.description.trim(),
    fl: AX.map((x, a) => [LABEL[x], p.d.s[a]] as [string, number]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6),
    from: cite(p),
  });
  return picks.map(card).filter((n) => n.from.length);
}

/** Cache signature helper: the parts of a person's plates that decide the picks. */
