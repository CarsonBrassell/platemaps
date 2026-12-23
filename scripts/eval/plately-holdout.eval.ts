import fs from "fs";
import { restaurants } from "@/data/restaurants";
import { realPlaces, nearbyReal } from "@/lib/platelyReal";
import * as S from "@/lib/platelySample";
import { understand } from "@/lib/platelyUnderstand";
// @ts-ignore
import { HOLDOUT } from "../plately-holdout.mjs";
const menus: Record<string, any[]> = {};
for (const f of fs.readdirSync("menus").filter((x) => /^batch.*\.json$/.test(x))) for (const r of JSON.parse(fs.readFileSync("menus/" + f, "utf8"))) menus[String(r.restaurantId)] = r.dishes ?? [];
const rows = (restaurants as any[]).map((r) => ({ id: String(r.id), name: r.name, lat: r.lat, lng: r.lng, cuisine: r.cuisine ?? r.categories?.[0] ?? null, neighborhood: r.neighborhood ?? null, priceBand: r.priceBand ?? r.price ?? null, reviewCount: 10, plateScore: null }));

const places = realPlaces(nearbyReal(rows as any, S.CENTER, 30, 2000), menus);

let pass = 0, empty = 0, weak = 0; const fails: string[] = [];
for (const [q, e] of HOLDOUT as [string, any][]) {
  const u = understand(q, places); let why = "";
  if (e.off) { if (u.kind === "search" && u.weak) { weak++; why = ""; } else if (u.kind !== "off") why = "should be a plain reply"; }
  else if (u.kind === "off") why = "answered as off-topic";
  else if (u.weak) { weak++; why = "weak -> Haiku (not scored here)"; }
  else {
    const fit = places.filter((p) => S.fitAny(p, u.alts).ok && p.mi <= 30);
    const picks = S.balancedPick(fit, u.alts, 5);
    if (!picks.length) { empty++; why = "no picks (data has none)"; }
    else {
      const dre = e.dish ? new RegExp(e.dish, "i") : null, nre = e.not ? new RegExp(e.not, "i") : null;
      for (const p of picks) {
        const f = S.fitAny(p, u.alts); const items = u.alts.flatMap((a) => S.matchedItems(p, a)); const dishTxt = [...items.map((m) => m.section), f.best?.name ?? "", ...items.map((m) => m.name), p.name, p.cuisine].join(" | ");
        if (dre && !dre.test(dishTxt) && !(S.fitAny(p, u.alts).via)) why ||= `${p.name} does not fit ${e.dish}`;
        if (dre && !dre.test(dishTxt) && u.alts.every((a) => !a.any) ) why ||= `${p.name}: ${dishTxt.slice(0, 60)} !~ ${e.dish}`;
        if (e.hood && !e.hood.includes(p.hood)) why ||= `${p.name} is in ${p.hood}`;
        if (nre && nre.test(f.best?.name ?? "")) why ||= `${p.name} picked ${f.best?.name}`;
        if (e.band && p.band === "$$$") why ||= `${p.name} is $$$`;
        if (e.diet && p.veg < 1) why ||= `${p.name} has no veg dish`;
      }
      if (e.vibeNote && !u.note) why ||= "no honest vibe note";
      if (e.hood && !u.alts.every((a) => a.hood)) why ||= "area not applied";
    }
  }
  if (!why) pass++; else fails.push(`  "${q}" -> ${why}`);
}
console.log(`HOLDOUT pass ${pass}/${HOLDOUT.length} (empty:${empty} weak:${weak})`); console.log(fails.join("\n"));
for (const q of ["sing me a song","how old is the moon","can u fix my wifi"]) console.log(q, JSON.stringify(understand(q, places)).replace(/"(cuisine|cuisineLabel|dish|dishLabel|spicy|band)":(null|false),?/g,"").slice(0,300));
