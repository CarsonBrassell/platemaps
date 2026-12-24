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
const fake = [...Array.from({ length: 6 }, (_, i) => mk(`Burger Joint ${i}`, 8, 2, 3.9 + i * 0.01, 100)), ...Array.from({ length: 6 }, (_, i) => mk(`Steakhouse ${i}`, 3, 20, 4.9, 9000))];
const top = S.balancedPick(fake, u.alts, fake.length).slice(0, 5);
console.log(top.map((p) => p.name).join(", "));
if (top.some((p) => /Steakhouse/.test(p.name))) { console.error("FAIL: a place that only lists a burger got into the top 5"); process.exit(1); }
// Exactly 5 clear the first bar and two of them are under 4 stars: the 4-star places just under the bar must come in.
const five = [3.7, 3.9, 4.4, 4.5, 4.4].map((st, i) => mk(`Known ${st}-${i}`, 8, 2, st, 2000));
const mid = [0, 1, 2].map((i) => mk(`Mid ${i}`, 6, 14, 4.6, 2000));
const top2 = S.balancedPick([...five, ...mid], u.alts, 8).slice(0, 5);
console.log(top2.map((p) => p.name).join(", "));
if (top2.some((p) => /Known 3\./.test(p.name))) { console.error("FAIL: a sub-4-star place stayed in the best list while 4-star places were available"); process.exit(1); }
// A plain burger ask never shows the turkey burger.
const t = mk("Turkey Place", 1, 0, 4.5, 500); t.menu = [{ ...item("Turkey Burger") }, { ...item("Classic Burger") }];
const shown = S.matchedItems(S.restrictMenu(t, u.alts[0]), u.alts[0]).map((m: any) => m.name);
if (shown.includes("Turkey Burger")) { console.error("FAIL: turkey burger shown for a plain burger ask"); process.exit(1); }
// "famous fish tacos": a shrimp taco never counts, even when its section says Fish.
const fu: any = understand("famous fish tacos", places);
const sh = { ...item("Shrimp Taco"), section: "Fish Tacos", price: 6.5 }, fi = { ...item("Fish Taco"), price: 5.5 };
const roxy = { ...base, menu: [sh, fi] };
const got = S.matchedItems(S.restrictMenu(roxy, fu.alts[0]), fu.alts[0]).map((m: any) => m.name);
if (got.length !== 1 || got[0] !== "Fish Taco") { console.error("FAIL: fish taco ask shows", got); process.exit(1); }
// One list for every number: places with no menu loaded yet, and places with no burger, are never counted as matches.
const bu: any = understand("best burger spots in downtown", places);
const pool2 = [...fake, ...Array.from({ length: 20 }, (_, i) => ({ ...base, id: "u" + i, name: "Unloaded " + i, menu: [] })), ...Array.from({ length: 20 }, (_, i) => ({ ...base, id: "n" + i, name: "Noodles " + i, hood: "Gaslamp", menu: [item("Pad Thai")] }))];
const counted = pool2.filter((p: any) => S.fitAny(p, bu.alts).ok);
if (counted.length !== 6 || counted.some((p: any) => !/Burger Joint/.test(p.name))) { console.error("FAIL: counted", counted.map((p: any) => p.name)); process.exit(1); }
// A dish that is only on farther menus (not in the first batch) is still found once those are added.
const bao = ["Underbelly", "Common Stock", "Harumama", "AKA"].map((n, i) => ({ ...base, id: "b" + i, name: n, mi: 3, hood: "Little Italy", menu: [item("Pork Belly Bao")] }));
const more = bao, bu2: any = understand("pork belly bao", [...places, ...more]);
const first = places.filter((p: any) => !S.fitAny(p, bu2.alts).ok); // the real Harumama is loaded now too, so leave it out of the first batch
if (first.some((p: any) => S.fitAny(p, bu2.alts).ok) || more.filter((p: any) => S.fitAny(p, bu2.alts).ok).length !== 4) { console.error("FAIL: pork belly bao from the farther menus"); process.exit(1); }
console.log("ok");
