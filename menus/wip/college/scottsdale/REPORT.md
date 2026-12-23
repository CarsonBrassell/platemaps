# Old Town and south Scottsdale, Arizona menu test, run from a cloud server

Run on 2026-12-22 and 2026-12-23 over the 289 rows in `restaurants.json`. Nothing here has been loaded into a database or the app.

## Result

| | Scottsdale, cloud | Lawrence (KU), cloud | Colorado, home |
|---|---|---|---|
| Full menus, % of all rows | **69.9%** (202 of 289) | 68.3% | 64% |
| Full menus, % of open restaurants | **75.7%** (202 of 267) | 72.7% | 74% |
| Agent-seconds per row | **36** average, 27 median | 41 | about 49 |

"Full" means the whole menu was found, with or without prices. Counting only priced menus, Scottsdale is 140 rows: 48.4% of all rows and 52.4% of open ones. The towns differ in their mix of places, so a gap of a few points is not evidence that one setup works better.

| Rows | Count |
|---|---|
| Total | 289 |
| Open, or not shown to be closed | 267 |
| Full menu with prices | 140 |
| Full menu, prices missing or incomplete | 62 |
| Partial menu | 13 |
| Open, no menu found | 52 |
| Closed | 20 (13 high confidence, 7 low) |
| Not a restaurant | 2 (Riot Hospitality Group office, Nespresso boutique) |
| Dishes in full menus | 17,342 |
| Dishes in all rows | 17,575 (11,265 with a price) |

- **The chain batches did better, but mostly without prices.** Batches 22 to 29, mostly chains, gave 71 full menus from 80 rows (89%), of which 33 have prices. The other 209 rows gave 131 (63%), of which 107 have prices.
- **Branches repeat.** The 202 full menus are 190 different dish lists; branches of one brand often share a national menu.
- **allmenus.com supplied 32 of the 202 full menus** (24 with prices). Its pages are undated and often years old. Without them the yield is 170 rows, or 58.8% of all rows.
- **Where full menus came from:** the restaurant's or brand's own site for prices 115, directories 35, marketplaces 14. The other 38 have no price source.
- **Time:** seconds are what each agent recorded per row. Branches saved together share their time, which pulls the figure down. Including agent set-up, batches 22 to 29 took about 51 seconds a row.

## Refusals

- **First request to each site:** 265 distinct sites were tried once; 28 refused (10.6%) and about 40 could not be reached.
- **All requests:** 106 of 1,500 were refused, by 88 hosts. 81 of the 106 were bot checks, 12 were rate limits (429) and 13 were plain 403s or similar.
- **Effect:** 85 rows met a refusal and 41 of them still got a full menu. A refusal touched 36 of the 52 open rows with no menu and 8 of the 13 partial ones.
- **Searches:** 149 of the 150 allowed were used.

Agents were told to avoid the services known to refuse, and stopped using a host after its first refusal, so these counts are small. Only the first eight hosts refused more than once. The other seven are examples from about 80 hosts with one refusal each.

| Host | Requests refused | Kind |
|---|---|---|
| opentable.com | 6 | bot check |
| order.online (DoorDash) | 4 | bot check |
| experiencescottsdale.com | 4 | bot check |
| doordash.com | 3 | bot check |
| order.toasttab.com | 3 | bot check |
| toasttab.com | 2 | bot check |
| cienagaves.com | 2 | bot check |
| hilton.com | 2 | 403 |
| mcdonalds.com | 1 (cost 2 of 5 branches a menu) | bot check |
| dairyqueen.com | 1 | bot check |
| caferio.com | 1 | bot check |
| coldbeers.com | 1 | bot check |
| baciodilatte.us | 1 | bot check |
| evoscottsdale.com | 1 | bot check |
| diegopops.com | 1 | bot check |

## Spot checks

Ten full menus were picked at random with a fixed seed and compared with their source again. All ten matched and nothing needed correcting.

| Restaurant | Dishes matched | Prices matched | Source checked |
|---|---|---|---|
| The Sugar Bowl | 111 of 111 | 111 of 111 | allmenus |
| Hungry Howie's | 39 of 39 | 39 of 39 | allmenus |
| Karsen's Grill | 58 of 58 | none listed | own site, in a browser |
| Maskadores Taco Shop | 48 of 48 | 45 of 45 | own ordering data |
| Loco Patron | 60 of 60 | none listed | own site |
| Fate Brewing Company | 55 of 55 | 55 of 55 | own menu image, read by eye, and saved happy hour PDF |
| Filiberto's | 94 of 94 | 91 of 91 | own menu data, Arizona prices |
| Duke's Sports Bar and Grill | 48 of 48 | 48 of 48 | own site |
| New China Gate | 183 of 183 | 183 of 183 | own site |
| Chipotle, 2805 N Scottsdale Rd | 96 of 96 | 96 of 96 | that branch's ordering data |

The check shows that saved dishes and prices are on the source. It does not show that the source is current, or that every source item was saved.

Other checks: all 289 ids have exactly one result, every file parses, and no result uses a source missing from the request log.

## What broke

- **Usage limit.** It stopped the agents during batches 14 to 20. Finished rows were kept and the rest were rerun.
- **Rate limits on second requests.** Some small sites, often on Squarespace, answered once and then returned 429 minutes later. Spacing was raised to 2.5 seconds per host. The cause is probably the shared cloud address; that was not proven.
- **A browser tool crash** on pages with service workers (first seen on schmoozescottsdale.com). Fixed.
- **Auto mode blocked two steps.** One was a browser load of a Regroup page, which stayed partial. The other was starting the last 80 rows, which waited until Calvin approved it.
- **Cafe Rio was downgraded from full to partial** in review: its menu was an undated copy from a Utah branch.
- **Batch 30** was a second look at 14 rows. It found one more menu (Juice Core) and two likely closures. Its results are merged into the original files.

