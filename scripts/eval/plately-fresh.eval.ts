import fs from "fs";
import { restaurants } from "@/data/restaurants";
import { realPlaces, nearbyReal } from "@/lib/platelyReal";
import * as S from "@/lib/platelySample";
import { understand } from "@/lib/platelyUnderstand";
const menus: Record<string, any[]> = {};
for (const f of fs.readdirSync("menus").filter((x) => /^batch.*\.json$/.test(x))) for (const r of JSON.parse(fs.readFileSync("menus/" + f, "utf8"))) menus[String(r.restaurantId)] = r.dishes ?? [];
const rows = (restaurants as any[]).map((r) => ({ id: String(r.id), name: r.name, lat: r.lat, lng: r.lng, cuisine: r.cuisine ?? r.categories?.[0] ?? null, neighborhood: r.neighborhood ?? null, priceBand: r.priceBand ?? r.price ?? null, reviewCount: 10, plateScore: null }));

const places = realPlaces(nearbyReal(rows as any, S.CENTER, 30, 2000), menus);

const AREA: Record<string, string[]> = { downtown: ["Gaslamp", "East Village", "Cortez Hill", "Little Italy", "Marina"], ob: ["Ocean Beach"], pb: ["Pacific Beach"], convoy: ["Kearny Mesa"], "la jolla": ["La Jolla", "UTC"] };
const lines = fs.readFileSync(process.argv[2] ?? "scripts/plately-fresh.txt", "utf8").split("\n").filter(Boolean).map((l) => l.split(" ## "));
let pass = 0, haiku = 0, empty = 0; const fails: string[] = [];
for (const [q, exp, area] of lines) {
  const u = understand(q, places); let why = "";
  if (exp.trim() === "OFF") { if (u.kind === "search" && u.weak) haiku++; else if (u.kind !== "off") why = "searched instead of a plain reply"; }
  else if (u.kind === "off") why = "answered off-topic";
  else if (u.weak) { haiku++; }
  else {
    const fit = places.filter((p) => S.fitAny(p, u.alts).ok && p.mi <= 30); const picks = S.balancedPick(fit, u.alts, 5);
    const hood = area.trim() === "-" ? null : AREA[area.trim().toLowerCase()] ?? [area.trim()];
    if (hood && !u.alts.every((a) => a.hood)) why = "area not understood";
    else if (!picks.length) { empty++; }
    else { const re = exp.trim() === "ANY" ? null : new RegExp(exp.trim(), "i");
      for (const p of picks) { const f = S.fitAny(p, u.alts); const txt = [...u.alts.flatMap((a) => S.matchedItems(p, a)).flatMap((m) => [m.name, m.section]), f.best?.name ?? "", p.name, p.cuisine].join(" | ");
        if (re && !re.test(txt) && !u.alts.some((a) => a.any)) why ||= `${p.name}: ${txt.slice(0, 70)}`; if (hood && !hood.includes(p.hood)) why ||= `${p.name} in ${p.hood}`; } }
  }
  if (why) fails.push(`  "${q}" -> ${why}`); else pass++;
}
console.log(`FRESH ${pass}/${lines.length} pass by rules (haiku-bound ${haiku}, empty ${empty} counted as pass-if-honest)`); console.log(fails.join("\n"));
for (const q of ["boba and a late night snack near UCSD","cozy spot for a first date in Little Italy, not too loud, $$","wine bar downtown with cheese boards and natural wine"]) console.log(q, JSON.stringify(understand(q, places)).replace(/"(cuisine|cuisineLabel|dish|dishLabel|spicy)":(null|false),?/g,"").replace(/"hood":\[[^\]]*\],?/g,"").slice(0,420));
