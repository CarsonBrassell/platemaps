"use client";

/**
 * Plately, as live vector art: the same plate-with-a-camera character as the supplied sheet (two-ring plate,
 * smiling face, stick limbs, orange shoes), drawn as SVG so it stays sharp at any size and so its arms, legs and
 * face can move between poses instead of swapping pictures. `mood` picks the pose; every limb is a group whose
 * angle is eased by CSS, so a pose change is a motion, not a cut.
 */
export type Mood = "hello" | "think" | "search" | "run" | "ask" | "cheer" | "found" | "snap" | "drive" | "reach" | "circle" | "idea";

const INK = "#241f1b";
const ORANGE = "#E8591A";
const POSES: Record<Mood, { armR: number; armL: number; legR: number; legL: number; tilt: number; eyes: "open" | "happy"; mouth: "smile" | "o" | "grin" | "hm" }> = {
  hello: { armR: -118, armL: 0, legR: 0, legL: 0, tilt: 0, eyes: "open", mouth: "smile" },
  think: { armR: -100, armL: 0, legR: 0, legL: 0, tilt: -7, eyes: "open", mouth: "hm" },
  idea: { armR: -118, armL: 0, legR: 0, legL: 0, tilt: 3, eyes: "open", mouth: "grin" },
  search: { armR: -104, armL: 12, legR: 0, legL: 0, tilt: 4, eyes: "open", mouth: "smile" },
  run: { armR: -38, armL: 48, legR: -26, legL: 26, tilt: 5, eyes: "open", mouth: "grin" },
  ask: { armR: -70, armL: 70, legR: 0, legL: 0, tilt: 6, eyes: "open", mouth: "smile" },
  cheer: { armR: -122, armL: 122, legR: 10, legL: -10, tilt: 0, eyes: "happy", mouth: "grin" },
  found: { armR: -112, armL: 0, legR: 0, legL: 0, tilt: 0, eyes: "happy", mouth: "grin" },
  drive: { armR: -92, armL: 92, legR: -6, legL: 6, tilt: 5, eyes: "open", mouth: "grin" },
  reach: { armR: 24, armL: 138, legR: 6, legL: -6, tilt: -7, eyes: "open", mouth: "grin" },
  circle: { armR: -114, armL: 114, legR: 0, legL: 0, tilt: 0, eyes: "open", mouth: "grin" },
  snap: { armR: -108, armL: 8, legR: 0, legL: 0, tilt: -3, eyes: "open", mouth: "smile" },
};