Rule slips reported by the agents. None supplied data that was used:

- Batch 07 ran one search before logging it, and tried a guessed square.site address after a Square bot check.
- Batch 06 opened one bot-check page in the browser (Pour Decisions). It was not solved. It also used its one Toast try early.
- The craft64.com site got three more requests after dropped connections.
- Batch 18 fetched one SinglePlatform page four times. Batch 25 fetched the shared allmenus index again.
- Batch 22 got an odd loading page from Grubhub that may have been a check, and did not log it as a refusal.
- Batch 24 loaded order.baskinrobbins.com twice when it showed no products.
- Batch 26 tried pizzahut.com three times after server errors.
- Batch 28 sent one hand-built request to Grimaldi's ordering service. It was refused.
- Filiberto's own page called a location service (ipapi.co) that returned a 429.

One result does use data loaded after a refusal, as the rules allow: Patio Cafe's issuu page gave a plain 403, then opened in one normal browser load.

## Check before use

**Possibly out of date**
- Every allmenus menu. Weakest: McDonald's at 9140 Talking Stick (very old items), Taco Bell (3 branches), Whataburger at 2955 N Hayden, Julio's Too, Citizen Public House, Detroit Coney, Cold Beers & Cheeseburgers.
- Dated copies: Cornish Pasty (Nov 2023), Pizzeria Virtù (2024), Hi-Fi (Jan 2025), Marcellino take-out prices (2022), Whataburger on Thomas (2022).
- Undated: Temptations Cafe, Blanco, Five Guys, Hungry Howie's.

**Prices may be higher than in the restaurant** (marketplace prices)
- Belle's, Hot Chick, Pita House, Juice Core, Phở Cao, Gluten Free Creations, Fatty Daddy's, Saigon Bowl, Valley Wings, Fiesta Burrito, Postino, Burger King and two McDonald's (8001 E Indian School, 1516 N Hayden). Cold Beers & Cheeseburgers also looks marked up.

**National menu, not this branch's**
- Starbucks (5), Dunkin' (2), Dutch Bros, Baskin-Robbins, Arby's (2), Sonic, Chili's, Church's, Charleys, Johnny Rockets, Jamba, Auntie Anne's & Cinnabon, Panera, Wingstop, First Watch, Peter Piper, Original ChopShop, Modern Market, Zipps, U.S. Egg, Breakfast Club, Velvet Taco, Telefèric, BoSa, Fogo and Jeni's. Prices, where present, may not be local.

**May be closed, not confirmed**
- Marked open: Social Tap, The Mint, Scramble, La Belle Vie, Classic Cakes, Julio's Too, Velvet Taco, Whataburger at 2955 N Hayden, the Subway row with no address, and Cold Beers & Cheeseburgers. Taphouse Kitchen is still listed by its operator.
- Marked closed with low confidence: Bitters, Clever Ramen, Counter Intuitive, Casablanca, Frank & Lupe's (moved to 8787 N Scottsdale), Crab & Mermaid, Cafe Forté.

**Address or identity**
- Really outside Scottsdale: Mother Board, Regroup and Mijana (Tempe), Patio Cafe (Phoenix, renamed Garden Grab & Go).
- The two George's Gyros rows look like one restaurant.
- Address differs from the row: Sweet Dee's, STK, Problem Lounge, Ahipoki, Cornish Pasty, Crust, Juice Core, Chipotle (2845 listed, 2805 actual).
- Matched by name or coordinates only: Panda Express with no address, Dutch Bros, two Starbucks, Shakes & Cones, First Watch, Peter Piper, Wingstop, Original ChopShop, Modern Market.
- "Werf and Wet" is probably Weft & Warp at the Andaz. "Tommy's" is Tommy V's.

**Missing pieces**
- Bing's Boba lacks about 19 items. Renegade has 65 of 119 prices, Oregano's 72 of 88. Some Diego Pops sections are late-night ones, so daytime items may differ.
- Partial rows: TT Roadhouse, Pour Decisions, Boss Pizza, Best Life Nutrition, Asadero (no dinner), Rift, Toastique, The Mission, Regroup, BEG Bakery, Pizza Hut (2), Cafe Rio.

**Worth retrying from a home connection**
- Yellow Spruce, FourTillFour, Din Tai Fung, UNiQ Burger, Cien Agaves, EVO, Society Swan, Angry Crab, Cartel, The Montauk, Los Favoritos, Sel, Sizzle, Bacio di Latte, Scapegoat, Schmooze, Call Her Martina, Bootleggers, Clancy's, Wetzel's, DQ, McDonald's (2828 N Scottsdale and 5998 N Granite Reef), Cafe Rio and Pizza Hut.
- allmenus has fuller prices for Smashburger and Dickey's, if old prices are better than none.

**Unsafe or unrelated websites.** These listed or guessed addresses now lead to something else, so do not link to them from the app without checking: callhermartina.com, bosspizzabar.com, cleverramen.com, bittersbar.com, geishaagogo, kellysatsouthbridge, staxburgerbistro, themintaz, thebeverlyaz, lapetitemaison.
