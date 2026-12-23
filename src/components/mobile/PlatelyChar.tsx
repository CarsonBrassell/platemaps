"use client";

/**
 * Plately, as live vector art: the same plate-with-a-camera character as the supplied sheet (two-ring plate,
 * smiling face, stick limbs, orange shoes), drawn as SVG so it stays sharp at any size and so its arms, legs and
 * face can move between poses instead of swapping pictures. `mood` picks the pose; every limb is a group whose
 * angle is eased by CSS, so a pose change is a motion, not a cut.
 */
export type Mood = "hello" | "think" | "search" | "run" | "ask" | "cheer" | "found" | "snap" | "drive" | "reach" | "circle" | "idea" | "food" | "phone" | "nod" | "look" | "menu" | "coin" | "measure" | "sweep" | "shrug" | "paper" | "hot";
/** What he can pull out of his hand when the craving is a dish. Anything else he never holds. */
export type FoodKind = "taco" | "pizza" | "burrito" | "burger" | "bowl" | "sushi" | "ribs" | "pasta" | "wings" | "pancakes" | "icecream" | "coffee" | "fries" | "salad" | "donut";
const FOOD_OF: Record<string, FoodKind> = { taco: "taco", pizza: "pizza", burrito: "burrito", burger: "burger", ramen: "bowl", pho: "bowl", noodle: "bowl", curry: "bowl", sushi: "sushi", ribs: "ribs", pasta: "pasta" };
/** Foods the dish parser has no word for: read straight from what was typed. */
const TEXT_FOOD: [RegExp, FoodKind][] = [
  [/\b(wings?|buffalo|tenders?|nuggets?)\b/i, "wings"], [/\b(birria|quesadillas?|tostadas?|al pastor)\b/i, "taco"], [/\b(breakfast|brunch|pancakes?|waffles?|french toast)\b/i, "pancakes"],
  [/\b(dessert|ice cream|gelato|sundae|frozen yogurt|froyo|sweet)\b/i, "icecream"], [/\b(coffee|latte|espresso|cappuccino|cafe|café|boba|tea)\b/i, "coffee"], [/\b(fries|fry|poutine)\b/i, "fries"],
  [/\b(salad|healthy|vegan|veggie|poke)\b/i, "salad"], [/\b(donuts?|doughnuts?|pastry|pastries|bakery)\b/i, "donut"], [/\b(sandwich(es)?|sub|banh mi|hoagie)\b/i, "burger"],
  [/\b(soup|stew|pho|ramen|dumplings?)\b/i, "bowl"], [/\b(bbq|barbecue|brisket)\b/i, "ribs"],
];
export const foodFromText = (text: string): FoodKind | null => TEXT_FOOD.find(([re]) => re.test(text))?.[1] ?? null;
export const foodFor = (dishWord: string | null | undefined): FoodKind | null => (dishWord ? FOOD_OF[dishWord] ?? null : null);

const INK = "#241f1b";
const ORANGE = "#E8591A";
/** An arm is [shoulder angle, elbow bend] in degrees. Written for the right arm: 0 hangs straight down, negative swings out
 *  and up (-90 is level, -180 is straight up). The left arm is the mirror image, so the two always match. */
