# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Always check the galaxy first (Calvin, 2026-12-22)

The "PlateMaps galaxy web" artifact (slug `bb31f10d-7950-4f4c-a0f5-04978ca397c2`)
is the PlateMaps knowledge graph. This applies to every PlateMaps task, design
and code included, not only marketing or data questions.

1. **Before starting:** read its database with `mcp__claude-artifacts__db_list`,
   collections `know` (dated facts and Calvin's standing decisions) and `todos`.
   For post ideas or restaurant outreach, read `ideas` or `leads` too. For the
   state of an area, read `window.GWDATA` in its `index.html`.
2. **Check the plan against it.** If they conflict, say so. What Calvin says now
   wins over an older fact.
3. **After a decision or a real change:** add or update a `know` fact in the same
   session: `{star: "area/cluster/star", t, d: "YYYY-MM-DD", src, links}`. Say
   plainly whether it is live, committed or only local, and correct it when that
   changes. Mark a finished `todos` item done.
4. If the galaxy cannot be reached, say so rather than skipping it quietly.
5. Invited guests can open it, so never write passwords, keys or private details
   about people there.

**Step 3 is enforced, not optional.** A hook in `~/.claude/settings.json`
(`~/.claude/hooks/platemaps-galaxy.mjs`, on Calvin's Mac) records every PlateMaps
file change, commit and push, in all the `platemaps*` folders, and stops a session
from finishing until the galaxy has been written to since the last change. So
write the fact last, after the final edit. If it blocks you, record the real
change; never write filler to get past it, and never edit or switch off the hook
unless Calvin asks.

## Running the menu extraction pipeline

**Start with `probe/RESUME.md`** (~2K tokens) on any fresh or compacted session, and
`npm run db:stats` for the corpus numbers. Only then, if a section is needed,
grep the docs below by their section header and read that section alone.
Reading RUNBOOK + STATE + CONTEXT + TRIAGE whole cost 65K-450K tokens per
resume; see `probe/TOKEN-PLAN.md`.

If the task is extracting restaurant menus, **read `probe/RUNBOOK.md` and
`probe/STATE.md` first.** They are written to be self-contained — a fresh
session needs no prior conversation.

- **`probe/RUNBOOK.md`** — how to run the pipeline. The rolling-agent loop,
  screening and loading, salvaging and resuming dead agents, reading agent
  reports for judgement errors, batch cutting, the agent brief, and the standing
  constraints (never commit, never run a Google or Yelp script). Every rule in
  it was learned by getting it wrong.
- **`probe/STATE.md`** — current coverage, what the remaining queue is made of,
  the browser-only backlog, open items needing Calvin.
- **`probe/PLAYBOOK.md`** — what extraction AGENTS read. ~475 lines. Give them
  this, never `FINDINGS.md`.
- **`probe/FINDINGS.md`** — the archive, ~35,000 tokens. Grep it for a specific
  restaurant or platform; **never read it whole and never tell an agent to.**

## Documentation hierarchy

Four docs, each authoritative over a different thing. Read the relevant one before changing that area:

- **AGENTS.md** — the Next.js warning and the binding short-form design rules. Imported above, so it is always in context.
- **DESIGN.md** — the full design system: the three-voice type split, color tokens, shape, the three ranks of controls, map styling. Authoritative for anything visual.
- **PRODUCT.md** — users, positioning, capabilities, product principles. Authoritative for *what to build and what not to invent*. Its "Aesthetic Direction" section predates DESIGN.md and describes a terminal/utilitarian look that was not adopted — **DESIGN.md wins on visuals**.
- **README.md** — untouched `create-next-app` boilerplate. Ignore it.

## Commands

```bash
npm run dev          # dev server on :3000
npm run build        # production build
npm run lint         # eslint over the repo
npm run logo:build   # resize every logo raster from public/logo-source.webp
```

**The brand mark is supplied artwork and must never be redrawn.**
`public/logo-source.webp` is the file Carson provided; `logo:build` only crops
its flat border and resizes — every PNG, `src/app/favicon.ico` and the iOS app
icon come out of it. There used to be a hand-drawn `public/logo-mark.svg` that
these were rendered from, and every pass at making it "match the reference"
shipped a logo that was not the real one. It is deleted. If the mark changes,
replace the source file and re-run; do not trace it, do not edit a raster by
hand. `BrandMark.tsx` lists what gets written where.

There is **no test framework** in this project — no vitest/jest/playwright, no test files, no `npm test`. Do not tell the user to run tests. Verify changes with:

```bash
npx tsc --noEmit     # typecheck (no npm script for this)
npx eslint src/app/friends/page.tsx    # lint one file or directory
```

`tsconfig.json` includes `**/*.tsx` and excludes only `node_modules`, so `tsc` covers `archive/` and `scripts/` too, not just `src/`.

Also note `npm run lint` walks `.claude/skills/**`, which is vendored and throws thousands of warnings. **`npx eslint src` is the signal.**

### Verifying UI in the browser

The dev server usually already runs on :3000. Attach to it with `preview_start {url: "http://localhost:3000"}` rather than starting a second one.

**Never tell the user the browser is unavailable, and never ask them to display a pane.** Two browsers are wired up and at least one always works:

- **In-app pane** (`mcp__Claude_Browser__*`) — use for DOM and logic checks: `read_page` for structure, `get_page_text` for copy, `javascript_tool` for computed styles, geometry and class names. Its `screenshot` fails with "not compositing frames" and retrying does not help.
- **Claude in Chrome** (`mcp__claude-in-chrome__*`) — the real Chrome. **Screenshots work here.** Tools are deferred; load them with ToolSearch, then `tabs_context_mcp` → `tabs_create_mcp` → `navigate` → `screenshot`, batched with `browser_batch`.

Create your own tab in Chrome rather than reusing the existing one — it is usually a tab the user is actively clicking around in, and it will navigate out from under you mid-capture.

**Actually look at a screenshot before calling a UI change done.** Verifying only through the accessibility tree hid a visible problem here (every "Any …" row rendering as selected at once).

Two traps when verifying this way, both of which have produced wrong conclusions here:

- **`transition-colors` is everywhere in this UI.** While the pane isn't compositing, transitions freeze part-way, so `getComputedStyle().color` returns arbitrary intermediate values — identical elements will report different colours. Assert against **class names**, not computed colours.
- **Element refs from `read_page` can be stale or off-screen**, so a click lands nowhere. Either resize the viewport tall enough to fit the rail (`1280x1400`) or drive the element with `javascript_tool` and `.click()`.

### Database and data scripts

Every script needing credentials reads `.env.local` via `node --env-file`. `DATABASE_URL` (Neon) and `YELP_API_KEY` live there.

```bash
npm run db:migrate         # idempotent DDL — safe to re-run
npm run db:seed            # demo users, plates and restaurant reviews
npm run restaurants:import # load src/data/{restaurants,dishes}.ts into Postgres
npm run ratings:blend      # recompute blended ratings into src/data/restaurants.ts
npm run aspects:preview    # run the aspect-score model against scenarios; touches no DB
```

`restaurants:import` is what makes a data refresh visible to the app — the fetch scripts only rewrite the seed files. It upserts restaurants by id, never deletes a restaurant, and supports `--dry`. Run it after `fetch-restaurants.mjs` or `ratings:blend`.

**It does not write dishes, and that is deliberate.** `src/data/dishes.ts` is placeholder data by its own header — 125 invented dishes across 19 restaurants — while the table holds ~24,800 dishes extracted from real menu pages by `npm run menus:load` from the reviewed JSON in `menus/`. The import used to replace the second with the first, destroying 665 real dishes and putting fabricated menus on live restaurant pages. Dishes are now opt-in behind `--with-dishes`, which still refuses to shrink a menu without `--force`. **Menus come from `menus:load`.** Neither flag has a legitimate use today.

`scripts/migrate.mjs` is a flat array of `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ... IF NOT EXISTS` statements run in order — add to the end, never edit an existing one.

`scripts/seed-demo.mjs` deletes and recreates the `@demo.platemaps.app` users on every run; posts cascade from the user row, so that DELETE is the whole cleanup. It is the only way to remove seeded content:

```bash
psql $DATABASE_URL -c "DELETE FROM users WHERE email LIKE '%@demo.platemaps.app'"
```

The remaining scripts regenerate `src/data/` from external APIs and are **not** part of a normal build — they cost money or quota. `fetch-menus.mjs` bills the Anthropic API per token (not covered by a Claude subscription); run it with `--limit` first. Most support `--dry`.

## Security invariants (Stage 3, 2026-09-15)

- **Sign-in was mandatory everywhere (2026-09-17), and `OPEN_BROWSING` in `src/lib/signInGate.ts` currently relaxes it (2026-10-24):** browsing is public, and `/api/*` is not gated by the proxy at all, so every route must call `getCurrentUser()` itself. With the flag off, `src/proxy.ts` redirects any request without a `platemap_session` cookie to `/account?next=` (or `/m/account?next=` under `/m`) and answers 401 on `/api/*`; the public-path list lives only in `src/lib/signInGate.ts`; `RequireSignIn.tsx` is the client backstop for a stale cookie. The proxy checks cookie presence only — every route still calls `getCurrentUser()`.
- `npm run security:check` (`scripts/check-security.mjs`) runs automatically as `prebuild`, so a regression fails the Vercel deploy — it is not optional CI decoration.
- A new mutating API route (`POST`/`PUT`/`PATCH`/`DELETE` in `src/app/api/**/route.ts`) must call `limitOrReject` — copy an existing route, e.g. `src/app/api/reports/route.ts`.
- Every `req.json()` must be wrapped in `try`/`catch` or chained with `.catch(` — an unguarded parse 500s on bad input.
- Never add a wildcard hostname (`"**"`/`"*"`) to `images.remotePatterns` in `next.config.ts` — that reopened the `/_next/image` SSRF that was finding #6.
- Security response headers (HSTS, CSP, `X-Frame-Options`, etc.) live in `next.config.ts`'s `headers()`; don't duplicate them elsewhere.
- `npm run security:verify` (`probe/verify-stage3.sh`) runs curl checks against a local `next start -p 3000` — set `PRIVATE_POST_ID` first.
- Findings and history: `probe/SECURITY-FINDINGS.md` and `probe/RESUME.md`.
- **`src/proxy.ts` refuses cross-site writes to `/api/*`** (`isCrossSiteRequest`) ahead of everything else. `SameSite=Lax` is the first line; this is the second.
- **`limitOrReject` is two statements on purpose:** insert, then count. Counting first, or both in one CTE, lets a burst of simultaneous requests all read the same total and pass. Login also counts every attempt before bcrypt, because its failure throttle only learns about a guess afterwards.
- **`GET /api/posts` has two bounded reads, `?mine=1` and `?restaurant=<id>`, and never a bare "every post".** `/api/restaurants/dishes` requires `ids`.
- **A post or avatar may only carry the caller's own upload** (`storedPhotoOwner`), and uploads are checked by their bytes (`looksLikeJpeg`), not their declared type.
- **Points a post earned die with it** (`reversePostPoints`), the publish award stops at `MAX_PAID_POSTS_PER_DAY`, and a post pays once per commenter. Sock-puppet accounts are still possible, because signup does not require a verified email.
- **The CSP is enforced** in `next.config.ts`, with `'unsafe-inline'` for scripts because Next's static pages need it. Nonces would cost the CDN-cached shells. It stops loading outside scripts and sending data off-origin, not an injected inline script, so escaping user text stays the real defence.
- **Find friends from contacts ships off.** `CONTACTS_MATCH_ENABLED=1` turns it on (`src/lib/contactsConfig.ts`); the phone half also needs `CONTACT_HMAC_PEPPER` and the four `TWILIO_*` values. Unset, `/api/contacts/match` and `/api/account/phone/*` answer 404 `code: "unavailable"` and do nothing, and the account JSON carries no `contactsAvailable` / `phoneVerifyAvailable` flag — every contacts screen draws only from those flags.
- **Uploaded contacts are compared in memory and never kept.** In `/api/contacts/match` the uploaded emails and phone numbers are never written to a table, never passed to the database as query parameters (`matchContacts` in `lib/db.ts` reads the findable accounts and compares in the function), and never logged — including inside `catch` blocks, where a caught error can carry the text that failed to parse. Log a fixed string or nothing. Do not turn the comparison into `= ANY(uploaded list)`.
- **`/api/contacts/match` and the phone-code routes use the array form of `limitOrReject` with `{ failClosed: true }` and key on `clientIpBucket`**, not `clientIp`. The array form looks at every limit before recording anything, so a refused request costs nothing, then still inserts and re-counts. A counter that cannot be read is a 503 there, because the limit is the only thing between a stranger and "which of these addresses are members" or a bill for text messages. The single-object form is unchanged and still fails open for every other route.
- **"Find me from contacts" is the fourth privacy switch**, enforced in `matchContacts` like the other three are in their queries. It defaults to off and is only ever written by `updatePrivacySettings` acting on a value the person sent (Turn on, No thanks, or the Settings control). Nothing may switch it on as a side effect, and the three `contacts_choice_*` timestamps are never set back to NULL.
- **A phone number is never stored or logged**: only `'v1:' + HMAC-SHA256(number, CONTACT_HMAC_PEPPER)` and its last four digits. Limiter keys use the hash. The hash never leaves `lib/db.ts` on a `User`, and never goes to the client.
- **Once contacts permission is granted in the app, any script running on the site inside the WebView can read the address book** through the native plugin. So never loosen the CSP, and keep escaping user text. Nothing may call the plugin's `createContact` / `deleteContact` / `pickContact`.
- **Only the contacts sheet's Continue button may call `readDeviceContacts` or `requestContactsAccess`** (`src/lib/contactsClient.ts`). The plugin shows the iOS permission prompt by itself the first time either runs, and that prompt must never appear before our own explanation.

## Cost guard (2026-12-21)

Every call that bills us (Anthropic, Resend, Twilio, Blob) must go through `spendOk(service)` in `src/lib/spendGuard.ts`, which counts it app-wide and trips a 12-hour breaker (plus an alert email) on an abnormal hour or day. A new paid call without it is a bug. Provider-side caps and the click list are in `probe/COST-GUARD.md`; `npm run spend:status` / `spend:reset <service>`.

## Architecture

### Postgres is the source of truth; `src/data/` is seed input

- **Neon Postgres** — everything: restaurants and dishes, plus everything users produce (accounts, sessions, posts, upvotes, hearts, saves, comments, friendships, point events, aspect votes).
- **`src/data/restaurants.ts` and `src/data/dishes.ts`** — generated by `scripts/fetch-*.mjs` from Yelp and real menu pages, then loaded into Postgres by `npm run restaurants:import`. **Nothing under `src/` imports these arrays**, only their types. Re-importing them is how a data refresh reaches the app.
- **`src/data/regions.ts`, `priceBands.ts`, `mapComments.ts`, `reviewScales.ts`** — still static, still imported. These are bounded, hand-authored vocabularies (map zones, band thresholds, seed bubbles), not corpora that grow with the city.

Restaurants used to be a static array imported straight into components. That could not scale past the 36 it shipped with: the home page was a client component, so the whole array was downloaded by every visitor. `getRestaurants()` in `lib/db.ts` replaced it, `/` became a server component, and the client surfaces that genuinely need the list read `/api/restaurants` and `/api/restaurants/dishes`.

### Discover is a server-side query

`src/lib/discover.ts` owns it. The URL is the query, `/` is dynamic, and the browser receives one page of results (`PAGE_SIZE = 24`) plus facet counts — so page weight is flat in the size of the table. Measured: ~138 KB unfiltered, ~53 KB for `?cuisine=Pizza`, where the old client-side version cost ~4 KB per restaurant in the corpus regardless of what was being asked for.

Three things follow from that, and each has a comment where it lives:

- **The predicate stays TypeScript, not SQL.** `matchesFilters` runs server-side now — the same function the grid used to call. Porting it to SQL would mean two implementations of "open now" (which parses `Closes 2am` against Los Angeles time including the small-hours wraparound) and of the aspect-score damping, and the first drift would make the rail print counts that no longer describe the grid. The corpus is scanned in memory behind a 60s cache. That is linear in the table, just linear somewhere with a CPU rather than over a phone's network; `getDiscoverPage` is the seam to replace with SQL when the scan is the bottleneck.
- **Coordinates never go in the URL.** "Nearby" puts only its intent there (`nearby=1`); the position goes to `POST /api/restaurants/discover`. A query string is shared, logged and kept in history.
- **Filter changes are navigations**, spent through a `useTransition` so the previous grid dims rather than blanks. That round trip is the price of the above.

`src/lib/geo.ts` exists because of this: `milesBetween` used to live in `lib/nearby.ts` beside `useNearby`, and the server cannot import a module that calls `useState`.

### Menus cost money, and there are two ways to get them

There is no menu API anywhere, so a menu costs a billed Opus call with up to six web searches and six page fetches behind it. **Not covered by a Claude subscription.** Everything below exists to stop paying for the same menu twice.

- **`scripts/fetch-menus.mjs`** — the batch path. Targets only restaurants with no menu (`--refetch` to override), merges into `dishes.ts` rather than replacing it, and reports cost *per restaurant* plus a projection for the rest of the corpus. Always start with `--limit 5 --dry`.
- **`src/lib/menuLookup.ts` + `POST /api/restaurants/[id]/menu`** — the on-demand path, and the one that scales. A signed-in visitor looking at a restaurant with no menu can ask for it; cost then tracks demand instead of pre-buying hundreds of menus that start going stale on arrival.

Four guards, and none of them are optional: once per restaurant (the `menu_lookups` primary key — the row records that money was *spent*, separately from `dishes` which records what came *back*), signed-in only, a rolling daily ceiling (`DAILY_LOOKUP_LIMIT`), and no key means the button is never offered. `menu_lookups.status` distinguishes `found` / `not_found` / `error` because they deserve different retry rules; only `error` is worth retrying.

### Other things easy to get wrong here

`posts.restaurant_id` is a soft reference, not a foreign key — `fetch-restaurants.mjs` rewrites the id space wholesale, and an FK would turn a data refresh into a cascade through everyone's reviews.

**Restaurant identity is `sourceKey`, and `src/lib/sourceKey.ts` owns it.** The format is `<source>:<id>` — `yelp:tacos-el-gordo-chula-vista`, `osm:node/123`, `google:ChIJ…`. It replaced the bare Yelp alias when Yelp's free tier ended and restaurants started arriving from OpenStreetMap, which has no alias to parse. Three places must agree or the corpus grows duplicates: **both** serializers that rewrite `src/data/restaurants.ts` (`fetch-restaurants.mjs` and `blend-ratings.mjs` each write the array from scratch, so a field one of them doesn't know about vanishes on the next run), and the partial unique index `idx_restaurants_source_key`. `sourceKeyFor()` falls back to deriving the key from `yelpUrl`, so a row that loses the field degrades to the old behaviour instead of becoming unmatchable — treat its `null` as "refuse to merge", never as "no match found".

**`fetch-restaurants.mjs` merges, it does not replace.** A known business keeps its `id` and its position and a re-run cannot renumber the corpus — ids used to be array positions, which silently repointed every `posts.restaurant_id` on each run and made growing the corpus unsafe. A restaurant the search doesn't return is kept, never dropped; Yelp search is a ranked sample, not an enumeration. Flags: `--per-area`, `--min-reviews`, `--min-rating`, `--max-calls` (stops cleanly), `--no-hours`, `--hours-only` (search-free backfill of missing closing times, resumable).

**The feeds show a rolling window; the ratings show everything.** `FEED_WINDOW_DAYS` in `src/lib/feedWindow.ts` is read by exactly two queries — `getDiscoverFeed` and `getFriendsFeed` — and it is a filter on the read, never a delete. A post older than the window leaves the feeds and keeps everything else: it still counts toward `plateScore` and the category tallies, still appears in Saved, in your own activity, and in a restaurant's comments (all of which go through `getPosts`, which is deliberately unwindowed). Feed freshness and rating history are separate questions and must not be collapsed into one. Change the number in that module, not in the queries.

**"Open now" is weaker than it looks, and worse at scale.** `openStateFor` knows only a *closing* time, so anything that hasn't closed yet reads as open — at 8am a place that opens at 5pm is "Open til 10pm". On top of that, a restaurant with no closing time at all resolves to `unknown`, which the filter passes rather than hides. Fixing it properly needs opening times, which Yelp's detail endpoint returns (`start` alongside `end`) but nothing here stores yet.

`restaurants.price_band` and `restaurants.sort_order` are written by the import, not derived per request. The band was a full scan of the dish table on every read; `sort_order` exists because `id` is TEXT and ordering by it puts "10" before "2", which visibly reshuffles the grid.

`RestaurantView` is a narrowed projection of `Restaurant`, and the narrowing is load-bearing: those rows go to client components, so every field is downloaded once per restaurant. `Restaurant` carries eight more that nothing on the grid renders. The detail page still gets the full row.

### `src/lib/db.ts` is the only database module

It imports the Neon client at module scope, which makes it **server-only**. Client components that need a row shape declare a local mirror type with a comment pointing back at the original (`src/app/friends/page.tsx` has two) rather than importing from `db.ts` — importing it into a client component pulls the driver into the browser bundle.

Auth is a session cookie (`platemap_session`) → `sessions` table → user. `getCurrentUser()` in `src/lib/session.ts` is how every API route resolves the caller; passwords are bcrypt.

### Invariants that are easy to break

These are enforced by convention and long comments rather than by types. Read the surrounding comment before touching any of them.

- **Upvotes are public, hearts are private.** `getDiscoverFeed` must never join `post_hearts`. `hydratePosts` reads hearts only as "did *this viewer* heart it", never the list. Exactly two functions materialize a full heart list and both are author-only: `getHeartsForAuthor` (explicit check, throws) and `getActivityForAuthor` (scoped by construction — its `mine` CTE is the only source of post ids). Its route, `/api/account/activity`, takes no `userId` and must never grow one. Any third one must be author-only too. **Upvoters are public (since 2026-11-26), downvoters are never named.** Tapping the vote number in the plate sheet opens "Upvoted by" (`UpvotersSheet` → `/api/posts/[id]/upvoters` → `getPostUpvoters`), which answers anyone, signed out included, and hides people on either side of a block. The upvote branch of `getActivityForAuthor` joins `users` so the notification center can say "Carson and 3 others upvoted your …". Before that date upvoters were anonymous even to the author; that was reversed on purpose.
- **The category model has two invariants, and `npm run aspects:preview` asserts both.** (1) The five category ratings average to the restaurant's **sourced** rating exactly — they are a breakdown of it, not five opinions near it. (2) A category with **no votes is never above** that rating, and is strictly below it whenever anything was praised — silence is not evidence of quality. Getting both required leaving `net` unweighted and moving `FAULT_WEIGHT` onto the centred deviations, then rescaling the positive side to restore the balance; weighting inside `net` drags `mean(net)` negative and lifts the unvoted categories. Don't reorder those steps. The preview script exits non-zero if either invariant breaks, so run it after any change to `src/lib/aspectScores.ts`.
- **Categories need `MIN_REVIEWS` (3) before they get ratings at all**, and `MAX_REACH` (0.85) stops the top one landing on a flat 5.00. Both exist because of observed failures: five reviews produced a 5.00 off two votes, and at 1.0 reach the ceiling was being hit on most restaurants and then compressing the whole row behind it. The floor was 12 until 2026-10-27, when Calvin lowered it because no restaurant had cleared it (the most-reviewed had 5) and the ratings showed nowhere; raise it again as review counts grow. Below the floor `RestaurantAspects` shows the vote counts with a dash where the rating goes — `aspectScores` still returns real `praised`/`faulted`/`net`/`unremarked` there, and zeroing them hides the whole block.
- **Category scores display out of 5, not as a percent.** `aspectScores` computes on 0-100 — that is the scale of its anchor (the plate score) and of `ASPECT_STRONG_SCORE`, and what `npm run aspects:preview` tunes against — and `aspectOutOfFive` in `lib/ratingDisplay.ts` is the single place it becomes `4.4/5` for display. Don't rescale the model to fix a display question; both surfaces that show a category (the restaurant page block, the Discover card highlight) go through that helper.
- **The category chips never include Food.** `BEST_AT` in `src/data/reviewScales.ts` measures only what the plates can't say — Ambiance, Service, Menu variety, Drinks, Value — because the plate score already *is* the restaurant's food rating. Food was retired into `RETIRED_BEST_AT`, which is the repo's standing mechanism for this: a retired chip stays unpickable in the composer, unwritable through `/api/posts`, and absent from both the category scores and Discover's "Rated well for" facet, while old posts still render `Best at food` via `vibeChip`. Its existing votes stop counting, which is the intent. Don't add a food-shaped category back under another name.
- **There is one rating scale: a 0–100 percent about one plate.** Every rated post is `rating_kind = 'dish'`, and `/api/posts` refuses to write anything else. A restaurant's own number is never entered by anyone — it is derived from its plates by `src/lib/plateScore.ts`, which weights each plate by how many ratings it has and returns a **null percent** below its floor (3 rated dishes, 8 total ratings) rather than a confident number off two ratings. Aspect tallies and plate scores both read `'dish'` rows.
  `rating_kind` still exists because rows written before the 1–5 star restaurant review was retired carry `'restaurant'`, and those are **read** so an old post still renders as the stars it was entered as — `FoodPostCard`, `bubbleRating` in `/feed`, and `StarRating` are that read path. Never convert them: 4/5 and 80% answer different questions, and coercing one into the other would put a 4% plate into the average every restaurant score is now derived from.
  **A restaurant shows two numbers, and `src/lib/ratingDisplay.ts` owns the pair.** The plate score is ours and wears the orange accent; the Yelp/Google blend (`restaurants.rating`, written by `ratings:blend`) shows as muted stars *always printed with their `/5`*, because two numbers side by side is exactly when a bare `4.1` gets read as a percent. The blend is displayed because it carries the cold start — at launch most restaurants have no rated plates, and a corpus of "No plates rated yet" tells a visitor nothing.
  **`SHOW_BLEND_STARS` in that file is the switch that retires the stars**, and it is meant to be flipped once dish coverage is deep. Every surface that draws stars reads it, and Discover's "Top rated" switches from `TOP_RATED_STARS` (4.5) to `TOP_RATED_PERCENT` (85) off the same flag — so the filter never measures a scale the cards aren't showing. Don't add a star anywhere without gating it on this flag.
  When the plate score is null, the stars carry the surface alone and the gap is stated in words (`plateScoreLabel`) — never a borrowed number in the slot where a PlateMaps number goes.
- **`photos_public` is a snapshot**, frozen onto the post row at write time from the author's setting — never re-read live. `getDiscoverFeed` strips media server-side so a private photo's URL never reaches the response.
- **Counts that never display:** friend/follower counts, anywhere. `getFriends` returns rows without a total on purpose. Also no busyness or wait-time data — invented wait copy shipped once and was deliberately removed (PRODUCT.md), and there is no longer an exception: `ReservationPanel` + `src/lib/reservations.ts`, the disclaimed booking prototype that used to be one, are deleted. Nothing in the product displays a wait, a table or an availability.
- **The points economy lives in `src/lib/points.ts`.** Changing a number there changes the award logic, the info modal and the composer copy at once. **Pay-once awards are enforced by the reason string, not by the caller:** `milestone:<post>:<n>`, `upvote:<post>:<voter>` and `comment-upvote:<comment>:<voter>` each have a partial unique index on `point_events(reason)`, and `awardPoints` swallows the conflict and returns `awarded: false`. A route reporting earnings to the client must read `awarded` rather than assume — otherwise un-voting and re-voting floats "+1 point" for a payout the database refused. The `ON CONFLICT` predicates repeat their index predicates verbatim; that text is how Postgres picks the index, so `awardPoints` and `scripts/migrate.mjs` change together.

### Derived models

- **`src/lib/aspectScores.ts`** — turns per-review praise/fault taps into per-category star scores, anchored to the restaurant's own average and damped by sample size (`CONFIDENCE_K`). Pure arithmetic, no imports, so `npm run aspects:preview` can run it under plain Node. Rendered by `RestaurantAspects`.
- **`src/lib/discoverFilters.ts`** — the filter model *and* the URL round-trip. Three surfaces read it (desktop rail, mobile sheet, grid); facet counts must use the same predicate as the grid or the numbers lie.
- **`src/lib/openState.ts` + `clock.ts`** — open/closed is computed in `America/Los_Angeles` from real closing times, never a stored label. `clock.ts` is one shared minute tick behind `useSyncExternalStore`; `getServerSnapshot` returns null so prerendered output doesn't bake in build time. Don't add a `setInterval` to a component.

### Gotchas

- **The MapLibre worker is a committed static file.** `scripts/copy-maplibre-worker.mjs` runs on `postinstall` to copy it into `public/`. Without it the map silently renders nothing while still fetching tiles. Re-copy after upgrading `maplibre-gl`.
- **`archive/`** holds working components that are no longer rendered (the old side rail and mobile bottom bar), kept for a future mobile app. Nothing in `src/` imports it, but it is still typechecked so it can't rot silently. See `archive/README.md`.
- **Prefer the Edit/Write tools over PowerShell for file surgery.** `Get-Content`/`Set-Content` round-trip source files through the ANSI codepage on this machine, which corrupts em dashes and adds a BOM. `core.autocrlf` is `true`, so working-tree line endings are normalized by git and are not worth "fixing".
