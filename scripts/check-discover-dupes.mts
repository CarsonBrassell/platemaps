/**
 * Proves no restaurant (or brand) appears twice in any row of the phone Discover screen, on real data.
 * Also proves every plate card's photo belongs to the plate named on it: the photo URL must sit on a public post at
 * that restaurant whose dish name is that plate. Needs the dev server on :3000 and DATABASE_URL. Local .env.local
 * holds a different blob store than production, so pass the production store id to see its photos:
 *   BLOB_READ_WRITE_TOKEN=vercel_blob_rw_<storeid>_x node --env-file=.env.local --import tsx scripts/check-discover-dupes.mts
 * (the env file does not override a variable already set). Rows checked: the recommended plates, the flavor
 * picks, the funnel results (inRange).
 */
import { recommendedPlates } from "../src/lib/recommendedPlates";
import { brandKey } from "../src/lib/brandName";
import { inRange } from "../src/lib/discoverFunnel";
import { flavorPicksFor } from "../src/lib/flavorPicks";
import { nameKey } from "../src/lib/brandName";
import { sql } from "../src/lib/sqlClient";

type R = { id: string; name: string; neighborhood?: string; lat: number; lng: number; hours?: unknown; photo?: string };
const res = await fetch("http://localhost:3000/api/restaurants", { headers: { cookie: "platemap_session=local" } });
const all = ((await res.json()) as { restaurants: R[] }).restaurants;
const byId = new Map(all.map((r) => [r.id, r]));
const brand = (r: R) => brandKey(r.name, [r.neighborhood]) || r.id;
let bad = 0;
const dupes = (label: string, rows: R[]) => {
  const ids = new Set<string>(), brands = new Set<string>();
  for (const r of rows) {
    if (ids.has(r.id) || brands.has(brand(r))) { bad++; console.log(`FAIL ${label}: ${r.name} (${r.id}) repeats`); }
    ids.add(r.id); brands.add(brand(r));
  }
  console.log(`${bad ? "" : "PASS "}${label}: ${rows.length} rows, ${brands.size} brands`);
};
const plates = (await recommendedPlates()).slice(0, 10);
for (const [i, p] of plates.entries()) console.log(`  ${i + 1}. ${byId.get(p.restaurantId)?.name} | ${p.dishName} | ${Math.round(p.average)}% (${p.ratings}) | ${p.photo ? "photo of dish" : "grey"}`);
dupes("recommended plates", plates.map((p) => byId.get(p.restaurantId)).filter((r): r is R => !!r));
for (const [lat, lng, mi] of [[32.7415, -117.1297, 2], [32.7157, -117.1611, 5], [32.8, -117.24, 15]] as const) {
  dupes(`funnel results (${mi} mi)`, inRange(all as never[], { lat, lng }, mi).map((x) => x.r as unknown as R));
}
/* Photos belong to the plate they sit under. */
const belongs = async (label: string, cards: { id: string; dish: string; photo: string | null }[]) => {
  let withPhoto = 0;
  for (const c of cards) {
    if (!c.photo) continue;
    withPhoto++;
    const rows = (await sql.query(`SELECT dish_name FROM posts WHERE restaurant_id = $1 AND photos_public AND media::text LIKE '%' || $2 || '%'`, [c.id, c.photo])) as { dish_name: string }[];
    if (!rows.some((r) => nameKey(r.dish_name) === nameKey(c.dish))) { bad++; console.log(`FAIL ${label}: photo for "${c.dish}" at ${c.id} is not a photo of that dish`); }
  }
  console.log(`${label}: ${cards.length} cards, ${withPhoto} with a photo of the dish, ${cards.length - withPhoto} grey`);
};
await belongs("recommended cards", plates.map((p) => ({ id: p.restaurantId, dish: p.dishName, photo: p.photo })));
const flavors = ["spicy", "sweet", "herbs", "smoky", "citrus", "seafood"];
const picks = await flavorPicksFor({ flavors, day: "2026-12-12", who: "check", lat: 32.7415, lng: -117.1297, has: true });
const cards: { flavor: string; id: string; dish: string; photo: string | null }[] = [];
const takenBrands = new Set<string>();
for (const c of picks) {
  const x = c.ids[0] ?? (c.fallback[0] ? { ...c.fallback[0], photo: null } : null);
  if (!x) continue;
  cards.push({ flavor: c.flavor, id: x.id, dish: x.dish, photo: x.photo });
  console.log(`  ${c.flavor}: ${byId.get(x.id)?.name} | ${x.dish} | ${x.photo ? "photo of dish" : "grey"}`);
}
dupes("flavor picks (first of each)", cards.map((c) => byId.get(c.id)).filter((r): r is R => !!r));
await belongs("flavor cards", cards);
void takenBrands;
console.log(bad ? `FAILED ${bad}` : "ALL PASS");
process.exit(bad ? 1 : 0);