export function PlatelyChar({ mood, className = "", style, halo }: { mood: Mood; className?: string; style?: React.CSSProperties; halo?: boolean }) {
  const p = POSES[mood];
  const rot = (deg: number, x: number, y: number): React.CSSProperties => ({ transform: `rotate(${deg}deg)`, transformOrigin: `${x}px ${y}px`, transition: "transform .6s cubic-bezier(.34,1.12,.5,1)" });
  const mouth = p.mouth === "hm" ? <path className="hmm" d="M89 108 Q94 104 99 108 T111 108" fill="none" stroke={INK} strokeWidth="3.2" strokeLinecap="round" /> : p.mouth === "o" ? <ellipse cx="100" cy="109" rx="4.5" ry="5.5" fill={INK} /> : p.mouth === "grin" ? <path d="M88 103 Q100 120 112 103 Z" fill={INK} stroke={INK} strokeWidth="3" strokeLinejoin="round" /> : <path d="M90 105 Q100 114 110 105" fill="none" stroke={INK} strokeWidth="3.2" strokeLinecap="round" />;
  return (
    <svg viewBox="-20 -10 240 270" className={`plately ${className}`} data-mood={mood} style={style} role="img" aria-label="Plately, the PlateMaps plate mascot">
      <style>{`
        .plately .loop{transform-box:view-box}
        @keyframes pl-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
        @keyframes pl-jump{0%,100%{transform:translateY(0)}45%{transform:translateY(-22px)}}
        @keyframes pl-run{0%,100%{transform:translateY(0)}50%{transform:translateY(-9px)}}
        @keyframes pl-wave{0%,100%{transform:rotate(-14deg)}50%{transform:rotate(14deg)}}
        @keyframes pl-sway{0%,100%{transform:rotate(-9deg)}50%{transform:rotate(9deg)}}
        @keyframes pl-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
        @keyframes pl-leg{0%,100%{transform:rotate(0deg)}50%{transform:rotate(-20deg)}}
        @keyframes pl-leg2{0%,100%{transform:rotate(0deg)}50%{transform:rotate(20deg)}}
        @keyframes pl-dots{0%,20%{opacity:.15}40%,100%{opacity:1}}
        @keyframes pl-spark{0%,100%{transform:scale(.4);opacity:0}50%{transform:scale(1);opacity:1}}
        @keyframes pl-waveL{0%,100%{transform:rotate(14deg)}50%{transform:rotate(-14deg)}}
        @keyframes pl-drive{0%,100%{transform:translateY(0) rotate(-2deg)}25%{transform:translateY(-6px) rotate(2deg)}50%{transform:translateY(0) rotate(3deg)}75%{transform:translateY(-6px) rotate(-3deg)}}
        @keyframes pl-mote{0%{transform:translateY(0) scale(.4);opacity:0}25%{opacity:1}100%{transform:translateY(-52px) scale(1);opacity:0}}
        @keyframes pl-push{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(9deg)}}
        @keyframes pl-orbit{0%,100%{transform:translate(0,-6px) rotate(-8deg)}25%{transform:translate(6px,0) rotate(0deg)}50%{transform:translate(0,6px) rotate(8deg)}75%{transform:translate(-6px,0) rotate(0deg)}}
        @keyframes pl-hm{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.5px)}}
        @keyframes pl-bulb{0%{transform:scale(0) rotate(-25deg)}60%{transform:scale(1.22) rotate(6deg)}100%{transform:scale(1) rotate(0)}}
        @keyframes pl-ray{0%,100%{opacity:.4}50%{opacity:1}}
        @keyframes pl-scan{0%,100%{transform:rotate(-12deg)}50%{transform:rotate(12deg)}}
        .plately .body{animation:pl-bob 2.6s ease-in-out infinite}
        .plately[data-mood=cheer] .body{animation:pl-jump .7s ease-in-out infinite}
        .plately[data-mood=run] .body{animation:pl-run .38s ease-in-out infinite}
        .plately[data-mood=think] .body{animation:pl-sway 2.2s ease-in-out infinite;transform-origin:100px 200px}
        .plately[data-mood=hello] .wave,.plately[data-mood=found] .wave,.plately[data-mood=cheer] .wave{animation:pl-wave .6s ease-in-out infinite}
        .plately[data-mood=search] .wave{animation:pl-scan 1.1s ease-in-out infinite}
        .plately[data-mood=run] .legA{animation:pl-leg .38s ease-in-out infinite}.plately[data-mood=run] .legB{animation:pl-leg2 .38s ease-in-out infinite}
        .plately[data-mood=drive] .body{animation:pl-drive .9s ease-in-out infinite;transform-origin:100px 200px}
        .plately[data-mood=drive] .wave{animation:pl-wave .45s ease-in-out infinite}
        .plately[data-mood=drive] .waveL{animation:pl-waveL .45s ease-in-out infinite}
        .plately[data-mood=drive] .legA{animation:pl-leg 1.2s ease-in-out infinite}.plately[data-mood=drive] .legB{animation:pl-leg2 1.2s ease-in-out infinite}
        .plately .mote{animation:pl-mote 1.1s ease-out infinite;transform-box:fill-box;transform-origin:center}
        .plately[data-mood=reach] .waveL{animation:pl-push .7s ease-in-out infinite}
        .plately[data-mood=reach] .body{animation:pl-bob 1.2s ease-in-out infinite}
        .plately[data-mood=circle] .wave{animation:pl-orbit 1s linear infinite}
        .plately[data-mood=circle] .waveL{animation:pl-orbit 1s linear infinite reverse}
        .plately .hmw{animation:pl-hm 1.1s ease-in-out infinite;transform-box:fill-box}.plately .hmw:nth-child(2){animation-delay:.18s}.plately .hmw:nth-child(3){animation-delay:.36s}.plately .hmw:nth-child(4){animation-delay:.54s}
        .plately .bulb{animation:pl-bulb .6s cubic-bezier(.3,1.5,.5,1) both;transform-box:fill-box;transform-origin:50% 100%}
        .plately .ray{animation:pl-ray 1.2s ease-in-out infinite}
        .plately .eyes{animation:pl-blink 4.2s infinite;transform-origin:100px 88px}
        .plately .dot{animation:pl-dots 1.2s infinite}.plately .dot:nth-child(2){animation-delay:.2s}.plately .dot:nth-child(3){animation-delay:.4s}
        .plately .sp{animation:pl-spark 1.1s infinite;transform-origin:center;transform-box:fill-box}
        @media (prefers-reduced-motion:reduce){.plately *{animation:none!important}}
      `}</style>
      {halo && <circle cx="100" cy="124" r="112" fill="#F7F4EC" fillOpacity=".94" stroke="#fff" strokeWidth="4" />}
      {/* ground shadow */}
      <ellipse cx="100" cy="226" rx={mood === "cheer" ? 36 : 52} ry="7" fill="#000" opacity={mood === "cheer" ? 0.07 : 0.12} style={{ transition: "all .4s" }} />
      {mood === "run" && [92, 106, 120].map((y, i) => <rect key={y} x={-14 - i * 4} y={y} width={26 - i * 3} height="4" rx="2" fill={INK} opacity={0.75} />)}
      <g className="body">
        {/* legs */}
        <g style={rot(p.legR, 112, 150)}><g className="legA" style={{ transformOrigin: "112px 150px" }}>
          <path d="M112 150 L113 205" stroke={INK} strokeWidth="7" strokeLinecap="round" fill="none" />
          <ellipse cx="122" cy="213" rx="14" ry="7.5" fill={ORANGE} stroke={INK} strokeWidth="3.2" />
        </g></g>
        <g style={rot(p.legL, 88, 150)}><g className="legB" style={{ transformOrigin: "88px 150px" }}>
          <path d="M88 150 L87 205" stroke={INK} strokeWidth="7" strokeLinecap="round" fill="none" />
          <ellipse cx="78" cy="213" rx="14" ry="7.5" fill={ORANGE} stroke={INK} strokeWidth="3.2" />
        </g></g>
        {/* left arm (holds the camera at rest) */}
        <g style={rot(p.armL, 40, 100)}><g className="waveL" style={{ transformOrigin: "40px 100px" }}>
          {mood === "reach" ? (<>
            <path d="M40 100 Q10 118 6 190" stroke={INK} strokeWidth="7" strokeLinecap="round" fill="none" />
            <circle className="handTip" cx="6" cy="195" r="8" fill={INK} />
          </>) : (<>
            <path d="M40 100 Q10 108 8 142" stroke={INK} strokeWidth="7" strokeLinecap="round" fill="none" />
            <circle cx="8" cy="143" r="7" fill={INK} />
          </>)}
          {(mood === "hello" || mood === "search" || mood === "think") && <Camera x={-8} y={140} />}
          {mood === "ask" && <Fork />}
        </g></g>
        {/* head: the plate and its face */}
        <g style={rot(p.tilt, 100, 95)}>
          <circle cx="100" cy="95" r="64" fill="#fff" stroke={INK} strokeWidth="7.5" />
          <circle cx="100" cy="95" r="47" fill="#fff" stroke={INK} strokeWidth="2.6" />
          <path d="M142 56 Q158 74 154 100" fill="none" stroke="#bdb6ae" strokeWidth="3" strokeLinecap="round" />
          <g className="eyes"><g transform={mood === "think" ? "translate(-3 -3.5)" : undefined}>
            {p.eyes === "open" ? (<><ellipse cx="85" cy="86" rx="4.6" ry="6.4" fill={INK} /><ellipse cx="115" cy="86" rx="4.6" ry="6.4" fill={INK} /><circle cx="86.4" cy="83.5" r="1.5" fill="#fff" /><circle cx="116.4" cy="83.5" r="1.5" fill="#fff" /></>)
              : (<><path d="M78 88 Q85 80 92 88" fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round" /><path d="M108 88 Q115 80 122 88" fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round" /></>)}
          </g></g>
          <ellipse cx="73" cy="102" rx="9" ry="5.5" fill="#F4B5A0" opacity=".85" /><ellipse cx="127" cy="102" rx="9" ry="5.5" fill="#F4B5A0" opacity=".85" />
          {mouth}
        </g>
        {/* right arm: waves, searches, holds the camera or the flag */}
        <g style={rot(p.armR, 160, 100)}><g className="wave" style={{ transformOrigin: "160px 100px" }}>
          <path d="M160 100 Q190 108 192 142" stroke={INK} strokeWidth="7" strokeLinecap="round" fill="none" />
          <circle cx="192" cy="143" r="7" fill={INK} />
          {(mood === "snap" || mood === "cheer") && <Camera x={176} y={118} flip />}
          {mood === "search" && <Lens />}
          {mood === "found" && <Flag />}
        </g></g>
      </g>
      {mood === "drive" && [[192, 70, 0], [206, 84, 0.35], [180, 60, 0.7], [8, 70, 0.15], [-6, 84, 0.5], [20, 60, 0.85]].map(([x, y, d], i) => <circle key={i} className="mote" style={{ animationDelay: `${d}s` }} cx={x} cy={y} r="4" fill={ORANGE} />)}
      {mood === "think" && (
        <g transform="translate(122 -6)"><circle cx="-8" cy="54" r="3" fill="#fff" stroke={INK} strokeWidth="1.5" /><circle cx="4" cy="42" r="4.5" fill="#fff" stroke={INK} strokeWidth="1.5" />
          <rect x="8" y="2" width="82" height="40" rx="20" fill="#fff" stroke={INK} strokeWidth="2" />
          <text fontFamily="Fraunces, serif" fontWeight="700" fontSize="20" fill={INK}>{"Hmmm".split("").map((c, i) => <tspan key={i} className="hmw" x={21 + i * 12.5} y="30">{c}</tspan>)}</text></g>
      )}
      {mood === "idea" && (
        <g transform="translate(128 -12) scale(1.3)">
          {[[-34, 30], [-6, 34], [22, 34], [46, 30]].map(([x, y], i) => <path key={i} className="ray" style={{ animationDelay: `${i * 0.15}s` }} d={`M${22 + x * 0.55} ${14 - Math.abs(y) * 0.2} L${22 + x * 0.95} ${14 - Math.abs(y) * 0.42}`} stroke="#E8A41A" strokeWidth="3" strokeLinecap="round" />)}
          <g className="bulb">
            <circle cx="22" cy="22" r="15" fill="#FFD54A" stroke={INK} strokeWidth="3" />
            <path d="M16 24 Q22 15 28 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
            <rect x="15" y="35" width="14" height="8" rx="2.5" fill="#cfc9c0" stroke={INK} strokeWidth="2.6" />
          </g>
        </g>
      )}
      {mood === "ask" && <text x="168" y="30" fontSize="44" fontWeight="700" fill={ORANGE} fontFamily="Fraunces, serif" className="sp">?</text>}
      {(mood === "cheer" || mood === "found") && [[10, 20], [186, 14], [196, 70], [0, 76]].map(([x, y], i) => <path key={i} className="sp" style={{ animationDelay: `${i * 0.25}s` }} d={`M${x} ${y - 9} L${x + 2.6} ${y - 2.6} L${x + 9} ${y} L${x + 2.6} ${y + 2.6} L${x} ${y + 9} L${x - 2.6} ${y + 2.6} L${x - 9} ${y} L${x - 2.6} ${y - 2.6} Z`} fill={ORANGE} />)}
    </svg>
  );
}