type ArmPose = [number, number];
const POSES: Record<Mood, { R: ArmPose; L: ArmPose; legR: number; legL: number; tilt: number; eyes: "open" | "happy"; mouth: "smile" | "o" | "grin" | "hm" }> = {
  hello: { R: [-108, -55], L: [-14, 30], legR: 0, legL: 0, tilt: 0, eyes: "open", mouth: "smile" },
  think: { R: [-120, -70], L: [-14, 30], legR: 0, legL: 0, tilt: -7, eyes: "open", mouth: "hm" },
  idea: { R: [-120, -50], L: [-14, 25], legR: 0, legL: 0, tilt: 3, eyes: "open", mouth: "grin" },
  search: { R: [-100, -30], L: [-14, 30], legR: 0, legL: 0, tilt: 4, eyes: "open", mouth: "smile" },
  run: { R: [-40, -70], L: [-30, 60], legR: -26, legL: 26, tilt: 5, eyes: "open", mouth: "grin" },
  ask: { R: [-72, -35], L: [-72, -35], legR: 0, legL: 0, tilt: 6, eyes: "open", mouth: "smile" },
  cheer: { R: [-135, -35], L: [-135, -35], legR: 10, legL: -10, tilt: 0, eyes: "happy", mouth: "grin" },
  found: { R: [-120, -45], L: [-14, 25], legR: 0, legL: 0, tilt: 0, eyes: "happy", mouth: "grin" },
  drive: { R: [-95, -45], L: [-95, -45], legR: -6, legL: 6, tilt: 5, eyes: "open", mouth: "grin" },
  reach: { R: [-14, 25], L: [-125, 0], legR: 6, legL: -6, tilt: -7, eyes: "open", mouth: "grin" },
  circle: { R: [-100, -50], L: [-100, -50], legR: 0, legL: 0, tilt: 0, eyes: "open", mouth: "grin" },
  food: { R: [-78, -82], L: [-14, 25], legR: 0, legL: 0, tilt: 3, eyes: "open", mouth: "o" },
  phone: { R: [-38, -112], L: [-14, 25], legR: 0, legL: 0, tilt: 5, eyes: "open", mouth: "smile" },
  nod: { R: [-20, 20], L: [-20, 20], legR: 0, legL: 0, tilt: 0, eyes: "happy", mouth: "grin" },
  look: { R: [-112, -42], L: [-14, 25], legR: 0, legL: 0, tilt: 4, eyes: "open", mouth: "smile" },
  menu: { R: [-92, -22], L: [-76, -88], legR: 0, legL: 0, tilt: 3, eyes: "open", mouth: "hm" },
  hot: { R: [-100, -118], L: [-14, 25], legR: 0, legL: 0, tilt: -4, eyes: "open", mouth: "o" },
  paper: { R: [-32, 94], L: [-32, 94], legR: 0, legL: 0, tilt: 3, eyes: "open", mouth: "hm" },
  coin: { R: [-96, -66], L: [-14, 25], legR: 0, legL: 0, tilt: -3, eyes: "open", mouth: "grin" },
  measure: { R: [-92, 0], L: [-92, 0], legR: 0, legL: 0, tilt: 0, eyes: "open", mouth: "smile" },
  sweep: { R: [-70, -8], L: [-14, 30], legR: 0, legL: 0, tilt: -6, eyes: "open", mouth: "grin" },
  shrug: { R: [-58, -66], L: [-58, -66], legR: 0, legL: 0, tilt: -8, eyes: "open", mouth: "hm" },
  snap: { R: [-110, -60], L: [-14, 25], legR: 0, legL: 0, tilt: -3, eyes: "open", mouth: "smile" },
};

