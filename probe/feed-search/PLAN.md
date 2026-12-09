# Feed search — plan (DRAFT, nothing built)

## What exists today
- **Web `/feed`** has a search box (`FeedSearchField` + `lib/feedFilters.ts`). It is a plain
  substring filter over posts *already loaded in the browser* — 30 per page, last 60 days.
  It matches caption, dish, restaurant, author, cuisine/tags, neighborhood, comments.
- **Problems:** (1) a post you haven't scrolled to, or older than 60 days, is unfindable;
  (2) results are in feed order, not best-match order — a comment that mentions "carbonara"
  ranks the same as a carbonara post; (3) no typo / nickname handling ("PB", "carbonera");
  (4) **phone feed has no search at all.**

## What you can search by
| Type | Example | Matches |
|---|---|---|
| Restaurant | "Lucha Libre" | restaurant name |
| Dish | "carbonara", "al pastor" | dish name on the post |
| Neighborhood | "North Park", "PB" | restaurant's neighborhood (+ SD nicknames) |
| Cuisine | "thai", "tacos" | cuisine + cuisine tags |
| Person | "Carson" | post author |
| Words | "spicy", "date night" | caption, then comments |

Mixed queries work: "tacos north park" = cuisine/dish AND neighborhood.

## Ranking — what shows up first
Each post gets a score from **where** the words matched, then a tiebreak.

**1. Match strength (biggest factor), top to bottom:**
1. Restaurant name — exact match (you searched for that place)
2. Dish name
3. Neighborhood
4. Cuisine / cuisine tags
5. Person
6. Caption
7. Comments only (weakest — shown last)

A post matching more of your words, or in stronger fields, beats one matching fewer.
"tacos north park": a taco dish in North Park > a Mexican spot in North Park > a
North Park post whose caption says "tacos".

**2. Tiebreak inside the same strength:**
- Has a photo > text-only
- Net upvotes (higher first)
- Newer first (gentle decay, not strict date order)
- If Nearby is on: closer first

## Suggestions as you type (phase 2)
Dropdown grouped by type. Order: the group with the closest match first; on a tie,
**Neighborhood > Restaurant > Dish > Cuisine > Person**. Tapping one sets a precise
chip (e.g. `📍 North Park`) instead of loose text, so "Park" doesn't also hit "Park Social".

## Phases
1. **Real search** — new server endpoint over *all* posts (posts never expire), the
   ranking above, results in the existing feed list. Ships on **phone and web**.
2. **Suggestions dropdown + chips** (neighborhood / restaurant / dish / person).
3. **Forgiving matching** — typo tolerance (Postgres trigram) + SD nicknames
   (PB, OB, Gaslamp, UTC, Hillcrest…) and plural/singular (taco/tacos).

## Out of scope
- Map tab search (Discover/map already has its own).
- Restaurants with zero posts — feed search returns posts; Discover covers restaurants.

## Open questions for Calvin
1. Neighborhood above or below Dish in ranking? (Plan: Dish above — "carbonara" is a
   sharper intent than an area.)
2. Should Friends tab search only friends' posts, or everything? (Plan: stays scoped
   to the tab you're on.)
3. OK to do phase 1 + 2 together, or ship 1 first?