function Camera({ x, y, flip }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) ${flip ? "rotate(-12 18 12)" : ""}`}>
      <rect x="0" y="4" width="36" height="24" rx="6" fill={INK} /><rect x="6" y="0" width="12" height="7" rx="2" fill={INK} />
      <circle cx="18" cy="16" r="8.5" fill="#fff" /><circle cx="18" cy="16" r="5" fill={INK} /><circle cx="20" cy="14" r="1.6" fill="#fff" /><rect x="26" y="7" width="6" height="4" rx="1.5" fill={ORANGE} />
    </g>
  );
}
function Lens() {
  return (<g><path d="M192 143 L212 118" stroke={INK} strokeWidth="6" strokeLinecap="round" /><circle cx="219" cy="107" r="17" fill="#fff" fillOpacity=".55" stroke={INK} strokeWidth="5" /><path d="M210 102 Q214 95 222 95" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" /></g>);
}
function Flag() {
  return (<g><path d="M192 143 L192 104" stroke={INK} strokeWidth="5" strokeLinecap="round" /><path d="M192 106 L216 98 L192 90 Z" fill={ORANGE} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" /></g>);
}
function Fork() {
  return (<g><path d="M8 143 L8 112" stroke={INK} strokeWidth="4.5" strokeLinecap="round" /><path d="M0 98 L0 112 Q8 118 16 112 L16 98 M8 98 L8 112" stroke={INK} strokeWidth="3.4" strokeLinecap="round" fill="none" /></g>);
}
