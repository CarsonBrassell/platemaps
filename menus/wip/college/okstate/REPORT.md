# Stillwater, Oklahoma menu test (Oklahoma State University), run from a cloud server

Run on 2026-12-22 and 2026-12-23 over the 145 rows in `restaurants.json`. Nothing here has been loaded into a database or the app.

## Result

Stillwater gave clearly fewer full menus than Lawrence or Colorado. Two groups explain most of the gap: campus dining spots, whose only menu source refused us, and bars that publish no menu.

| | Stillwater, cloud | Lawrence (KU), cloud | Colorado, home |
|---|---|---|---|
| Full menus, % of all rows | **58.6%** (85 of 145) | 68.3% | 64% |
| Full menus, % of open restaurants | **59.4%** (85 of 143) | 72.7% | 74% |
| Agent-seconds per row | about **33**, including set-up | 62, including set-up | about 49 |

"Full" means the whole menu was found, with or without prices. Counting only priced menus, Stillwater is 49 rows: 33.8% of all rows and 34.3% of open ones (Lawrence: 44.1% and 47.0%).

| Rows | Count |
|---|---|
| Total | 145 |
| Open | 143 |
| Full menu with prices | 49 |
| Full menu, prices missing or incomplete | 36 |
| Partial menu | 8 |
| Open, no menu found | 50 |
| Closed | 1 (low confidence: Subway, 1402 S Perkins) |
| No storefront | 1 (Billy Goat Ice Cream) |
| Dishes collected | 8,408 (4,768 with a price) |

- **Campus dining: 0 of 12.** These rows are run by OSU dining, and `okstate.edu` answered with a bot check. Without them the open yield is 64.9% (85 of 131).
- **Bars: 0 of 10 in the bar batch.** Most have no website at all.
- **A listed website matters.** 43 of the 54 rows with one got a full menu (80%), against 42 of the 91 without (46%).
- **allmenus.com:** 17 of the 85 full menus come from it, and it is often years old. Without them the yield is 68 rows, or 46.9% of all rows.
- **Time:** agent running time was about 4,760 seconds; the four runs cut off by the usage limit are estimated from the request log. The `totalSeconds` values average 39 because agents often had several rows' clocks running at once.

## Refusals

- **First plain request:** 3 of 51 distinct website addresses refused (McDonald's, Panda Express, Granny's Kitchen), and 5 could not be reached at all.
- **All requests:** 49 refusals by 37 domains, out of 491 requests to 137 domains.
- **Effect:** at least 18 of the 50 open rows with no menu, and 4 of the 8 partial rows, met a refusal. The true number is higher: a refused host was closed for the whole batch, so later rows show no refusal of their own.

Only three domains refused more than once. The other twelve are tied at one refusal each and were chosen because they were a restaurant's own site or its main ordering page.

| Domain | Refusals | Kind | Effect |
|---|---|---|---|
| visitstillwater.org | 11 | bot check | Tourism listings; lost for address and open/closed checks |
| doordash.com | 2 | bot check | |
| mapquest.com | 2 | bot check | |
| okstate.edu | 1 | bot check | All 12 campus dining rows |
| mcdonalds.com | 1 | bot check | 2 rows |
| jimmyjohns.com | 1 | 403 | 2 rows |
| cafe88ok.com | 1 | bot check | |
| empireslicepizza.com | 1 | captcha page | |
| jimmysegg.com | 1 | bot check | |
| texasroadhouse.com | 1 | bot check | |
| raisingcanes.com | 1 | 403 | |
| tropicalsmoothiecafe.com | 1 | 403 | Menu found on Grubhub instead |
| grannyskitchen.com | 1 | bot check | Old allmenus listing used instead |
| pandaexpress.com | 1 | bot check | allmenus and Grubhub used instead |
| papajohns.com | 1 | bot check | allmenus used instead |

## Spot checks

Ten full menus were picked at random by script, fetched again from their source and compared. All ten match and none was corrected.

