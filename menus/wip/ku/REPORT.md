# Lawrence, Kansas menu test, run from a cloud server

Run on 2026-12-22 over the 281 rows in `restaurants.json`. Nothing here has been loaded into a database or the app.

## Result

A cloud run collected full menus at about the same rate as the Colorado run from a home connection: slightly higher across all rows, slightly lower among open restaurants.

| | Lawrence, cloud | Colorado, home |
|---|---|---|
| Full menus, % of all rows | **68.3%** (192 of 281) | 64% |
| Full menus, % of open restaurants | **72.7%** (192 of 264) | 74% |
| Agent-seconds per row | **41** on the row itself, **62** including each agent's set-up | about 49 |

"Full" means the whole menu was found, with or without prices. This report could not check whether Colorado counted unpriced menus as full. Counting only fully priced menus, Lawrence is 124 rows: 44.1% of all rows and 47.0% of open ones.

The two towns also differ in their mix of places, so a gap of a few points should not be read as an effect of the cloud server.

| Rows | Count |
|---|---|
| Total | 281 |
| Open | 264 |
| Full menu with prices | 124 |
| Full menu, prices missing or incomplete | 68 |
| Partial menu | 23 |
| Open, no menu found | 49 |
| Closed | 15 (7 high confidence, 8 low) |
| Not a restaurant, or no storefront | 2 |
| Dishes collected | 20,202 (11,690 with a price) |

- **Chains did better than independents.** 96 of 116 chain rows got a full menu (83%), against 96 of 165 for the rest (58%).
- **Age matters.** 40 of the 192 full menus come from allmenus.com, which is often years old. Without them the yield is 152 rows, or 54% of all rows.
- **Where full menus came from:** 131 the restaurant's or brand's own site, 41 directories and 8 marketplaces. The other 12 have no prices and list no price source.

## Refusals

- **First plain request:** 21 of 225 distinct website addresses refused it (9.3%). Another 28 could not be reached at all; that is counted separately, because a dead domain is not a refusal.
- **At any point in the run:** 42 of the 183 distinct website domains refused at least one request, or had an ordering or login page that did. They cover 52 rows, and 28 of those still ended with a full menu.
- **All requests:** 170 of about 1,000 agent requests were refused, by 68 of the 286 domains tried.
- **Effect on the result:** 39 of the 49 open rows with no menu met at least one refusal, as did 16 of the 23 partial rows. These 55 rows are the ones worth retrying from a home connection. A refusal on a row does not prove that the site would have had the menu.

The 15 domains that refused most often. An agent stopped using a host after its first refusal, so the row counts understate how many rows each one would have blocked.

| Domain | Rows with a refusal | Requests refused / made by agents | Kind |
|---|---|---|---|
| restaurantji.com | 17 | 17 / 17 | bot check |
| restaurantguru.com | 16 | 12 / 19 (see note) | captcha page |
| doordash.com | 15 | 15 / 15 | bot check |
| menupix.com | 11 | 11 / 11 | bot check |
| ubereats.com | 9 | 9 / 9 | bot check |
| mapquest.com | 8 | 8 / 11 | bot check |
| menuweb.menu | 7 | 7 / 7 | bot check |
| toasttab.com | 7 | 7 / 7 | bot check |
| zmenu.com | 7 | 7 / 7 | bot check |
| sirved.com | 4 | 4 / 4 | bot check |
| mcdonalds.com | 4 | first requests only | 403 |
| order.online (DoorDash) | 3 | 3 / 3 | bot check |
| square.site | 3 | 3 / 4 | bot check |
| upliftcoffeeshop.com | 3 | first requests only | bot check |
| travelks.com | 2 | 2 / 2 | 403 |

Three other domains also had 2 rows. Early restaurantguru.com captcha pages were not detected automatically and were added by hand, so its request count is low.

Toast, DoorDash, Uber Eats and Square stores refused almost every time. That is the clearest cost of running from the cloud, and it hits independents hardest. allmenus.com, SinglePlatform, Menufy, SpotOn, Clover, EatStreet, Grubhub and FoodBoss answered.

## Spot checks

Ten full menus were picked at random by script, fetched again from their `sourceUrl` and compared by name and price. All ten match and none was downgraded.

