# Columbia, MO (University of Missouri) menu yield: interim report

**Not final.** 304 of 314 rows have a result. Batch 31 (10 rows) was never run, and
62 rows still need a check that the place is open. Nothing here has been loaded into a
database or the app.

Missing rows: Bookmark Cafe, Eleven Eleven, G & D Steak House, G&D Pizzaria, HuHot,
Penn Station, Taste Place, Tropical Liqueurs, Tropical Liquor, VooDoo Shaved Ice.

## Yield

| | Columbia so far | KU | Colorado |
|---|---|---|---|
| Full menus, % of all rows | 73.0% (222 of 304) | 68.3% | 64% |
| Full menus, % of open rows | 75.3% (222 of 295) | 72.7% | 74% |

If all 10 missing rows came back empty, the all-rows figure would be 70.7% (222 of 314).
A "full menu" is `full_with_prices` or `menu_no_prices`.

| Result | Rows |
|---|---|
| Full, with prices | 130 |
| Full, prices missing (24 of these have some prices) | 92 |
| Partial | 18 |
| Open, no menu found | 55 |
| Closed (2 high confidence, 7 low) | 9 |
| No result yet | 10 |

- Dishes: 23,106, of which 13,592 have a price.
- Time: 21 seconds per row on average, median 15 (recorded per row; excludes agent start-up).
- Full menus whose source is allmenus.com: 78 of 222 (35%), 47 of them with prices.
- Requests logged: 960. Web searches used: 110 of 150.

Closed: TGI Fridays and Geisha Sushi Bar (high); Wendy's on S 9th, Houlihan's, Just Love
Coffee Crossroads, Pizza Hut on Clark Ln, Gumby's (north), Denny's, Vida Coffee Co (low).

## Hosts that refused most

Counted as separate batches refused, from the refusal log.

- 3: square.site, doordash.com, toasttab.com
- 2: raisingcanes.com, comomag.com, mapquest.com
- 1 each, tied with many others: glennscafe.com, hokkaidoramencolumbia.com, dairyqueen.com,
  irenesbbq.com, kinkaothai.com, mcdonalds.com, jimmyjohns.com, carterscoffeebar.com,
  flatbranch.com

A refusal ended the host for that batch, so low counts mean "asked rarely", not "mostly works".

## Spot checks

10 full menus with prices were picked at random and compared with the saved copy of their
source page: MedMex, El Maguey, Le Bao, La Terraza, China Garden, U Knead Sweets, Shawarma
Star, Culver's (n1188497772), Subway (w556379701), Twain. Every dish name was on the page and
every listed price was next to it. No corrections were needed. Notes:

- The check used the saved pages, not a second visit. It shows the copy is faithful, not that
  the source is current.
- La Terraza has two dishes with no price (Oyster on the Half Shell, Nachos).
- U Knead and Twain list the smallest size's price where the page gives several.

## What broke

- The run was stopped partway and resumed the next day. The last batch and the open-status
  check were then blocked by the session's permission check.
- All 7 Subway rows first had wrong sections and no wraps; they were rebuilt from saved pages.
- Prices from another store's default menu were removed (Cheddar's, Wingstop, Lee's and others).
- The refusal detector missed some bot checks. MapQuest's empty 202 page and the "One moment,
  please..." page (Room 38, Bandana's) were not recognised at first, so 3 more Room 38 files
  and 1 more Bandana's page were requested after a refusal. None of that data was used.
- One agent (batch 09) built its own call to a store-locator API, which the rules forbid. It
  was refused (401) and not used.
- Two batches asked for pages that turned out to be same-named places in other states; not used.

## Check before use

1. **Open status, 62 rows.** The brand locator refused, would not load or was not checked.
   Includes 7 Starbucks, 4 Scooter's, 3 Andy's, 2 McDonald's, 2 Jersey Mike's, 2 Papa John's,
   2 Firehouse, 2 Little Caesars, 2 Dairy Queen, Hooters, Wingstop, Golden Corral, Hawaiian
   Bros, Cheddar's, Imo's, Slim Chickens, Champs, Burger King, Olive Garden, LongHorn, Texas
   Roadhouse, Bob Evans, Panda Express. Likely closed but unproven: Carlito's Cabo, Szechuan
   House, El Fogon Veracruzano. Some of these count as full menus above.
2. **allmenus prices (47 rows) may be years old.** The page does not say when it was updated.
3. **Shared menus.** Several branches reuse one listing: Jimmy John's (5), McDonald's (3),
   Culver's (3), and two each of Taco Bell, Jersey Mike's, Las Margaritas and Pancheros.
4. **Old or odd sources.** Perche Creek Cafe's menu images are from 2011. Sycamore's drink
   pages look old. Ocha's own site carries injected casino spam. Chinese Wok Express's fried
   rice sizes look swapped at the source.
5. **National prices** may differ locally: Wendy's, Panera, Abelardo's, Champs.
6. **Campus dining** was empty over winter break: Plaza 900, Wheatstone Bistro, Pizza & MO,
   Savor Kitchen, The MARK, The Restaurants at Southwest, Potential Energy, Mort's. Try again
   after January 11, 2027.
7. **Worth trying from a home connection:** Little Caesars, El Fogon (menu on Canva),
   PaPPo's, Hokkaido, The Grind, Big Mama's, Tony's, Raising Cane's, Cicis, Tropical Smoothie.