| Restaurant | Names found | Prices found | Note |
|---|---|---|---|
| Boom-A-Rang Diner | 74 / 74 | 74 / 74 | Compared by eye with the PDF |
| Taco Bell | 103 / 103 | 103 / 103 | Sauces on the page were left out correctly |
| Aspen Coffee Company | 15 / 15 | none listed | |
| Cherokee Strip BBQ | 60 / 60 | 48 / 48 | 12 items have no price at the source |
| Dutch Bros. | 226 / 226 | none listed | |
| Daily Grind | 23 / 23 | 23 / 23 | Chalkboard photo compared by eye; the Iced Numi Tea price ($2.60) is hard to read |
| HTeaO | 57 / 57 | none listed | |
| Cafe Mona | 130 / 130 | 130 / 130 | |
| Zannotti's Wine Bar | 258 / 258 | 258 / 258 | Flights and mules compared by eye |
| Wendy's (N Perkins) | 119 / 119 | 119 / 119 | |

These checks show that the files match their sources, not that a source is current.

## Corrections made in review

- **McDonald's (2 rows):** 145 dishes each removed, now `none`. The only listing was for another address (111 N Perkins) and about a decade old.
- **Jimmy's Egg:** 86 dishes removed, now `none`. The menu was an undated listing for an address in Edmond.
- **Tropical Smoothie:** 80 dishes removed because they came from the brand's own file server after its site had refused. Replaced by the store's Grubhub menu (70 dishes).
- **Pizza Hut (W 6th):** prices removed, because they belonged to the N Perkins store.
- **Jimmy John's (2 rows) and KFC:** downgraded to partial for missing sections.

Lawrence counted some old menus from another branch, such as Burger King. Stillwater did not, which lowers its yield by up to 3 rows (2 points).

## What broke

- **Usage limit and stop.** A usage limit stopped four agents. The run was then stopped on request with 134 rows done, and resumed later for the other 11.
- **Second pass cut short.** A second look at 28 rows with no menu or a partial one ended after one row, Tropical Smoothie. The other 27 did not get it.
- **Searches.** 133 of the 150 allowed were used. No row was deferred for lack of searches.
- **Alternate addresses of the same service.** Batch 07 got the N Perkins Pizza Hut menu from `page-service.doordash.com` and looked up Daylight Donuts on two unusual MapQuest addresses. Neither service had refused that batch, but both had refused other batches.
- **Missed block pages.** The tool did not recognise "One moment, please..." pages at first. Agents recorded all three by hand and no data came from them.
- **Age gate.** Stonecloud's tap list sits behind an "Are you over 21?" screen. A plain request returned it, but it was not collected.
- **Unreachable sites.** Akeno, Golden Dragon, Blue Spruce and Cherokee Strip did not answer from the cloud. La Carreta's site returned "Site Currently Unavailable".

## Check before using any of this

- **Old menus:** Insomnia Cookies ($1.60 cookies), Qdoba, Burger King, IHOP, Marble Slab (nothing confirms it is still open), Granny's Kitchen (listing shows a former address), Ron's, Taco Bell, Nooki, Tokyo Pot, Blue Spruce, China Wok, Nagoya, Papa John's, Whataburger. Daily Grind's prices come from an undated photo.
- **May have closed or moved:** La Carreta, Akeno, Cafe 88, Great Wall, George's Stables, Willie's Saloon, Newton's Cafe, Nooki (possibly now 2617 W 6th), The Union.
- **Existence or address not confirmed:** TK Burger Barn, Still's Bar, College Bar, The OAK, Westside Grill, The Coffee House, Roscoe's Feed Shack.
- **Brand menus, not branch menus:** Starbucks, Sonic, Dutch Bros, 7 Brew, Braum's, Aspen (all 4), HTeaO, Panera (brand default prices), RibCrib, Golden Chick, Taco Bueno, Buffalo Wild Wings, Chili's, D.P. Dough, Mazzio's, Shake Smart, Hatch, Louie's, Boom-A-Rang. The W 6th Pizza Hut uses the other branch's item list, and both Don Pibil rows share one menu. `winningMethod` says so on each row.
- **Drinks or part of the range only:** Iron Monk (beer board, smallest pour), Daily Grind (no bakery items), Persimmon Hill (online bakery catalogue, no cafe items), Aspen (15 core items), HTeaO (no snacks).
- **Marketplace prices:** Pizza Hut (N Perkins), Tropical Smoothie, Panda Express and probably Cherokee Strip may be above in-store prices.
- **Worth trying from a home connection:** the 12 campus rows on dining.okstate.edu first, then McDonald's, Jimmy John's, Empire Slice House, Cafe 88, Texas Roadhouse, Raising Cane's and Jimmy's Egg.