| Restaurant | Names found | Prices found | Note |
|---|---|---|---|
| Los Guapos | 185 / 185 | 181 / 181 | |
| Fresh Cut Smoothies | 18 / 18 | 18 / 18 | |
| The Salty Iguana | 62 / 62 | 62 / 62 | The page's 9 extra toppings were left out correctly |
| Gaia Sushi | 238 / 238 | 237 / 237 | |
| Dempsey's | 36 / 36 | 36 / 36 | |
| 7 Brew | 64 / 64 | none listed | Compared by eye with the menu picture saved from the page |
| Chili's | 97 / 97 | none listed | Some items sit behind "View more" and may be missing |
| TEN Restaurant | 53 / 53 | 53 / 53 | `sourceUrl` is the dinner page; the rest is on the brunch, lunch and dessert pages saved during the run |
| Toppers Pizza | 73 / 73 | none listed | Two wing flavors appear in the site's data but not in the page text |
| El Potro | 110 / 110 | 110 / 110 | |

These checks show that the files match their sources. They do not show that a source is current.

## Corrections made in review

- **Removed because a rule was broken.** Three rows used data fetched after the same host had already refused:
  - Lawrence Beer Company (Bob Billings Pkwy): 27 dishes removed, now `none`.
  - 1900 Barker: 5 dishes removed, now `none`.
  - Global Cafe: 45 dishes removed, mostly drinks. Its food menu was fetched before the refusal and stays.
- **Removed because identity was not confirmed.** Terrebonne: the listing's address is on a different street, now `none`.
- **Downgraded to partial.** Z's Divine Espresso (31st Street) lists categories only, and Betty Rae's lists flavors only.
- **Closed confidence lowered.** Wahlburgers, t.Loft, Formosa Bakery and Slice of History had no direct second source.

## What broke

- **Network policy.** The cloud environment first blocked every restaurant site. The run waited until its setting was changed to unrestricted.
- **No plain `http://`.** The container only reaches `https://`, so 15 older websites looked dead on the first pass. They were retried over https and 5 loaded.
- **429 handling.** The tools first treated "too many requests" as a warning, not a refusal. This caused the removals above and one more request after a 429, to bullwinklesbar.com, whose data was not used. Fixed during the run.
- **Other rule slips.**
  - One site that answered a plain 403 (tropicalsmoothiecafe.com) got two browser loads instead of one. The saved menu came from a different page.
  - starbucksnearme.net got one more request after a bot check, and refused it.
  - Two Starbucks pages loaded Google map files inside the browser before those hosts were blocked. No Google page was opened or used.
- **Missed refusals.** The tools missed some block pages (restaurantguru, Postmates, the Chick-fil-A login). Agents added these by hand, so a few others may be missing.
- **Searches.** 148 of the 150 allowed were used. Rows left with `"deferred": "search-limit"` did not get all their searches: JB's Cali-Fusion, Pretzelly, West Coast Saloon, Replay Lounge, 1900 Barker, It's Brothers and Pita Pit.
- **Per-row times.** Branches of one brand were often saved together, so 31 rows show 0 seconds and their time sits on a sibling row. The average is sound; single rows are not. The run was also paused for about 4.5 hours, which is not counted.
- **Hijacked domains.** The listed websites of Aimee's Coffeehouse, China House, Leeway Franks, Taqueria la Pasadita, Thai Diner and t.Loft now lead to unrelated or spam pages.

## Check before using any of this

- **Old menus:** McDonald's (4), Burger King (4, two of which reuse another branch's listing), Jimmy John's (3), Papa John's, IHOP, Baskin-Robbins, Encore Cafe, Little Saigon, Mortar & Pestle, Pyramid Pizza, Pizza Shuttle, Molcajete's (2023) and Angeles (2023).
- **May have closed or changed:** Hummus Republic, Elmo's, Aimee's, Little Saigon, Orange Leaf, and Wingstop at 2233 Louisiana (marked closed with low confidence; it may still be open).
- **National menus, not branch menus:** Starbucks, Scooter's, Dunkin', Sonic, Arby's, Dutch Bros, 7 Brew, Runza, Domino's and several others. `winningMethod` says so where it applies.
- **Seasonal:** Lucia's site only shows its December holiday menu.
- **Likely duplicate rows:** Raman Bowls and Ramen Bowls; the two Papa Keno's; Hookah Lounge and Aladdin Cafe.
