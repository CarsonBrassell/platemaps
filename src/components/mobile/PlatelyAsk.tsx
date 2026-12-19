"use client";

/**
 * "Ask Plately" SAMPLE: the popup that opens from a circle on Discover. The map above is the app's own
 * RestaurantMap (same night style, same embers); everything here only ADDS animation to it through the same
 * `searchField` slot the quiz's green dot uses: bursts where places drop out, a range ring, a scan line, the
 * final numbered pins. The places are invented (lib/platelySample.ts); the rules are the ones the real one keeps.
 */
import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { MapRestaurant } from "@/components/RestaurantMap";
import { CENTER, MAX_QUESTIONS, TARGET, dishCentral, parseCraving, pickQuestion, rankPlaces, samplePlaces, type Parsed, type Question, type SamplePlace } from "@/lib/platelySample";

const RestaurantMap = dynamic(() => import("@/components/RestaurantMap").then((m) => m.RestaurantMap), {
  ssr: false,
  loading: () => <div className="skeleton-dark h-full w-full" />,
});

const nowMs = () => performance.now();
/* ---- The animation layer riding on the real map ---- */
type Ctl = { map: () => MapLibreMap | null };
const CtlCtx = createContext<{ set: (c: Ctl) => void }>({ set: () => {} });

type Fx = {
  bursts: { lng: number; lat: number; t0: number }[];
  rangeMi: number | null; rangeFrom: number; rangeTo: number; rangeT0: number; rangeMs: number;
  scanLat: number | null;
  pins: { lng: number; lat: number; n: number }[]; pinsT0: number;
};
const newFx = (): Fx => ({ bursts: [], rangeMi: null, rangeFrom: 0, rangeTo: 0, rangeT0: 0, rangeMs: 1, scanLat: null, pins: [], pinsT0: 0 });

/** Only hands the live map to the parent. Nothing is added to the map's style on purpose: the map re-feeds its
    own pin source only while its style reports "loaded", and a layer of ours being re-fed every frame would keep
    it reporting "loading" and silently drop the map's own updates. The animation is a canvas above it instead. */
function Grab({ mapRef }: { mapRef: RefObject<MapLibreMap | null> }) {
  const { set } = useContext(CtlCtx);
  useEffect(() => { set({ map: () => mapRef.current }); }, [mapRef, set]);
  return null;
}

const ease = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
function FxCanvas({ fx, getMap }: { fx: RefObject<Fx>; getMap: () => MapLibreMap | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const g = cv.getContext("2d")!;
    let raf = 0, alive = true;
    const fit = () => { const d = Math.min(2, window.devicePixelRatio || 1); const r = cv.getBoundingClientRect(); cv.width = r.width * d; cv.height = r.height * d; g.setTransform(d, 0, 0, d, 0, 0); };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(cv);
    const frame = () => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const map = getMap(); const f = fx.current;
      const W = cv.clientWidth, H = cv.clientHeight;
      g.clearRect(0, 0, W, H);
      if (!map || !f) return;
      const now = nowMs();
      const pt = (lng: number, lat: number) => map.project([lng, lat]);
      // Range ring: a real circle on the ground, so it follows the camera and shrinks with the zoom.
      if (f.rangeMi != null) {
        const mi = f.rangeFrom + (f.rangeTo - f.rangeFrom) * ease((now - f.rangeT0) / f.rangeMs);
        const c = pt(CENTER.lng, CENTER.lat), e = pt(CENTER.lng + mi / (69 * Math.cos((CENTER.lat * Math.PI) / 180)), CENTER.lat);
        const r = Math.abs(e.x - c.x);
        g.save(); g.strokeStyle = "rgba(232,135,90,.9)"; g.lineWidth = 1.6; g.setLineDash([6, 6]); g.shadowColor = "#e8875a"; g.shadowBlur = 10;
        g.beginPath(); g.arc(c.x, c.y, r, 0, 6.2832); g.stroke(); g.restore();
      }
      if (f.scanLat != null) {
        const y = pt(CENTER.lng, f.scanLat).y;
        const gr = g.createLinearGradient(0, y - 70, 0, y); gr.addColorStop(0, "rgba(255,176,122,0)"); gr.addColorStop(1, "rgba(255,176,122,.28)");
        g.fillStyle = gr; g.fillRect(0, y - 70, W, 70);
        g.fillStyle = "rgba(255,210,176,.95)"; g.shadowColor = "#ffb07a"; g.shadowBlur = 12; g.fillRect(0, y - 1, W, 2); g.shadowBlur = 0;
      }
      for (let i = f.bursts.length - 1; i >= 0; i--) {
        const b = f.bursts[i]; const u = (now - b.t0) / 700;
        if (u >= 1) { f.bursts.splice(i, 1); continue; }
        const p = pt(b.lng, b.lat);
        g.save(); g.globalAlpha = 1 - u; g.strokeStyle = "#ffb07a"; g.lineWidth = 2.4 * (1 - u) + 0.4;
        g.beginPath(); g.arc(p.x, p.y, 3 + ease(u) * 24, 0, 6.2832); g.stroke();
        g.globalAlpha = (1 - u * u); const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 12);
        gr.addColorStop(0, "rgba(255,241,230,.95)"); gr.addColorStop(1, "rgba(255,150,80,0)"); g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, 4 + Math.sin(u * 3.14) * 9, 0, 6.2832); g.fill();
        g.restore();
      }
      f.pins.forEach((pin, i) => {
        const u = ease((now - f.pinsT0 - i * 130) / 450); if (u <= 0) return;
        const p = pt(pin.lng, pin.lat); const r = 12 * (u < 1 ? 0.3 + u * 0.8 + Math.sin(u * 3.14) * 0.4 : 1.1);
        const y = p.y - 20 - (1 - u) * 26;
        g.save(); g.globalAlpha = u; g.strokeStyle = "rgba(232,135,90,.6)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p.x, y + r); g.lineTo(p.x, p.y - 3); g.stroke();
        g.fillStyle = "#E8591A"; g.shadowColor = "#E8591A"; g.shadowBlur = 14; g.beginPath(); g.arc(p.x, y, r, 0, 6.2832); g.fill(); g.shadowBlur = 0;
        g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke(); g.fillStyle = "#fff"; g.font = "600 13px 'Spline Sans Mono', monospace"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(pin.n), p.x, y + 1);
        g.restore();
      });
    };
    raf = requestAnimationFrame(frame);
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); };
  }, [fx, getMap]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" />;
}

