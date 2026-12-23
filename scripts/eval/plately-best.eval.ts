import fs from "fs";
import { restaurants } from "@/data/restaurants";
import { realPlaces, nearbyReal } from "@/lib/platelyReal";
import * as S from "@/lib/platelySample";
import { understand } from "@/lib/platelyUnderstand";
const menus: Record<string, any[]> = {};
for (const f of fs.readdirSync("menus").filter((x) => /^batch.*\.json$/.test(x))) for (const r of JSON.parse(fs.readFileSync("menus/" + f, "utf8"))) menus[String(r.restaurantId)] = r.dishes ?? [];
const rows = (restaurants as any[]).map((r) => ({ id: String(r.id), name: r.name, lat: r.lat, lng: r.lng, cuisine: r.cuisine ?? r.categories?.[0] ?? null, neighborhood: r.neighborhood ?? null, priceBand: r.priceBand ?? r.price ?? null, reviewCount: 10, plateScore: null }));

const places = realPlaces(nearbyReal(rows as any, S.CENTER, 30, 2000), menus);
// Calls the ranking the way the app does: n is every place left, not 5. "best burgers" must keep only places known for burgers.
const u: any = understand("best burgers downtown", places);
const base: any = places.find((p) => /hodad/i.test(p.name)) ?? places[0];
const item = (name: string) => ({ ...base.menu[0], name, section: "Menu", price: 14 });
const mk = (name: string, burgers: number, other: number, stars: number, reviews: number) => ({ ...base, id: name, name, stars, reviews, plate: null, mi: 1, hood: "Gaslamp", cuisine: burgers > other ? "Burgers" : "Steakhouse",
  menu: [...Array.from({ length: burgers }, (_, i) => item(`Classic Burger ${i}`)), ...Array.from({ length: other }, (_, i) => item(`Ribeye Steak ${i}`))] });
const fake = [...Array.from({ length: 6 }, (_, i) => mk(`Burger Joint ${i}`, 8, 2, 4.2 + i * 0.01, 800)), ...Array.from({ length: 6 }, (_, i) => mk(`Steakhouse ${i}`, 1, 20, 4.8, 3000))];
const top = S.balancedPick(fake, u.alts, fake.length).slice(0, 5);
console.log(top.map((p) => p.name).join(", "));
if (top.some((p) => /Steakhouse/.test(p.name))) { console.error("FAIL: a place that only lists a burger got into the top 5"); process.exit(1); }
console.log("ok");
