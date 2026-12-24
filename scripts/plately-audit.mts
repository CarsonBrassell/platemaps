/**
 * Runs Ask Platey's real search over a list of messages and what Haiku made of each, and writes what a person would
 * have seen. No network, no database, no bill.
 *   npx tsx scripts/plately-audit.mts <dir> [shard/of]
 * <dir> holds all.txt (one message a line), answers*.jsonl ({n, a}), and rows.json + menus.json (a copy of the tables).
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { nearbyReal, realPlaces, type RealDish, type RealRow } from "@/lib/platelyReal";
import { readAnswer } from "@/lib/platelyPrompt";
import { heardFromText, plainCraving, searchReal, wordRe, type SearchEnv } from "@/lib/platelySearch";
import type { SamplePlace } from "@/lib/platelySample";

const dir = process.argv[2], [shard, of] = (process.argv[3] ?? "0/1").split("/").map(Number);
const market = process.env.AUDIT_MARKET === "denver" ? "denver" as const : "sd" as const;
const HOME = market === "denver" ? { lat: 39.7447, lng: -104.9937 } : { lat: 32.7757, lng: -117.0719 }; // downtown Denver, or the San Diego State campus
const NOW = new Date(process.env.AUDIT_NOW ?? "2026-12-23T19:00:00-08:00");
const rows: RealRow[] = JSON.parse(readFileSync(`${dir}/rows.json`, "utf8")), menus: Record<string, RealDish[]> = JSON.parse(readFileSync(`${dir}/menus.json`, "utf8"));
const messages = readFileSync(`${dir}/all.txt`, "utf8").split("\n").filter(Boolean);
const answers = new Map<number, unknown>();
for (const f of readdirSync(dir).filter((f) => /^answers.*\.jsonl$/.test(f)).sort()) for (const l of readFileSync(`${dir}/${f}`, "utf8").split("\n")) if (l.trim()) { const { n, a } = JSON.parse(l); answers.set(n, a); }

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "").toLowerCase();
const words = Object.entries(menus).map(([id, m]) => [id, fold(m.map((d) => `${d.name}\n${d.section ?? ""}`).join("\n"))] as const);
const cache = new Map<string, ReadonlySet<string>>();
const serving = async (list: string[]) => {
  const k = list.join("|");
  let s = cache.get(k);
  if (!s) { const res = list.map(wordRe); s = new Set(words.filter(([, t]) => res.some((r) => r.test(t))).map(([id]) => id)); cache.set(k, s); }
  return s;
};
const near = nearbyReal(rows, HOME, 70, 700, market === "sd"), first = realPlaces(near, menus);

const out: string[] = [];
for (let i = 0; i < messages.length; i++) {
  if (i % of !== shard || !answers.has(i + 1)) continue;
  const q = messages[i], h = plainCraving(q) ? heardFromText(q, rows, market) : readAnswer(JSON.stringify(answers.get(i + 1))); // as the app does: a plain food never reaches Haiku
  if (!h) { out.push(`#${i + 1} "${q}"\n  UNREADABLE`); continue; }
  if (!h.show) { out.push(`#${i + 1} "${q}"\n  TALK ONLY: ${h.reply}`); continue; }
  const said = [h.wants.map((w) => [w.cuisine, ...w.words].filter(Boolean).join("/")).join(" | ") || "(anything)", h.name && `name=${h.name}`, h.place && `place=${h.place}`, h.avoid.length && `avoid=${h.avoid}`, h.diet.length && `diet=${h.diet}`, h.want.length && `flavor=${h.want}`, h.maxPrice && `max=${h.maxPrice}`, h.minPrice && `min=${h.minPrice}`, h.openAt && `open=${h.openAt}`, h.miles && `mi=${h.miles}`, h.cant && `cant=${h.cant}`].filter(Boolean).join("; ");
  const loaded = new Map<string, SamplePlace>(first.map((p) => [p.id, p]));
  const env: SearchEnv = { rows, market, home: HOME, loaded, complete: near[near.length - 1].mi, now: NOW, serving, load: async (need) => { for (const p of realPlaces(need, menus)) loaded.set(p.id, p); } };
  const t = performance.now(), r = await searchReal(h, q, env), ms = Math.round(performance.now() - t);
  const list = r.picks.map((p) => `   - ${p.p.name} (${p.p.cuisine}, ${p.p.hood}, ${p.away.toFixed(1)}mi) ${p.dish ?? "-"}${p.price ? ` $${p.price}` : ""}`).join("\n");
  out.push(`#${i + 1} "${q}"\n  heard: ${said}\n  reply: ${h.reply}\n  line: ${r.line}${r.picks.length ? "" : "  <<EMPTY"} [${ms}ms, ${loaded.size - first.length} loaded]\n${list}`);
}
writeFileSync(`${dir}/run${shard}.txt`, `${out.join("\n")}\n`);
