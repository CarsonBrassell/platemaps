import fs from "fs";
import { restaurants } from "@/data/restaurants";
import { realPlaces, nearbyReal } from "@/lib/platelyReal";
import * as S from "@/lib/platelySample";
import { understand } from "@/lib/platelyUnderstand";
// @ts-ignore
import { AGENT_PROMPTS } from "../plately-prompts.mjs";
const menus: Record<string, any[]> = {};
for (const f of fs.readdirSync("menus").filter((x) => /^batch.*\.json$/.test(x))) for (const r of JSON.parse(fs.readFileSync("menus/" + f, "utf8"))) menus[String(r.restaurantId)] = r.dishes ?? [];
const rows = (restaurants as any[]).map((r) => ({ id: String(r.id), name: r.name, lat: r.lat, lng: r.lng, cuisine: r.cuisine ?? r.categories?.[0] ?? null, neighborhood: r.neighborhood ?? null, priceBand: r.priceBand ?? r.price ?? null, reviewCount: 10, plateScore: null }));
const places = realPlaces(nearbyReal(rows as any, S.CENTER, 8, 700), menus);
console.log("places", places.length);
const stat: Record<string, Record<string, number>> = {}; const lines: string[] = [];
for (const [cat, qs] of Object.entries(AGENT_PROMPTS) as [string, string[]][]) for (const q of qs) {
  const u = understand(q, places); let k: string, note = "";
  if (u.kind === "off") k = cat === "edge" ? "ok-off" : "WRONG-off", note = u.reply;
  else if (u.weak) k = cat === "edge" ? "weak(haiku)" : "weak(haiku)";
  else { const fit = places.filter((p) => S.fitAny(p, u.alts).ok); const n30 = fit.length; const n5 = fit.filter((p) => p.mi <= 5).length; k = cat === "edge" ? "WRONG-search" : n30 ? "answered" : "no-place"; note = `${u.alts.map((a) => (a.hood ? "@" + a.hood[0] + " " : "") + S.altLabel(a) + (a.any ? "(any)" : "") + (a.not ? "!" : "")).join("/")} fit=${n30} in5=${n5}`; }
  (stat[cat] ??= {})[k] = (stat[cat][k] ?? 0) + 1; lines.push(`[${cat}] ${k} "${q.slice(0, 70)}" ${note}`);
}
for (const [c, v] of Object.entries(stat)) console.log(c.padEnd(15), JSON.stringify(v));
if (process.argv[2]) console.log(lines.filter((l) => new RegExp(process.argv[2]).test(l)).join("\n"));
const hc: Record<string, number> = {}; for (const p of places) hc[p.hood || "-"] = (hc[p.hood || "-"] ?? 0) + 1; console.log(JSON.stringify(hc).slice(0, 600));
