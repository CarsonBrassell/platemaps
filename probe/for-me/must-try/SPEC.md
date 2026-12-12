# Must-try list + Try next reactions — DRAFT (2026-12-07, not built)

Mockup: `probe/for-me/must-try/mockup.html` (static, nothing wired).

## What the user sees
- Every Try next card gets two buttons: **✕ Not for me** and **+ Looks good**.
  "Already tried this" stays as a small link under them.
- **Looks good** → the button turns to "✓ On your Must-try", toast "Added to Must-try · View".
- **Not for me** → the card slides away, toast "Got it, fewer like that · Undo".
- Profile gets a **Must-try** tab next to Plates / Saved: dish, spot, two flavor chips,
  distance, Go button. Tap → restaurant page. Swipe to remove. Posting at that spot checks it off
  (moves it to "Tried", which feeds the rating back in).

## Data (one new table)
`try_next_reactions(user_id, pool_id → try_next_pool.id, reaction 'want'|'pass', created_at,
removed_at null, done_post_id null)`; primary key (user_id, pool_id). Must-try tab =
`reaction='want' AND removed_at IS NULL AND done_post_id IS NULL`.

## How it trains the picks
Today `getTryNextFor` already reads a hand-filled feedback object
(`liked / okay / disliked / seen`, weights 1 / 0.5 / -1 / 0) from `lib/tryNextData.ts`.
The reactions table replaces the hand-filling:

| Signal | Feeds | Weight (start) |
|---|---|---|
| Looks good | new `wanted` list | +0.4 (interest, weaker than eating it) |
| Not for me | new `passed` list | -0.6 |
| Wanted → posted, rated high | `liked` | +1 |
| Wanted → posted, rated low | `disliked` | -1 (strongest lesson: looked good, wasn't) |
| Shown, no tap | `seen` | 0 (already logged) |

Cache key (`try_next_cache.sig`) adds the reaction rows, so a tap re-ranks on next open.

## The "connection between people" part (phase 2)
Once enough people react: for each pick, look at others whose flavor wheels sit close to
yours and what they said Looks good / Not for me to. "People who taste like you wanted this"
becomes one more term in the score. Needs volume, so it ships after phase 1 has data.
Taste is still only from eating + these taps; no quiz.

## Rollout
Behind `isForMeUser` (Calvin + Carson), same as Try next. Phone first; web profile has no
Try next yet, so web gets the Must-try tab only when Try next lands there.

## Open questions for Calvin
1. Must-try private, or visible on your public profile (friends could see "Calvin wants to try…")?
2. Should Looks good also be on feed posts from friends (save a friend's dish to Must-try)?
3. "Not for me" — one tap, or ask why (too spicy / too pricey / not my thing)? Draft: one tap.

## Built (2026-12-08) - what changed from the draft
- Profile tabs are **Posts | Saved** (not a Must-try tab). Saved mixes feed posts, Looks-good dishes and restaurants.
- Schema: reactions table plus one more small table, no generic saves table.
  - `try_next_reactions(user_id, pool_id, reaction 'want'|'pass', card jsonb, created_at, removed_at, done_post_id)`.
    `card` keeps the flavor words and "like your X" line so Saved can draw the tile. removed_at is undo / un-save (rows are never deleted).
  - `saved_restaurants(user_id, restaurant_id, created_at)`.
  - Feed posts reuse the existing `post_saves` table (the feed bookmark already exists for everyone). It has no timestamp and
    adding a column would touch an existing table, so saved posts sort by the post's own date inside the list.
- Both tables are in scripts/migrate.mjs (`npm run db:migrate`). Not run on prod yet: the routes fail soft until it is.
- Learning: getTryNextFor reads live reactions (For me users only) into `feedback.wanted` (+0.4) and `feedback.passed` (-0.6);
  both leave the candidate pool for good while active; the cache signature includes them, so a tap re-ranks on next open.
- Saved is private: `/api/account/saved` and `/api/account/try-next` take no user id and 404 for anyone off `isForMeUser`.
- Answers to the open questions: Saved is private (1); posts saved via the existing feed bookmark (2); Not for me is one tap (3).
