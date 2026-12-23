# Columbia, MO (University of Missouri) menu yield report

All 314 rows have exactly one result and every file parses. Nothing here has been loaded
into a database or the app. Collected December 23, 2026.

## Yield

| | Columbia | KU | Colorado |
|---|---|---|---|
| Full menus, % of all rows | 73.9% (232 of 314) | 68.3% | 64% |
| Full menus, % of open rows | 76.1% (232 of 305) | 72.7% | 74% |

A "full menu" is `full_with_prices` or `menu_no_prices`. "Open" means not marked closed.
55 of those 305 rows are not confirmed open, and 36 of the 55 count as full menus. Without
those 36, the figure is 62.4% of all rows (196 of 314).

| Result | Rows |
|---|---|
| Full, with prices | 136 (43.3% of all rows) |
| Full, prices missing (24 of these have some prices) | 96 |
| Partial | 19 |
| Open, no menu found | 54 |
| Closed (2 high confidence, 7 low) | 9 |

- Dishes: 23,822, of which 14,134 have a price.
- Time: 22 seconds per row on average, median 16 (recorded per row; excludes agent start-up).
- Full menus whose source is allmenus.com: 78 of 232 (34%), 47 of them with prices.
- Requests logged: 1,030. Web searches used: 114 of 150.

Closed: TGI Fridays and Geisha Sushi Bar (high); Wendy's on S 9th, Houlihan's, Just Love
Coffee Crossroads, Pizza Hut on Clark Ln, Gumby's (north), Denny's, Vida Coffee Co (low).

## Hosts that refused most

Counted as separate batches refused, from the refusal log.

- 3: square.site, doordash.com, toasttab.com
- 2: comomag.com, mapquest.com
- 1 each, tied with about 30 others: raisingcanes.com, tropicalsmoothiecafe.com,
  texasroadhouse.com, papajohns.com, dairyqueen.com, mcdonalds.com, jimmyjohns.com,
  crackerbarrel.com, pandaexpress.com, wafflehouse.com

A refusal ended the host for that batch, so low counts mean "asked rarely", not "mostly works".

## Spot checks

10 full menus with prices were picked at random and compared with the saved copy of their
source page: MedMex, El Maguey, Le Bao, La Terraza, China Garden, U Knead Sweets, Shawarma
Star, Culver's (n1188497772), Subway (w556379701), Twain. Every dish name was on the page and
every listed price was next to it. No corrections were needed. Notes:

- The check used the saved pages, not a second visit. It shows the copy is faithful, not that
  the source is current.
- The sample was drawn before batch 31 finished. The same comparison was run on batch 31's six
  full priced menus and found no wrong names or prices.
- La Terraza has two dishes with no price (Oyster on the Half Shell, Nachos).
- U Knead and Twain list the smallest size's price where the page gives several.

## What broke

- The run was stopped partway and resumed the next day.
- Little Caesars was skipped at first because of a false bot-check alarm. Both stores were redone.
- All 7 Subway rows first had wrong sections and no wraps; they were rebuilt from saved pages.
- Prices from another store's default menu were removed (Cheddar's, Wingstop, Lee's and others).
- The refusal detector missed some bot checks. MapQuest's empty 202 page and the "One moment,
  please..." page (Room 38, Bandana's) were not recognised at first, so 3 more Room 38 files
  and 1 more Bandana's page were requested after a refusal. None of that data was used.
- One agent (batch 09) built its own call to a store-locator API, which the rules forbid. It
  was refused (401) and not used.
- Two batches asked for pages that turned out to be same-named places in other states; not used.

## Check before use

1. **Open status, 55 rows (36 count as full menus).** The brand locator refused, would not
   load, showed no Columbia store or was not checked. Includes 7 Starbucks, 4 Scooter's,
   3 Andy's, 2 McDonald's, 2 Jersey Mike's, 2 Papa John's, 2 Firehouse, 2 Dairy Queen, Hooters,
   Wingstop, Cheddar's, Champs, D.P. Dough, Burger King, Olive Garden, LongHorn, Texas
   Roadhouse, Bob Evans, Panda Express, Cracker Barrel. The reason is in each row's
   `note` or `identity.evidence` (the wording varies). Likely closed but unproven: Carlito's Cabo, Szechuan House, El Fogon
   Veracruzano. A final check confirmed 7 branches on their brand sites: Golden Corral,
   Hawaiian Bros, Imo's, Slim Chickens, Lee's and both Little Caesars.
2. **allmenus prices (47 rows) may be years old.** The page does not say when it was updated.
3. **Shared menus.** Several branches reuse one listing: Jimmy John's (5), McDonald's (3),
   Culver's (3), and two each of Taco Bell, Jersey Mike's, Las Margaritas and Pancheros.
4. **Old or odd sources.** Perche Creek Cafe's menu images are from 2011. Sycamore's drink
   pages look old. Ocha's own site carries injected casino spam. Chinese Wok Express's fried
   rice sizes look swapped at the source. G&D Pizzaria's delivery page footer says 2021.
5. **National prices** may differ locally: Wendy's, Panera, Abelardo's, Champs.
6. **Campus dining** was empty over winter break: Plaza 900, Wheatstone Bistro, Pizza & MO,
   Savor Kitchen, The MARK, The Restaurants at Southwest, Potential Energy, Mort's, Bookmark Cafe. Try again
   after January 11, 2027.
7. **Worth trying from a home connection:** El Fogon (menu on Canva),
   PaPPo's, Hokkaido, The Grind, Big Mama's, Tony's, Raising Cane's, Cicis, Tropical Smoothie.