export function PlatelyChar({ mood, className = "", style, halo, food }: { mood: Mood; className?: string; style?: React.CSSProperties; halo?: boolean; food?: FoodKind | null }) {
  const leftFood = !!food && ["idea", "coin", "phone", "look", "sweep", "nod", "hot", "drive", "circle"].includes(mood); // his free hand holds the dish while he does the rest
  const p = leftFood ? { ...POSES[mood], L: [-78, -82] as ArmPose } : POSES[mood];
  const rot = (deg: number, x: number, y: number): React.CSSProperties => ({ transform: `rotate(${deg}deg)`, transformOrigin: `${x}px ${y}px`, transition: "transform .6s cubic-bezier(.34,1.12,.5,1)" });
  const mouth = p.mouth === "hm" ? <path className="hmm" d="M89 108 Q94 104 99 108 T111 108" fill="none" stroke={INK} strokeWidth="3.2" strokeLinecap="round" /> : p.mouth === "o" ? <ellipse cx="100" cy="109" rx="4.5" ry="5.5" fill={INK} /> : p.mouth === "grin" ? <path d="M88 103 Q100 120 112 103 Z" fill={INK} stroke={INK} strokeWidth="3" strokeLinejoin="round" /> : <path d="M90 105 Q100 114 110 105" fill="none" stroke={INK} strokeWidth="3.2" strokeLinecap="round" />;
  const front = mood === "paper"; // newspaper pose: both hands in FRONT of the plate, so the arms are drawn after it
  const arms = (<>
        <Arm side="L" pose={p.L} rot={rot}>
          {(mood === "hello" || mood === "search" || mood === "think") && <Camera />}
          {mood === "ask" && <Fork />}
          {mood === "menu" && <Menu />}
          {leftFood && <Food kind={food!} key={food} />}
        </Arm>
        <Arm side="R" pose={p.R} rot={rot}>
          {(mood === "snap" || (mood === "cheer" && !food)) && <Camera raised />}
          {(mood === "cheer" || mood === "found") && food && <Food kind={food} key={food} />}
          {mood === "food" && food && <Food kind={food} key={food} />}
          {mood === "phone" && <Phone />}
          {mood === "look" && <Magnifier />}
          {mood === "coin" && <Coin />}
          {mood === "found" && !food && <Flag />}
        </Arm>
  </>);
  return (
    <svg viewBox="-20 -10 240 270" className={`plately ${className}`} data-mood={mood} style={{ overflow: "visible", ...style }} role="img" aria-label="Plately, the PlateMaps plate mascot">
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
        @keyframes pl-pull{0%{transform:translateY(34px) scale(0) rotate(-40deg);opacity:0}45%{transform:translateY(-6px) scale(1.25) rotate(8deg);opacity:1}70%{transform:translateY(2px) scale(.94) rotate(-3deg)}100%{transform:translateY(0) scale(1) rotate(0)}}
        @keyframes pl-steam{0%{transform:translateY(0);opacity:0}30%{opacity:.8}100%{transform:translateY(-14px);opacity:0}}
        @keyframes pl-nod{0%,100%{transform:translateY(0)}35%{transform:translateY(7px) rotate(3deg)}}
        @keyframes pl-sweep{0%,100%{transform:rotate(-38deg)}50%{transform:rotate(38deg)}}
        @keyframes pl-meas{0%,100%{transform:rotate(-12deg)}50%{transform:rotate(9deg)}}
        @keyframes pl-measL{0%,100%{transform:rotate(12deg)}50%{transform:rotate(-9deg)}}
        @keyframes pl-flip{0%{transform:translateY(0) scaleX(1)}25%{transform:translateY(-12px) scaleX(.1)}50%{transform:translateY(-18px) scaleX(-1)}75%{transform:translateY(-8px) scaleX(.1)}100%{transform:translateY(0) scaleX(1)}}
        @keyframes pl-read{0%,100%{transform:translateX(-3.5px)}50%{transform:translateX(3.5px)}}
        @keyframes pl-shrug{0%,100%{transform:translateY(0)}40%{transform:translateY(-5px)}}
        @keyframes pl-hop{0%,100%{transform:translateY(0)}25%{transform:translateY(-8px)}50%{transform:translateY(0)}70%{transform:translateY(-4px)}}
        @keyframes pl-lean{0%,100%{transform:rotate(-1.6deg)}50%{transform:rotate(1.6deg)}}
        @keyframes pl-armw{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(7deg)}}
        @keyframes pl-fan{0%,100%{transform:rotate(-16deg)}50%{transform:rotate(16deg)}}
        @keyframes pl-shiver{0%,100%{transform:translateX(-1px)}50%{transform:translateX(1px)}}
        @keyframes pl-glow{0%,100%{opacity:.55}50%{opacity:1}}
        @keyframes pl-bite{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
        @keyframes pl-scan{0%,100%{transform:rotate(-12deg)}50%{transform:rotate(12deg)}}
        .plately[data-mood=cheer] .body{animation:pl-jump .7s ease-in-out infinite}
        .plately[data-mood=run] .body{animation:pl-run .38s ease-in-out infinite}
        .plately[data-mood=run] .legA{animation:pl-leg .38s ease-in-out infinite}.plately[data-mood=run] .legB{animation:pl-leg2 .38s ease-in-out infinite}
        .plately .pull{animation:pl-pull .75s cubic-bezier(.3,1.4,.5,1) both,pl-bite 1.2s ease-in-out .9s infinite;transform-box:fill-box;transform-origin:50% 100%}
        .plately .steam{animation:pl-steam 1.4s ease-out infinite}.plately .steam:nth-child(2){animation-delay:.45s}
        .plately[data-mood=nod] .nodh{animation:pl-nod .5s ease-in-out 2}
        .plately[data-mood=hot] .wave{animation:pl-fan .22s ease-in-out infinite}
        .plately[data-mood=hot] .body{animation:pl-shiver .25s linear infinite}
        .plately[data-mood=sweep] .wave{animation:pl-sweep .55s ease-in-out infinite}
        .plately[data-mood=look] .wave{animation:pl-scan 1.1s ease-in-out infinite}
        .plately[data-mood=measure] .wave{animation:pl-meas 1.2s ease-in-out infinite}.plately[data-mood=measure] .waveL{animation:pl-measL 1.2s ease-in-out infinite}
        .plately[data-mood=coin] .flip{animation:pl-flip 1.1s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
        .plately[data-mood=menu] .rd,.plately[data-mood=paper] .rd{animation:pl-read 1.3s ease-in-out infinite}
        .plately[data-mood=shrug] .body{animation:pl-shrug 1.2s ease-in-out infinite}
        .plately:is([data-mood=food],[data-mood=idea],[data-mood=look],[data-mood=menu],[data-mood=coin],[data-mood=phone],[data-mood=measure],[data-mood=sweep],[data-mood=found],[data-mood=nod],[data-mood=drive],[data-mood=circle],[data-mood=reach]) .body{animation:pl-hop 1.1s ease-in-out infinite}
        .plately[data-mood=paper] .body{animation:pl-hop 1.6s ease-in-out infinite}
        .plately[data-mood=paper] .rmap{animation:pl-lean 1.3s ease-in-out infinite;transform-origin:100px 140px;transform-box:view-box}
        .plately:is([data-mood=food],[data-mood=idea],[data-mood=found],[data-mood=cheer]) .wave{animation:pl-armw .7s ease-in-out infinite}
        .plately .scr{animation:pl-glow 1s ease-in-out infinite}
        .plately .mote{animation:pl-mote 1.1s ease-out infinite;transform-box:fill-box;transform-origin:center}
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
        {/* head: the plate and its face */}
        <g style={rot(p.tilt, 100, 95)}><g className="nodh">
        {!front && arms}
          <circle cx="100" cy="95" r="64" fill="#fff" stroke={INK} strokeWidth="7.5" />
          <circle cx="100" cy="95" r="47" fill="#fff" stroke={INK} strokeWidth="2.6" />
          <path d="M142 56 Q158 74 154 100" fill="none" stroke="#bdb6ae" strokeWidth="3" strokeLinecap="round" />
          <g className="eyes"><g className="rd" transform={mood === "think" ? "translate(-3 -3.5)" : mood === "phone" ? "translate(5 2)" : mood === "food" ? "translate(4 -2)" : undefined}>
            {p.eyes === "open" ? (<><ellipse cx="85" cy="86" rx="4.6" ry="6.4" fill={INK} /><ellipse cx="115" cy="86" rx="4.6" ry="6.4" fill={INK} /><circle cx="86.4" cy="83.5" r="1.5" fill="#fff" /><circle cx="116.4" cy="83.5" r="1.5" fill="#fff" /></>)
              : (<><path d="M78 88 Q85 80 92 88" fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round" /><path d="M108 88 Q115 80 122 88" fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round" /></>)}
          </g></g>
          <ellipse cx="73" cy="102" rx="9" ry="5.5" fill="#F4B5A0" opacity=".85" /><ellipse cx="127" cy="102" rx="9" ry="5.5" fill="#F4B5A0" opacity=".85" />
          {mouth}
          {mood === "hot" && <><ellipse cx="73" cy="102" rx="10" ry="6.5" fill="#E8591A" opacity=".75" /><ellipse cx="127" cy="102" rx="10" ry="6.5" fill="#E8591A" opacity=".75" /><path className="steam" d="M150 40 q4 8 0 14 q-4 -6 0 -14" fill="#7FB8E8" stroke={INK} strokeWidth="1.8" /></>}
          {front && <><ReadingMap />{arms}</>}
        </g></g>
      </g>
      {mood === "think" && (
        <g transform="translate(122 -6)"><circle cx="-8" cy="54" r="3" fill="#fff" stroke={INK} strokeWidth="1.5" /><circle cx="4" cy="42" r="4.5" fill="#fff" stroke={INK} strokeWidth="1.5" />
          <rect x="8" y="2" width="82" height="40" rx="20" fill="#fff" stroke={INK} strokeWidth="2" />
          <text style={{ fontFamily: "var(--font-fraunces), serif" }} fontWeight="700" fontSize="20" fill={INK}>{"Hmmm".split("").map((c, i) => <tspan key={i} className="hmw" x={21 + i * 12.5} y="30">{c}</tspan>)}</text></g>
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
      {mood === "shrug" && <text x="150" y="26" fontSize="40" fontWeight="700" fill={ORANGE} style={{ fontFamily: "var(--font-fraunces), serif" }} className="sp">?</text>}
      {mood === "ask" && <text x="168" y="30" fontSize="44" fontWeight="700" fill={ORANGE} style={{ fontFamily: "var(--font-fraunces), serif" }} className="sp">?</text>}
      {(mood === "cheer" || mood === "found") && [[10, 20], [186, 14], [196, 70], [0, 76]].map(([x, y], i) => <path key={i} className="sp" style={{ animationDelay: `${i * 0.25}s` }} d={`M${x} ${y - 9} L${x + 2.6} ${y - 2.6} L${x + 9} ${y} L${x + 2.6} ${y + 2.6} L${x} ${y + 9} L${x - 2.6} ${y + 2.6} L${x - 9} ${y} L${x - 2.6} ${y - 2.6} Z`} fill={ORANGE} />)}
    </svg>
  );
}

/** One arm: an upper arm and a forearm, both straight, meeting at an elbow. Every angle is a plain rotation, so the
 *  arm can only ever bend at the joints, in every pose and in between them. Props ride in the hand and stay upright. */
function Arm({ side, pose, rot, children }: { side: "L" | "R"; pose: ArmPose; rot: (deg: number, x: number, y: number) => React.CSSProperties; children?: React.ReactNode }) {
  const sx = side === "R" ? 160 : 40, sy = 100, sg = side === "R" ? 1 : -1;
  const A = pose[0] * sg, B = pose[1] * sg;
  const ey = sy + 30, hy = sy + 64;
  return (
    <g style={rot(A, sx, sy)}><g className={side === "R" ? "wave" : "waveL"} style={{ transformOrigin: `${sx}px ${sy}px` }}>
      <path d={`M${sx} ${sy} L${sx} ${ey}`} stroke={INK} strokeWidth="7" strokeLinecap="round" fill="none" />
      <g style={rot(B, sx, ey)}>
        <path d={`M${sx} ${ey} L${sx} ${hy}`} stroke={INK} strokeWidth="7" strokeLinecap="round" fill="none" />
        <circle cx={sx} cy={hy} r="7" fill={INK} />
        <g style={rot(-(A + B), sx, hy)}><g transform={`translate(${sx} ${hy})`}>{children}</g></g>
      </g>
    </g></g>
  );
}
function Camera({ raised }: { raised?: boolean }) {
  return (
    <g transform={raised ? "translate(-18 -30)" : "translate(-18 2)"}>
      <rect x="0" y="4" width="36" height="24" rx="6" fill={INK} /><rect x="6" y="0" width="12" height="7" rx="2" fill={INK} />
      <circle cx="18" cy="16" r="8.5" fill="#fff" /><circle cx="18" cy="16" r="5" fill={INK} /><circle cx="20" cy="14" r="1.6" fill="#fff" /><rect x="26" y="7" width="6" height="4" rx="1.5" fill={ORANGE} />
    </g>
  );
}
function Flag() {
  return (<g><path d="M0 -2 L0 -42" stroke={INK} strokeWidth="5" strokeLinecap="round" /><path d="M0 -40 L24 -48 L0 -56 Z" fill={ORANGE} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" /></g>);
}
function Fork() {
  return (<g><path d="M0 -2 L0 -30" stroke={INK} strokeWidth="4.5" strokeLinecap="round" /><path d="M-8 -44 L-8 -30 Q0 -24 8 -30 L8 -44 M0 -44 L0 -30" stroke={INK} strokeWidth="3.4" strokeLinecap="round" fill="none" /></g>);
}

/** Held up in the hand, upright. It pops out of the palm (scale from nothing) whenever `key` changes. */
function Food({ kind }: { kind: FoodKind }) {
  const S = { stroke: INK, strokeWidth: 2.6, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  return (
    <g className="pull"><g transform="scale(1.45)">
      {kind === "taco" && (<g transform="translate(0 -22)">
        <path d="M-24 4 A24 24 0 0 1 24 4 Z" fill="#F2C46B" {...S} />
        <path d="M-17 -2 Q-12 -14 -6 -3 Q0 -16 6 -3 Q12 -14 17 -2" fill="#5FAE4B" {...S} strokeWidth={2.2} />
        <circle cx="-8" cy="-6" r="2.4" fill="#D9452B" /><circle cx="6" cy="-8" r="2.4" fill="#D9452B" /><circle cx="12" cy="-4" r="2" fill="#FFD54A" />
        <path d="M-24 4 L24 4" {...S} />
      </g>)}
      {kind === "pizza" && (<g transform="translate(0 -26)">
        <path d="M0 22 L-20 -14 Q0 -24 20 -14 Z" fill="#F4C25B" {...S} />
        <path d="M-20 -14 Q0 -24 20 -14" fill="none" stroke="#D99A3A" strokeWidth="7" strokeLinecap="round" />
        <circle cx="-5" cy="-3" r="4" fill="#D9452B" stroke={INK} strokeWidth="1.8" /><circle cx="7" cy="2" r="4" fill="#D9452B" stroke={INK} strokeWidth="1.8" /><circle cx="0" cy="12" r="3" fill="#D9452B" stroke={INK} strokeWidth="1.8" />
      </g>)}
      {kind === "burrito" && (<g transform="translate(0 -22) rotate(-24)">
        <rect x="-28" y="-12" width="56" height="24" rx="12" fill="#EBD7A8" {...S} />
        <path d="M-10 -12 Q-4 0 -10 12" fill="none" stroke={INK} strokeWidth="2" /><ellipse cx="22" cy="0" rx="5" ry="9" fill="#8A5A34" stroke={INK} strokeWidth="2" /><circle cx="22" cy="-2" r="2.4" fill="#5FAE4B" />
      </g>)}
      {kind === "burger" && (<g transform="translate(0 -22)">
        <path d="M-22 -2 A22 15 0 0 1 22 -2 Z" fill="#E3A24F" {...S} />
        <rect x="-24" y="-2" width="48" height="6" rx="3" fill="#5FAE4B" {...S} strokeWidth={2.2} />
        <rect x="-24" y="4" width="48" height="8" rx="4" fill="#7A4A2B" {...S} />
        <path d="M-22 12 L22 12 Q20 22 0 22 Q-20 22 -22 12 Z" fill="#E3A24F" {...S} />
        <circle cx="-8" cy="-10" r="1.4" fill="#fff" /><circle cx="4" cy="-12" r="1.4" fill="#fff" /><circle cx="11" cy="-7" r="1.4" fill="#fff" />
      </g>)}
      {kind === "bowl" && (<g transform="translate(0 -18)">
        {[-9, 0, 9].map((x) => <path key={x} className="steam" d={`M${x} -8 q-4 -6 0 -12`} fill="none" stroke="#bdb6ae" strokeWidth="2.6" strokeLinecap="round" />)}
        <path d="M-26 -2 Q-24 -10 0 -10 Q24 -10 26 -2 Z" fill="#F2D9A0" {...S} strokeWidth={2.2} />
        <path d="M-18 -5 Q-9 -9 0 -5 T18 -5" fill="none" stroke="#C99A3F" strokeWidth="2" />
        <path d="M-28 -2 L28 -2 Q26 20 0 20 Q-26 20 -28 -2 Z" fill="#E8591A" {...S} />
      </g>)}
      {kind === "pasta" && (<g transform="translate(0 -18)">
        {[-8, 6].map((x) => <path key={x} className="steam" d={`M${x} -8 q-4 -6 0 -12`} fill="none" stroke="#bdb6ae" strokeWidth="2.6" strokeLinecap="round" />)}
        <path d="M-24 -2 Q-22 -12 0 -12 Q22 -12 24 -2 Z" fill="#D9452B" {...S} strokeWidth={2.2} />
        <path d="M-18 -5 Q-9 -14 0 -6 Q9 -14 18 -5" fill="none" stroke="#F2D27A" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M-26 -2 L26 -2 Q24 18 0 18 Q-24 18 -26 -2 Z" fill="#fff" {...S} />
      </g>)}
      {kind === "sushi" && (<g transform="translate(0 -20)">
        <rect x="-26" y="-2" width="52" height="16" rx="6" fill="#fff" {...S} />
        <rect x="-22" y="-12" width="44" height="12" rx="6" fill="#F27B5A" {...S} />
        <path d="M-12 -10 L-4 -2 M2 -10 L10 -2" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".8" />
      </g>)}
      {kind === "wings" && (<g transform="translate(0 -22) rotate(-20)">
        <path d="M-22 6 Q-20 -14 4 -14 Q22 -12 22 2 Q10 14 -22 6 Z" fill="#C9692E" {...S} />
        <path d="M-22 6 L-30 12" stroke="#F7F4EC" strokeWidth="6" strokeLinecap="round" /><circle cx="-31" cy="13" r="4" fill="#F7F4EC" stroke={INK} strokeWidth="2" />
        <path d="M-6 -6 Q4 -2 10 -8" fill="none" stroke="#E8A41A" strokeWidth="2.4" strokeLinecap="round" />
      </g>)}
      {kind === "pancakes" && (<g transform="translate(0 -20)">
        {[8, 0, -8].map((y, i) => <rect key={y} x={-22 + i} y={y - 4} width={44 - i * 2} height="9" rx="4.5" fill="#E9B866" {...S} strokeWidth={2.2} />)}
        <rect x="-8" y="-17" width="16" height="7" rx="2" fill="#FFE27A" stroke={INK} strokeWidth="2" /><path d="M-14 -8 Q0 -2 14 -8" fill="none" stroke="#8A4B1F" strokeWidth="3.4" strokeLinecap="round" />
      </g>)}
      {kind === "icecream" && (<g transform="translate(0 -24)">
        <path d="M-12 -2 L12 -2 L0 28 Z" fill="#E0A458" {...S} /><path d="M-8 4 L8 4 M-5 11 L5 11" stroke="#B5762F" strokeWidth="1.6" />
        <circle cx="0" cy="-10" r="14" fill="#F8B6C8" {...S} /><circle cx="-6" cy="-14" r="1.6" fill="#fff" /><circle cx="5" cy="-8" r="1.6" fill="#fff" />
        <circle cx="0" cy="-26" r="4.4" fill="#D9452B" stroke={INK} strokeWidth="2" />
      </g>)}
      {kind === "coffee" && (<g transform="translate(0 -20)">
        {[-6, 5].map((x) => <path key={x} className="steam" d={`M${x} -8 q-4 -6 0 -12`} fill="none" stroke="#bdb6ae" strokeWidth="2.6" strokeLinecap="round" />)}
        <path d="M-17 -4 L17 -4 L14 18 Q0 24 -14 18 Z" fill="#fff" {...S} /><path d="M17 2 Q28 2 25 11 Q22 16 15 14" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
        <path d="M-15 -4 L15 -4 L14.4 0 L-14.4 0 Z" fill="#7A4A2B" />
      </g>)}
      {kind === "fries" && (<g transform="translate(0 -22)">
        {[-12, -6, 0, 6, 12].map((x, i) => <rect key={x} x={x - 2.4} y={-18 - (i % 2) * 5} width="4.8" height="24" rx="1.6" fill="#F5CF4F" stroke={INK} strokeWidth="1.8" />)}
        <path d="M-17 -2 L17 -2 L13 22 L-13 22 Z" fill="#D9452B" {...S} />
      </g>)}
      {kind === "salad" && (<g transform="translate(0 -18)">
        <path d="M-24 -2 Q-22 -16 -8 -10 Q-4 -20 6 -12 Q18 -18 24 -2 Z" fill="#5FAE4B" {...S} strokeWidth={2.2} />
        <circle cx="-6" cy="-8" r="3.4" fill="#D9452B" stroke={INK} strokeWidth="1.6" /><circle cx="10" cy="-8" r="3" fill="#FFD54A" stroke={INK} strokeWidth="1.6" />
        <path d="M-26 -2 L26 -2 Q24 18 0 18 Q-24 18 -26 -2 Z" fill="#fff" {...S} />
      </g>)}
      {kind === "donut" && (<g transform="translate(0 -22)">
        <circle r="19" fill="#E9B866" {...S} /><circle r="15" fill="#F29BB5" stroke={INK} strokeWidth="2" /><circle r="6" fill="#fff" stroke={INK} strokeWidth="2.4" />
        {[[-9, -6], [8, -9], [10, 5], [-6, 9]].map(([x, y], i) => <rect key={i} x={x - 2.4} y={y - 1} width="5" height="2.6" rx="1.3" fill={["#fff", "#5FAE4B", "#FFD54A", "#fff"][i]} />)}
      </g>)}
      {kind === "ribs" && (<g transform="translate(0 -22) rotate(-12)">
        <path d="M-24 -10 Q0 -22 24 -10 L22 12 Q0 20 -22 12 Z" fill="#B5612F" {...S} />
        {[-12, 0, 12].map((x) => <path key={x} d={`M${x} -12 L${x} 14`} stroke="#F7F4EC" strokeWidth="3.4" strokeLinecap="round" />)}
        <circle cx="-26" cy="-8" r="4" fill="#F7F4EC" stroke={INK} strokeWidth="2" /><circle cx="26" cy="-8" r="4" fill="#F7F4EC" stroke={INK} strokeWidth="2" />
      </g>)}
    </g></g>
  );
}
/** A phone with a lit screen and a couple of notification rows. */
function Phone() {
  return (
    <g transform="translate(-19 -62) rotate(-6 19 31) scale(1.45)">
      <rect x="0" y="0" width="26" height="44" rx="5" fill={INK} />
      <rect x="3" y="4" width="20" height="36" rx="3" fill="#FFF3DC" className="scr" />
      <rect x="6" y="9" width="14" height="4" rx="2" fill={ORANGE} /><rect x="6" y="17" width="10" height="3" rx="1.5" fill="#bdb6ae" /><rect x="6" y="23" width="12" height="3" rx="1.5" fill="#bdb6ae" /><circle cx="13" cy="33" r="2.4" fill={ORANGE} />
    </g>
  );
}

function Magnifier() {
  return (<g transform="translate(0 -4) scale(1.5)"><path d="M0 0 L-10 -18" stroke={INK} strokeWidth="5" strokeLinecap="round" /><circle cx="-18" cy="-30" r="14" fill="#fff" fillOpacity=".7" stroke={INK} strokeWidth="4.5" /><path d="M-26 -34 Q-22 -42 -14 -40" fill="none" stroke={ORANGE} strokeWidth="2.6" strokeLinecap="round" /></g>);
}
function Coin() {
  return (<g className="flip" transform="translate(0 -30) scale(1.5)"><circle r="15" fill="#FFD54A" stroke={INK} strokeWidth="3" /><circle r="10" fill="none" stroke="#E8A41A" strokeWidth="1.8" /><text y="5.5" textAnchor="middle" fontSize="16" fontWeight="700" fill={INK} fontFamily="Spline Sans Mono, monospace">$</text></g>);
}
function Menu() {
  return (<g transform="translate(0 -4) rotate(-8) scale(1.4)"><rect x="-17" y="-46" width="34" height="46" rx="4" fill="#fff" stroke={INK} strokeWidth="3" /><rect x="-12" y="-40" width="24" height="6" rx="2" fill={ORANGE} />{[-28, -21, -14, -7].map((y) => <rect key={y} x="-12" y={y} width={y % 2 ? 16 : 20} height="3" rx="1.5" fill="#bdb6ae" />)}</g>);
}
/** A map held open in both hands like a newspaper: it covers the lower face, his eyes read over the top edge. */
function ReadingMap() {
  return (
    <g className="rmap">
      <path d="M50 108 L74 104 L100 110 L126 104 L150 108 L150 172 L126 176 L100 170 L74 176 L50 172 Z" fill="#F4E9CC" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M74 104 L74 176 M100 110 L100 170 M126 104 L126 176" stroke="#d6c9a6" strokeWidth="2" />
      <path d="M58 160 Q74 124 92 142 T118 122 T142 130" fill="none" stroke={ORANGE} strokeWidth="3.4" strokeDasharray="5 5" strokeLinecap="round" />
      <circle cx="142" cy="130" r="6" fill={ORANGE} stroke={INK} strokeWidth="2.4" /><circle cx="60" cy="160" r="4" fill="#fff" stroke={INK} strokeWidth="2.4" />
    </g>
  );
}