/* ---- Plately ---- */
type Pose = "hello" | "cheese" | "snap" | "run" | "great" | "seat" | "found" | "dinner";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const zoomForMiles = (mi: number) => Math.log2((156543 * Math.cos((CENTER.lat * Math.PI) / 180) * 150) / (mi * 1609.34));
const toMap = (p: SamplePlace): MapRestaurant => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, rating: 0, hours: null });

export function PlatelyAsk() {
  const all = useMemo(() => samplePlaces(), []);
  const [alive, setAlive] = useState<SamplePlace[]>(all);
  const aliveRef = useRef<SamplePlace[]>(all);
  const ctl = useRef<Ctl | null>(null);
  const [line, setLine] = useState("Hi! I'm Plately. Type what you're craving.");
  const [pose, setPose] = useState<Pose>("hello");
  const [status, setStatus] = useState("Ready");
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [chips, setChips] = useState<string[]>([]);
  const [q, setQ] = useState<Question | null>(null);
  const [phase, setPhase] = useState<"idle" | "working" | "asking" | "done">("idle");
  const [winners, setWinners] = useState<{ p: SamplePlace; dish: string; price: number | null }[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const answer = useRef<((v: string) => void) | null>(null);
  const cycle = useRef<ReturnType<typeof setInterval> | null>(null);
  const runId = useRef(0);

  const ctxValue = useMemo(() => ({ set: (c: Ctl) => { ctl.current = c; } }), []);
  const Field = useCallback(({ mapRef }: { mapRef: RefObject<MapLibreMap | null> }) => <Grab mapRef={mapRef} />, []);
  const fx = useRef<Fx>(newFx());
  const getMap = useCallback(() => ctl.current?.map() ?? null, []);
  const burst = (lng: number, lat: number) => { fx.current.bursts.push({ lng, lat, t0: nowMs() }); };
  const range = (miles: number | null, ms = 900) => { const f = fx.current; if (miles == null) { f.rangeMi = null; return; } f.rangeFrom = f.rangeMi ?? miles; f.rangeTo = miles; f.rangeMi = f.rangeFrom; f.rangeT0 = nowMs(); f.rangeMs = ms; };
  const scan = (lat: number | null) => { fx.current.scanLat = lat; };
  const frame = useMemo(() => ({ lat: CENTER.lat, lng: CENTER.lng, zoom: zoomForMiles(4.2) }), []);

  const camera = (miles: number) => ctl.current?.map()?.easeTo({ center: [CENTER.lng, CENTER.lat], zoom: zoomForMiles(miles), duration: 1100 });
  const setAliveBoth = (rows: SamplePlace[]) => { aliveRef.current = rows; setAlive(rows); };
  const working = (poses: Pose[]) => {
    if (cycle.current) clearInterval(cycle.current);
    let i = 0;
    setPose(poses[0]);
    cycle.current = setInterval(() => setPose(poses[++i % poses.length]), 950);
  };
  const calm = (p: Pose) => { if (cycle.current) clearInterval(cycle.current); cycle.current = null; setPose(p); };

  /** Drops the places that fail `keep`, one by one over `ms`, in the given order, each with a burst on the map. */
  const eliminate = async (keep: (p: SamplePlace) => boolean, order: (p: SamplePlace) => number, ms: number) => {
    const out = aliveRef.current.filter((p) => !keep(p)).sort((a, b) => order(a) - order(b));
    if (out.length === 0) return;
    const t0 = nowMs();
    const lo = order(out[0]), hi = order(out[out.length - 1]);
    let i = 0;
    while (i < out.length) {
      const el = nowMs() - t0;
      const gone: SamplePlace[] = [];
      while (i < out.length && (hi === lo ? 0 : ((order(out[i]) - lo) / (hi - lo)) * ms) <= el) gone.push(out[i++]);
      if (gone.length) {
        gone.forEach((p) => burst(p.lng, p.lat));
        const ids = new Set(gone.map((p) => p.id));
        setAliveBoth(aliveRef.current.filter((p) => !ids.has(p.id)));
      }
      await sleep(40);
    }
  };

  const ask = (qq: Question) => new Promise<string>((res) => { setQ(qq); setPick(null); setLine(qq.ask); calm("dinner"); setStatus("Waiting on you"); setPhase("asking"); answer.current = res; });

  const run = async (query: string) => {
    const id = ++runId.current;
    const parsed: Parsed = parseCraving(query);
    setAsked(query); setPhase("working"); setQ(null);
    setChips([parsed.cuisineLabel, parsed.dishLabel, parsed.band ? "cheap" : null].filter(Boolean) as string[]);
    setLine("Got it. Reading your craving…"); setStatus("Reading your craving"); working(["snap", "cheese"]);
    ctl.current?.map()?.easeTo({ center: [CENTER.lng, CENTER.lat], zoom: zoomForMiles(5), duration: 900 });
    await sleep(1100);
    if (parsed.cuisine) {
      setLine(`Only ${parsed.cuisineLabel} kitchens. Everything else goes.`); setStatus(`Keeping ${parsed.cuisineLabel} only`); working(["run", "snap"]);
      range(6, 1); 
      await eliminate((p) => p.group === parsed.cuisine, (p) => p.mi, 1800);
      range(null);
    }
    if (parsed.dish) {
      setLine(`Checking every menu for ${parsed.dishLabel}…`); setStatus(`Menus: ${parsed.dishLabel}, as a main thing`); working(["snap", "great", "run"]);
      const lats = aliveRef.current.map((p) => p.lat); const top = Math.max(...lats), bot = Math.min(...lats);
      const t0 = nowMs(); const MS = 2000;
      const tick = setInterval(() => scan(top + 0.004 - ((nowMs() - t0) / MS) * (top - bot + 0.008)), 30);
      await eliminate((p) => dishCentral(p, parsed.dish!).ok, (p) => -p.lat, MS);
      clearInterval(tick); scan(null);
    }
    if (parsed.band) { setLine("Keeping the cheap ones."); await eliminate((p) => p.band === "$" || p.band === "$$", (p) => p.mi, 900); }
    const asks: string[] = [];
    while (aliveRef.current.length > TARGET && asks.length < MAX_QUESTIONS) {
      const qq = pickQuestion(aliveRef.current, asks, parsed);
      if (!qq) break;
      asks.push(qq.id);
      const v = await ask(qq);
      if (id !== runId.current) return;
      setPhase("working"); setQ(null);
      if (qq.id === "distance") {
        const mi = Number(v);
        setLine(`Within ${mi} mile${mi > 1 ? "s" : ""}. Closing in…`); setStatus(`Within ${mi} mi`); working(["run", "snap"]);
        range(Math.max(mi + 2.5, 4), 1); await sleep(50); range(mi, 1300); camera(mi * 1.7 + 0.4);
        await eliminate((p) => p.mi <= mi, (p) => -p.mi, 1300);
      } else if (qq.id === "price") {
        setLine(`${v} only. Trimming…`); setStatus(`Price ${v}`); working(["snap", "great"]);
        await eliminate((p) => p.band === v, (p) => p.mi, 1200);
      } else {
        setLine("Narrowing to that…"); working(["run", "snap"]);
        await eliminate((p) => p.group === v, (p) => p.mi, 1200);
      }
      await sleep(300);
    }
    range(null);
    if (aliveRef.current.length === 0) { calm("seat"); setLine("I couldn't find that exactly nearby. Try a different dish or cuisine."); setStatus("0 exact matches"); setPhase("done"); return; }
    const ranked = rankPlaces(aliveRef.current);
    if (ranked.length > TARGET) {
      setLine(`Picking your best ${TARGET}…`); setStatus("Ranking by plate score and distance"); working(["snap", "great"]);
      const keep = new Set(ranked.slice(0, TARGET).map((p) => p.id));
      await eliminate((p) => keep.has(p.id), (p) => ranked.findIndex((x) => x.id === p.id), 1400);
    }
    const final = rankPlaces(aliveRef.current);
    const rows = final.map((p) => { const d = parsed.dish ? dishCentral(p, parsed.dish).best : p.menu[0]; return { p, dish: d?.name ?? p.menu[0].name, price: d?.price ?? null }; });
    setWinners(rows); fx.current.pins = final.map((p, i) => ({ lng: p.lng, lat: p.lat, n: i + 1 })); fx.current.pinsT0 = nowMs();
    const m = ctl.current?.map();
    if (m && final.length) {
      const b: [[number, number], [number, number]] = [[Math.min(...final.map((p) => p.lng)), Math.min(...final.map((p) => p.lat))], [Math.max(...final.map((p) => p.lng)), Math.max(...final.map((p) => p.lat))]];
      setPhase("done"); await sleep(120);
      m.resize(); m.fitBounds(b, { padding: { top: 80, bottom: 70, left: 50, right: 50 }, maxZoom: 14, duration: 1100 });
    } else setPhase("done");
    calm("found"); setLine(final.length === TARGET ? "Found your 5. Every one is exactly that." : `That's every exact match: ${final.length}.`); setStatus(`${final.length} exact matches`);
    await sleep(1400); calm("great");
  };

  useEffect(() => () => { if (cycle.current) clearInterval(cycle.current); }, []);
  const send = () => { const v = text.trim(); if (!v || phase !== "idle") return; setText(""); void run(v); };
  const reset = () => { runId.current++; location.reload(); };

  return (
    <CtlCtx.Provider value={ctxValue}>
      <style>{`@keyframes plBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}@keyframes plPop{0%{transform:scale(.82,1.12)}60%{transform:scale(1.06,.94)}100%{transform:scale(1)}}@keyframes plIn{from{opacity:0;transform:translateY(8px) scale(.96)}}`}</style>
      <div className="fixed inset-0 z-[70] flex flex-col bg-pm-cream" style={{ background: "#F7F4EC" }}>
        {/* The real map */}
        <div className={`relative min-h-0 overflow-hidden bg-[#191c22] transition-[flex-basis] duration-700 ${phase === "done" ? "flex-[0_0_36%]" : "flex-1"}`}>
          <div className="h-full [&>div]:h-full [&_.map-fun-tiles]:h-full [&_.map-fun-tiles]:rounded-none [&_.maplibregl-ctrl]:hidden" aria-hidden="true">
            <RestaurantMap restaurants={alive.map(toMap)} commentsByRestaurant={{}} mode="discover" searchField={Field} openingView={frame} />
          </div>
          <FxCanvas fx={fx} getMap={getMap} />
          <div className="absolute inset-0" style={{ touchAction: "pan-y" }} />
          <div className="pointer-events-none absolute left-3 top-3 text-white">
            <div className="font-mono text-4xl leading-none tabular-nums">{alive.length}</div>
            <div className="mono-label mt-1 text-[10px] text-[#f3b894]">{phase === "done" ? "exact matches" : "places left"}</div>
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-[#191c22]/85 px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-pm-orange" style={{ boxShadow: "0 0 8px #E8591A", animation: phase === "working" ? "plBob .8s infinite" : undefined }} />
            <span className="mono-label text-[10px] text-[#f3d9c8]">{status}</span>
          </div>
          <button type="button" onClick={reset} aria-label="Start over" className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-lg text-white">×</button>
          {chips.length > 0 && (
            <div className="pointer-events-none absolute right-3 top-16 flex flex-col items-end gap-1.5">
              {chips.map((c, i) => <span key={c} className="mono-label rounded-full bg-white px-3 py-1 text-[10px] text-pm-orange-text" style={{ animation: `plIn .4s ${i * 0.15}s both` }}>{c}</span>)}
            </div>
          )}
        </div>

        {/* Plately and the chat */}
        <div className="relative shrink-0" style={{ height: phase === "done" ? "64%" : 330, transition: "height .7s" }}>
          {phase !== "done" ? (
            <>
              {asked && <div className="absolute right-4 top-3 max-w-[70%] rounded-2xl rounded-br-sm bg-pm-orange px-4 py-2 text-sm text-white" style={{ background: "#E8591A", animation: "plIn .35s both" }}>{asked}</div>}
              <img key={pose} src={`/plately/${pose}.png`} alt="" className="absolute bottom-[76px] left-1 h-[158px] w-auto select-none" style={{ animation: "plPop .45s both, plBob 2.4s .45s infinite ease-in-out", mixBlendMode: "multiply" }} />
              <div key={line} className="absolute left-[132px] right-4 top-[62px] rounded-2xl rounded-bl-sm bg-white px-4 py-3 font-display text-base font-semibold leading-tight text-zinc-900" style={{ animation: "plIn .35s both" }}>{line}</div>
              {phase === "asking" && q && (
                <div className="absolute left-[132px] right-4 top-[132px] flex flex-wrap gap-2">
                  {q.options.map((o) => (
                    <button key={o.value} type="button" onClick={() => { setPick(o.value); setTimeout(() => answer.current?.(o.value), 260); }}
                      className={`mono-label min-h-11 rounded-full px-4 text-xs transition-all ${pick === o.value ? "scale-105 bg-pm-orange text-white" : "bg-white text-zinc-900"}`} style={pick === o.value ? { background: "#E8591A" } : undefined}>
                      {o.label} <span className={pick === o.value ? "text-white/80" : "text-pm-orange-text"}>· {o.count}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="absolute inset-x-3 bottom-4">
                {phase === "idle" && (
                  <div className="mb-2 flex gap-2 overflow-x-auto">
                    {["pasta, italian", "tacos near me", "ramen"].map((s) => <button key={s} type="button" onClick={() => setText(s)} className="mono-label min-h-9 shrink-0 rounded-full bg-white px-3 text-[10px] text-pm-orange-text">{s}</button>)}
                  </div>
                )}
                <div className="flex h-[52px] items-center rounded-full bg-white pl-5 pr-1.5">
                  <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} disabled={phase !== "idle"}
                    placeholder={phase === "idle" ? "Type what you're craving…" : "Plately is on it…"} className="min-w-0 flex-1 bg-transparent text-base text-zinc-900 outline-none placeholder:text-zinc-500" autoComplete="off" />
                  <button type="button" onClick={send} className="min-h-11 rounded-full px-5 text-sm font-semibold text-white" style={{ background: "#E8591A", opacity: phase === "idle" && text.trim() ? 1 : 0.45 }}>Send</button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col px-3 pt-3">
              <div className="flex items-center gap-2">
                <img src={`/plately/${pose}.png`} alt="" className="h-16 w-auto" style={{ mixBlendMode: "multiply", animation: "plBob 2.4s infinite ease-in-out" }} />
                <div className="rounded-2xl rounded-bl-sm bg-white px-3 py-2 font-display text-sm font-semibold text-zinc-900">{line}</div>
              </div>
              <ul className="mt-2 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-3">
                {winners.map(({ p, dish, price }, i) => (
                  <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2.5" style={{ animation: `plIn .5s ${0.1 + i * 0.12}s both` }}>
                    <span className="mono-label flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] text-white" style={{ background: "#E8591A" }}>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-base font-semibold text-zinc-900">{p.name}</span>
                      <span className="block truncate text-xs text-zinc-500">{dish}{price ? ` · $${price.toFixed(0)}` : ""} · {p.cuisine} · {p.hood}</span>
                    </span>
                    <span className="mono-label shrink-0 text-right text-[10px] text-pm-orange-text">{p.plate != null ? `${p.plate}% · ` : ""}{p.mi.toFixed(1)} mi</span>
                  </li>
                ))}
                {winners.length === 0 && <li className="text-sm text-pm-grey-text">Nothing matched exactly. Nothing approximate is shown.</li>}
              </ul>
              <button type="button" onClick={reset} className="mono-label mb-3 min-h-11 self-center rounded-full bg-zinc-900 px-5 text-[11px] text-white">Ask again</button>
            </div>
          )}
        </div>
      </div>
    </CtlCtx.Provider>
  );
}
