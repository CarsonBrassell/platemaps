"use client";

import { BACK_CLASS, BackMark } from "@/components/BackMark";
import { withMarket } from "@/lib/market";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryParams } from "@/lib/queryString";
import { useAuth } from "@/lib/auth";
import { openPostFlash, closePostFlash, stashLanding } from "@/lib/postCelebration";
import { flavorFlashReady, openFlavorFlash, planFlavorFlash, primeFlavorFlash } from "@/lib/flavorFlash";
import { RivalPostChip } from "@/components/post/RivalPostChip";
import { discardPhoto, fileToDraft, type PhotoDraft } from "@/lib/photos";
import { BEST_AT } from "@/data/reviewScales";
import { CloseIcon, PhotoIcon, ChevronIcon } from "@/components/icons";
import { CameraCapture } from "@/components/post/CameraCapture";
import { Dialog } from "@/components/feed/Dialog";
import { RestaurantPicker, type PickableRestaurant } from "@/components/post/RestaurantPicker";
import { DishPicker, type PickedDish } from "@/components/post/DishPicker";
import { useStepHistory } from "@/components/post/useStepHistory";
import { PercentMeter, bandForPercent } from "@/components/post/PercentMeter";
import {
  MealPlates,
  assembleMeal,
  coursesPayload,
  uploadMealPhotos,
  type PlateDraft,
} from "@/components/post/MealPlates";
import type { PostMedia } from "@/components/feed/types";
import { CharCount } from "@/components/post/CharCount";
import { MAX_POST_TEXT } from "@/lib/postLimits";
import { tapFlash } from "@/lib/tapFlash";
import { askForPushInContext } from "@/lib/pushClient";

/**
 * Posting a plate, phone version.
 *
 * This is an **adaptation of `src/app/post/page.tsx`, not a second composer**.
 * The web flow was already phone-shaped — camera first, one question per step, a
 * fixed action bar padded for the home indicator — so the steps, the branch
 * logic, the validation copy and the payload are the same code path, and all
 * five `components/post/*` pickers are reused untouched. If the two files ever
 * disagree about what a post is made of, that is a bug, not a design decision.
 *
 * Three things are genuinely different down here, and only three:
 *
 * - **No `Header`.** The web page carries the desktop chrome above the flow;
 *   here the title row *is* the chrome, with the leave-without-posting X in it.
 * - **The action bar clears the nav rather than sitting on the floor.** See the
 *   comment on it below — this is the one real collision between a full-screen
 *   stepped flow and a shell that owns the bottom of the screen.
 * - **Every destination is a `/m` one**, and every link carries `?nav=` so the
 *   variant switcher survives a post (see `PhoneNav`).
 */
type Step = "photo" | "rate" | "where" | "dish" | "detail";

/* One path, no fork — the web composer's list, and it has to stay the web
   composer's list. See the long note there for why the order follows the meal,
   why `where` must precede `dish`, and why the unrated comment branch is gone.
   Two versions of the site, one flow. */
const STEPS: Step[] = ["photo", "where", "dish", "rate", "detail"];

const noteField =
  "w-full rounded-xl bg-pm-grey-tint/60 px-3.5 py-2.5 text-base transition-colors placeholder:text-zinc-500 focus:bg-pm-grey-tint/40 focus:outline-2 focus:outline-offset-2 focus:outline-pm-orange";
const legend = "mono-label mb-1.5 block text-zinc-500";
/* `min-h-11`, not the web composer's `min-h-9`: these are the only controls in
   the flow a thumb has to hit precisely rather than a whole row, and 36px is
   under the floor AGENTS.md sets. Everything else about the chip is the web
   version's. */
const chip =
  "min-h-11 rounded-full px-3.5 text-sm font-medium transition-all hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";

/**
 * One plate's photo in the last step's summary, or the way to add it. A plate
 * with no photo used to look the same here as one with a photo, so a picture
 * lost earlier in the flow was only noticed once the post was in the feed.
 */
function PlatePhoto({ plate, onFile }: { plate: PlateDraft; onFile: (file: File) => void }) {
  const photo = plate.photos[0];
  if (photo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photo.previewUrl}
        alt={`Your photo of the ${plate.dish.name}`}
        className="h-14 w-[42px] shrink-0 rounded-lg object-cover"
      />
    );
  }
  return (
    <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-pm-grey-tint px-3 text-sm font-medium text-pm-orange-text focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-pm-orange">
      <PhotoIcon className="h-4 w-4 shrink-0" />
      Add photo
      <input
        type="file"
        accept="image/*"
        aria-label={`Add a photo of the ${plate.dish.name}`}
        className="sr-only"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

export default function PhonePost() {
  const router = useRouter();
  const params = useQueryParams();
  const { isSignedIn, loading, refresh } = useAuth();
  /* The wheel as it is before this post, for the flavor flash (lib/flavorFlash). */
  useEffect(() => {
    if (isSignedIn) primeFlavorFlash();
  }, [isSignedIn]);

  /* The nav variant travels in the URL and has to survive the composer, or
     posting throws you back to the default nav and the comparison is over.
     Drop this alongside the switcher — same note as PhoneNav's. */
  const nav = params.get("nav");
  const to = (href: string) => {
    if (!nav) return href;
    return `${href}${href.includes("?") ? "&" : "?"}nav=${nav}`;
  };

  // Always the camera: there is no longer a way to arrive holding photos, so
  // no step to skip past. See CameraCapture on why the pickers went.
  const [index, setIndex] = useState(0);
  const [back, setBack] = useState(false);

  const [place, setPlace] = useState<PickableRestaurant | null>(null);
  const [dish, setDish] = useState<PickedDish | null>(null);
  /** The list the "where" step browses — fetched once, shared by both pickers. */
  const [restaurants, setRestaurants] = useState<PickableRestaurant[]>([]);
  const [pct, setPct] = useState(80);

  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [note, setNote] = useState("");
  const [bestAt, setBestAt] = useState<string | null>(null);
  const [worstAt, setWorstAt] = useState<string | null>(null);
  /**
   * Plates already asked about and set aside, when this post is a meal. The
   * plate currently in photos/dish/pct is not in here until "Add another
   * plate" banks it — so a single-plate post never touches this list, and
   * the flow it walks is exactly the one it always walked.
   */
  const [plates, setPlates] = useState<PlateDraft[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  /* HIG #9: leaving used to drop a taken photo and a written note without a
     word. Every exit now goes through leave(), which asks first when there is
     something to lose — a photo, a note, or a plate already added. */
  const [confirmLeave, setConfirmLeave] = useState(false);

  // On mount rather than when the "where" step opens: the composer is reached
  // by someone who has already decided to post, so the list is wanted within a
  // tap or two, and loading it behind the photo step means it is there.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // `fields=index` — see getRestaurantIndex in lib/db.ts.
        const res = await fetch(withMarket("/api/restaurants?fields=index"));
        if (!res.ok) return;
        const data: { restaurants: PickableRestaurant[] } = await res.json();
        if (cancelled) return;
        setRestaurants(data.restaurants);

        /* Arrived from a restaurant page's "post the first plate": the where
           step is already answered, so answer it. Applied here rather than in
           its own effect because `place` is a row rather than an id, and this
           callback is the moment the rows exist. A param naming no real
           restaurant sets nothing. Never *overwrites* a choice — once the
           visitor picks a place by hand, a stale URL param loses. */
        const preselected = data.restaurants.find((r) => r.id === params.get("restaurant"));
        if (preselected) setPlace((current) => current ?? preselected);
        // `params` is deliberately not a dependency: this runs once for the
        // URL the composer opened with, same as the fetch it rides on.
      } catch {
        // The picker shows its own "no match" state; nothing to add here.
      }
    })();
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * Every step starts at the top of itself.
   *
   * On the web page this is invisible — a step is shorter than a desktop
   * window, so there is nothing to scroll. Here a step is routinely taller than
   * the screen (the camera, a full menu), and without this, answering a
   * question two thirds of the way down a list drops you two thirds of the way
   * down the *next* question, past its own heading. Instant rather than smooth:
   * this is a screen change, not a movement across one, and a scroll animation
   * on every tap is motion `prefers-reduced-motion` would have to argue with.
   */
  useEffect(() => {
    /* The frame scrolls, not the document (see .pm-phone-content in phone.css),
       so this has to move the scroller. `window.scrollTo` stays as the fallback
       for any context where the page itself is what scrolls — one of the two is
       always a no-op, and guessing wrong means a step opens half way down. */
    document.querySelector(".pm-phone-content")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [index]);

  /*
   * And an error is scrolled to, for the same reason inverted.
   *
   * The alert sits under the form, and on the detail step the form is taller
   * than the screen — measured at 390×645 the message landed 20px below the
   * fold, so pressing "Post it" with an empty caption looked like the button was
   * dead. `role="alert"` covers a screen reader; this covers everyone else.
   * `center` rather than `start` because the action bar owns the bottom 156px
   * and `nearest` would happily park the message behind it.
   */
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "center" });
  }, [error]);

  const step = STEPS[Math.min(index, STEPS.length - 1)];
  const isLast = index === STEPS.length - 1;
  /* The camera takes the whole screen, so this step has no title row, no
     progress bar and no action bar — it carries its own. See CameraCapture. */
  const cameraStep = step === "photo" && isSignedIn && !loading;

  /*
   * Nothing scrolls behind a full-screen viewfinder.
   *
   * Same class the map screen uses, and the same reason: iOS still rubber-bands
   * the document under a fixed overlay, which drags the cream page up past the
   * edge of a picture that is supposed to run to it.
   */
  useEffect(() => {
    if (!cameraStep) return;
    document.documentElement.classList.add("pm-lock-scroll");
    return () => document.documentElement.classList.remove("pm-lock-scroll");
  }, [cameraStep]);

  /* Every step forward is a history entry, so back — the button below, the
     phone's back gesture, the browser's arrow — walks back through the flow
     instead of dropping out of it. See useStepHistory. */
  const hasWork =
    photos.length > 0 || note.trim().length > 0 || plates.length > 0 || dish !== null;
  /* With work on the first step, back asks "Discard this post?" like the close
     button does, instead of dropping the photo on the way out. */
  const { go, rearm } = useStepHistory(
    index,
    (next: number) => {
      setBack(next < index);
      setError(null);
      setIndex(next);
    },
    { active: hasWork, onBlocked: () => setConfirmLeave(true) },
  );
  /** Closes the discard question and keeps the post open. */
  function keepEditing() {
    setConfirmLeave(false);
    rearm();
  }

  function title() {
    switch (step) {
      case "photo":
        return "What are you eating?";
      case "where":
        return "Where were you?";
      case "dish":
        return "What did you order?";
      case "rate":
        return "How good was it?";
      case "detail":
        return "Anything else?";
    }
  }

  /** What sits under the heading, when it adds something the heading doesn't. */
  function subtitle(): string | null {
    if (step === "photo") return null;
    return [dish?.name, place?.name].filter(Boolean).join(" · ") || null;
  }

  /**
   * Where the photo step goes next. A second plate of the same meal skips
   * "where" — the place was answered by the first plate and cannot differ —
   * and lands on the menu.
   */
  const afterPhoto = plates.length > 0 && place ? STEPS.indexOf("dish") : STEPS.indexOf("where");

  /**
   * "Add another plate": bank what has been answered about this one and walk
   * the photo → dish → rate loop again for the next. The words and the
   * best-at chips are asked once, at the end, about the meal.
   */
  function addPlate() {
    if (!dish) return;
    setPlates((prev) => [...prev, { photos, dish, pct }]);
    setPhotos([]);
    setDish(null);
    setPct(80);
    setError(null);
    go(STEPS.indexOf("photo"));
  }

  /** Every plate of the post, the one on screen last — what the last step lists. */
  const allPlates: PlateDraft[] = dish ? [...plates, { photos, dish, pct }] : plates;

  /** A photo added from the last step, for a plate that reached it without one. */
  async function addPhotoTo(plate: number, file: File) {
    setError(null);
    const { draft, error: problem } = await fileToDraft(file);
    if (!draft) {
      setError(problem);
      return;
    }
    if (plate < plates.length) {
      setPlates((prev) => prev.map((p, i) => (i === plate ? { ...p, photos: [draft] } : p)));
    } else {
      setPhotos([draft]);
    }
  }

  /** Returns an error to show, or null when the step is complete. */
  function problemWith(current: Step): string | null {
    if (current === "photo" && photos.length === 0) {
      return "Take a photo, or use “post without a photo” below.";
    }
    // Every post names its restaurant; there is no branch left to exempt.
    if (current === "where" && !place) {
      return "Pick the restaurant so the post lands in the right place on the map.";
    }
    if (current === "dish" && !dish) {
      return "Choose a dish off the menu, or type what you ordered.";
    }
    // The meter has no unset state — it opens at 80 and every position is a
    // real answer — so the rate step is never incomplete.
    if (current === "detail" && !note.trim()) {
      return "Say something about it — a rating on its own doesn't tell anyone what to order.";
    }
    return null;
  }

  function altFor(d: PickedDish | null) {
    if (d && place) return `${d.name} at ${place.name}`;
    if (d) return d.name;
    if (place) return `A plate at ${place.name}`;
    return "";
  }

  /** `mediaUrls` are the blob store's, handed over by `publish` once they exist. */
  function payload(meal: ReturnType<typeof assembleMeal>, urlsByPlate: string[][]) {
    const { hero, courses } = meal;
    const media = urlsByPlate[0].map<PostMedia>((url) => ({
      url,
      type: "image",
      alt: altFor(hero.dish),
    }));
    // Same wire shape as the web composer, deliberately: restaurantId/lat/lng
    // ride along so the post can be geo-filtered later, and `photosPublic` is
    // never sent — the API route reads it server-side off the signed-in user's
    // current toggle so it cannot be spoofed.
    const shared = {
      restaurant: place?.name,
      restaurantId: place?.id,
      restaurantLat: place?.lat,
      restaurantLng: place?.lng,
      locationLabel: place?.distance,
      media,
    };

    // One rating, one scale: the meter's 0-100 percent, tagged `dish` because
    // that is what it is about. Every post carries one — the route refuses a
    // post that doesn't.
    return {
      ...shared,
      text: note.trim(),
      dishName: hero.dish.name,
      price: hero.dish.price,
      rating: hero.pct,
      ratingKind: "dish" as const,
      // The rest of the meal, if there is one; the route writes each as its
      // own plate row behind this one. Empty on a single-plate post.
      courses: coursesPayload(courses, urlsByPlate.slice(1), place?.name),
      vibe: bestAt ?? undefined,
      bestAspect: bestAt ?? undefined,
      worstAspect: worstAt ?? undefined,
    };
  }

  async function publish() {
    setError(null);
    setSubmitting(true);

    /* The photos go up here and nowhere earlier. Everything before this press
       lived in the browser, so a composer that gets abandoned — backed out of,
       or killed with the app — leaves nothing in the store to sweep up later.
       `uploadPhotos` is all-or-nothing and cleans up after itself if part of
       the batch fails.

       Ahead of the flash, deliberately. This is the step that can fail on a
       restaurant's signal, and once the white screen is up it *is* the
       confirmation — there is no honest way to raise it and then say the
       plate didn't make it. */
    /* The plate on screen is the last of the meal; whatever was banked came
       before it. On a single-plate post this is a list of one. */
    if (!dish) return;
    const meal = assembleMeal(plates, { photos, dish, pct });
    let urlsByPlate: string[][];
    try {
      urlsByPlate = await uploadMealPhotos([meal.hero, ...meal.courses]);
    } catch {
      setError("Your photos didn't upload. Check your connection and try again.");
      setSubmitting(false);
      return;
    }

    /* Raised on the tap, not on the response — the white screen is both the
       confirmation and the cover over this request, the navigation after it
       and the feed's own first fetch. It comes down from the feed, once the
       plate is actually on screen. See lib/postCelebration. */
    /* An account with a flavor wheel gets the flavor flash once the post is
       saved instead; the composer just shows its busy state until then. */
    const flavorTry = flavorFlashReady();
    if (!flavorTry) openPostFlash();
    try {
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(meal, urlsByPlate)),
      });
      const data = await res.json();
      if (!res.ok) {
        closePostFlash();
        /* The photos landed but the post was refused, so they belong to
           nothing. Taking them back out is the whole reason the upload waits
           until this press. */
        await Promise.allSettled(urlsByPlate.flat().map(discardPhoto));
        setError(data.error ?? "Couldn't publish that. Try again.");
        setSubmitting(false);
        return;
      }
      await refresh();
      void askForPushInContext();
      const flavorPlan = flavorTry ? await planFlavorFlash(dish.name) : null;
      /* No plan (no change to the wheel, a slow answer, any failure): the old animation. */
      if (flavorTry && !flavorPlan) openPostFlash();
      /*
       * The plate travels in memory rather than in the URL.
       *
       * This used to push `?post=&earned=`, which the web feed reads — but
       * `/m/feed` deliberately takes no searchParams (see its page.tsx), so
       * both were being written to an address nothing was ever going to read:
       * no highlight, and no points confirmation, on the phone. The handoff
       * carries them to a screen that does, and the URL goes back to naming
       * the screen instead of the last thing that happened.
       */
      stashLanding({ postId: data.post.id, earned: Number(data.pointsEarned) || 0 });
      // Where the web flow ends, pointed at the phone tree's feed.
      if (flavorPlan) openFlavorFlash(flavorPlan);
      router.push(to("/m/feed"));
    } catch {
      closePostFlash();
      await Promise.allSettled(urlsByPlate.flat().map(discardPhoto));
      setError("Couldn't reach PlateMaps. Check your connection and try again.");
      setSubmitting(false);
    }
  }

  /** Enter advances a step rather than posting something half-written. */
  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = problemWith(step);
    if (problem) {
      setError(problem);
      return;
    }
    if (isLast) {
      void publish();
      return;
    }
    go(step === "photo" ? afterPhoto : index + 1);
  }

  function leave() {
    if (hasWork) setConfirmLeave(true);
    else router.push(to("/m/feed"));
  }

  /*
   * The camera step is its own screen, not a step inside the form.
   *
   * Every other step is a question with a heading, a progress bar above it and
   * the action bar below; the viewfinder is a picture, and chrome laid over a
   * picture is the only arrangement a camera has ever wanted. So this branch
   * replaces the whole layout rather than rendering inside it, and the two
   * controls the chrome was carrying — leave, and move on — are passed down.
   */
  const camera = (
    <CameraCapture
      fullscreen
      photos={photos}
      onChange={setPhotos}
      onClose={leave}
      onDone={() => go(afterPhoto)}
      onSkip={() => {
        setError(null);
        go(afterPhoto);
      }}
    />
  );

  const body = (
    /* On top of the shell's own `--phone-nav-space` padding: Back and Next float
       above the nav, so the last field has to clear both. On the last step the
       rival chip floats over them, so it clears that too. */
    <div className={`px-4 pt-4 ${isLast ? "pb-36" : "pb-24"}`}>
      <div className="mb-5 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[26px] font-semibold leading-tight tracking-tight text-zinc-900">
            {title()}
          </h1>
          {/* Context line, not an echo: the heading already names the step's
              own subject, so this carries what was decided before it. */}
          {subtitle() && <p className="mt-1 truncate text-sm text-zinc-500">{subtitle()}</p>}
        </div>
        <Link
          href={to("/m/feed")}
          onClick={(e) => {
            if (hasWork) {
              e.preventDefault();
              setConfirmLeave(true);
            }
          }}
          aria-label="Leave without posting"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white hover:text-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
        >
          <CloseIcon className="h-5 w-5" />
        </Link>
      </div>

      <div className="mb-5">
        {/* Both halves are machine values — a position in a sequence and an
            award off the points economy — so both set in mono per AGENTS.md.
            The number itself is never restated here: POINT_RULES owns it. */}
        <div className="mb-2 flex items-center justify-between gap-3 font-mono text-[11px] tabular-nums text-pm-grey-text">
          <span>
            {plates.length > 0 && `Plate ${plates.length + 1} · `}
            Step {index + 1} of {STEPS.length}
          </span>
          <span>Upvotes &amp; replies earn points</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-pm-grey-tint">
          <div
            className="step-progress h-full w-full rounded-full bg-pm-orange"
            style={{
              transform: `translateX(${((index + 1) / STEPS.length - 1) * 100}%)`,
            }}
            role="progressbar"
            aria-valuenow={index + 1}
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-label="Posting progress"
          />
        </div>
      </div>

      <form id="phone-post-form" onSubmit={handleSubmit}>
        <div key={step} className={back ? "step-in-back" : "step-in"}>
          {/* No `photo` branch: that step is the full-screen camera above,
              rendered instead of this layout rather than inside it. */}

          {step === "where" && (
            <RestaurantPicker
              restaurants={restaurants}
              selectedId={place?.id ?? null}
              onSelect={(r) => {
                setPlace(r);
                // Picking is the answer to this step; making someone then press
                // Next would be asking the same question twice.
                go(index + 1);
              }}
            />
          )}

          {step === "dish" && place && (
            <DishPicker
              restaurantId={place.id}
              restaurantName={place.name}
              selectedId={dish?.id ?? null}
              onSelect={(d) => {
                setDish(d);
                go(index + 1);
              }}
            />
          )}

          {step === "rate" && (
            <div className="rounded-2xl bg-white p-5">
              {/* Your own number for the plate, not a prediction about someone
                  else — a restaurant's percent is the average of these. */}
              <PercentMeter
                id="dish-meter"
                value={pct}
                onChange={setPct}
                label={dish ? `Your rating for the ${dish.name.toLowerCase()}` : "Your rating"}
              />
              <MealPlates
                banked={plates}
                canAdd={dish !== null}
                onAdd={addPlate}
                onRemove={(i) => setPlates((prev) => prev.filter((_, j) => j !== i))}
              />
            </div>
          )}

          {step === "detail" && (
            <div className="space-y-5">
              {/* No photo section here — the camera screen already asked, and
                  asking twice reads as though the first answer was lost. */}
              <div>
                {/* Label and counter share the line: the number belongs to the
                    field it caps, and stacking it under the textarea puts it
                    below the fold once the keyboard is up. */}
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <label htmlFor="note" className={`${legend} mb-0`}>
                    In your words
                  </label>
                  <CharCount value={note} />
                </div>
                <textarea
                  id="note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Crispy crust, spicy honey, worth ordering again."
                  rows={3}
                  maxLength={MAX_POST_TEXT}
                  className={`${noteField} resize-none`}
                />
              </div>

              <fieldset>
                <legend className={legend}>
                  What was this restaurant best at?{" "}
                  {/* `nowrap` because `.mono-label`'s 0.18em tracking makes the
                      legend wrap at 390px, and it was breaking mid-parenthetical. */}
                  <span className="whitespace-nowrap normal-case text-zinc-400">(optional, pick one)</span>
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {BEST_AT.map((b) => {
                    const on = bestAt === b.label;
                    return (
                      <button
                        key={b.label}
                        type="button"
                        aria-pressed={on}
                        // Tapping the chosen one again clears it — "best at"
                        // is a claim, and there has to be a way to unmake it.
                        onClick={(e) => {
                          /* Flash only, no hold: a chip toggles in place, so
                             there is no step change to wait for. */
                          tapFlash(e.currentTarget);
                          setBestAt(on ? null : b.label);
                        }}
                        className={`${on ? "chip-pop" : ""} ${chip} flex items-center gap-1.5 ${
                          on
                            ? "bg-pm-orange text-[#F7F4EC]"
                            : "bg-pm-grey-tint text-pm-grey-text hover:text-zinc-900"
                        }`}
                      >
                        <span aria-hidden="true">{b.emoji}</span>
                        {b.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* The other half of the signal. Without it the only thing a
                  restaurant can ever be rated on is what it's best at, so no
                  weakness is visible anywhere in the app. Optional on purpose;
                  the chip already chosen as "best" is disabled here, since the
                  same aspect can't be both. */}
              <fieldset>
                <legend className={legend}>
                  Anything let you down?{" "}
                  <span className="whitespace-nowrap normal-case text-zinc-400">(optional)</span>
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {BEST_AT.map((b) => {
                    const on = worstAt === b.label;
                    const isBest = bestAt === b.label;
                    return (
                      <button
                        key={b.label}
                        type="button"
                        aria-pressed={on}
                        disabled={isBest}
                        onClick={(e) => {
                          /* Flash only, no hold: a chip toggles in place, so
                             there is no step change to wait for. */
                          tapFlash(e.currentTarget);
                          setWorstAt(on ? null : b.label);
                        }}
                        /* Orange, not the `red-700` DESIGN.md gives "let you
                           down" — both chip groups wear the one accent now.
                           That makes hue useless as the tell, and these two
                           rows render the *same* BEST_AT emoji and labels, so
                           the picked fault is struck through instead: a
                           strength and a fault can no longer read alike. */
                        className={`${on ? "chip-pop" : ""} ${chip} flex items-center gap-1.5 ${
                          isBest
                            ? "cursor-not-allowed bg-pm-grey-tint/40 text-zinc-400"
                            : on
                              ? "bg-pm-orange text-[#F7F4EC]"
                              : "bg-pm-grey-tint text-pm-grey-text hover:text-pm-orange-text"
                        }`}
                      >
                        <span aria-hidden="true">{b.emoji}</span>
                        <span className={on ? "line-through" : undefined}>{b.label}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* A last look at what the card will say, so posting isn't a leap. */}
              <div className="rounded-2xl bg-white px-4 py-3">
                <p className="mono-label text-zinc-500">How it will read</p>
                <p className="font-display mt-1 text-base font-semibold text-zinc-900">
                  {plates.length > 0
                    ? `${plates.length + 1} plates`
                    : (dish?.name ?? place?.name ?? "Your post")}
                  {(plates.length > 0 || dish) && place && (
                    <span className="font-sans text-sm font-normal text-zinc-500"> at {place.name}</span>
                  )}
                </p>
                {/* A meal lists every plate with its own number — that is
                    what the collage's pills will say, one per frame. */}
                {plates.length > 0 ? (
                  <ul className="mt-2 space-y-2 text-sm text-zinc-600">
                    {allPlates.map((p, i) => (
                      <li key={i} className="flex items-center gap-2.5">
                        <PlatePhoto plate={p} onFile={(file) => void addPhotoTo(i, file)} />
                        <span className="flex min-w-0 items-baseline gap-1.5">
                          <span className="truncate">{p.dish.name}</span>
                          <span className="font-mono font-semibold tabular-nums text-pm-orange-text">
                            {p.pct}%
                          </span>
                          {p.dish.price && (
                            <span className="font-mono tabular-nums text-zinc-500">{p.dish.price}</span>
                          )}
                        </span>
                      </li>
                    ))}
                    {bestAt && <li>best at {bestAt.toLowerCase()}</li>}
                  </ul>
                ) : (
                  <div className="mt-2 flex items-center gap-2.5 text-sm text-zinc-600">
                    {allPlates[0] && (
                      <PlatePhoto plate={allPlates[0]} onFile={(file) => void addPhotoTo(0, file)} />
                    )}
                    <span className="min-w-0">
                      <span className="font-mono tabular-nums">{pct}%</span> · {bandForPercent(pct)}
                      {dish?.price ? (
                        <>
                          {" · "}
                          <span className="font-mono tabular-nums">{dish.price}</span>
                        </>
                      ) : null}
                      {bestAt && ` · best at ${bestAt.toLowerCase()}`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {error && (
          <p
            ref={errorRef}
            role="alert"
            className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
          >
            {error}
          </p>
        )}
      </form>
    </div>
  );

  return (
    /* The shell-collapse fix that used to sit here (min-[480px]:w-[390px])
       moved into phone.css — the shell itself is now a fixed 390px in the
       desktop preview, so every screen gets it, not just this one. */
    <div className="min-h-dvh">
      {loading ? (
        <div className="px-4 py-16" role="status">
          <div className="skeleton h-8 w-2/3 rounded-lg" />
          <div className="skeleton mt-4 h-24 w-full rounded-2xl" />
          <div className="skeleton mt-3 h-24 w-full rounded-2xl" />
          <span className="sr-only">Loading</span>
        </div>
      ) : !isSignedIn ? (
        /* Same door the web composer puts up, same reason given, pointed at the
           phone tree's account screen. Nothing about the flow is reachable
           signed out: a post carries your name and pays you points. */
        <div className="px-6 py-20 text-center">
          <h1 className="font-display text-[26px] font-semibold leading-tight tracking-tight text-zinc-900">
            Sign in to post a plate
          </h1>
          <p className="mx-auto mt-2 max-w-xs text-sm text-pm-grey-text">
            Reviews and comments carry your name, and Plate Points come from the
            upvotes and replies your posts earn.
          </p>
          <Link
            href={to("/m/account")}
            className="mt-6 inline-flex min-h-11 items-center rounded-full bg-pm-orange px-6 text-sm font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
          >
            Sign in
          </Link>
          <p className="mt-4">
            <Link
              href={to("/m/feed")}
              className="inline-flex min-h-11 items-center px-3 text-sm text-pm-grey-text underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              Back to the feed
            </Link>
          </p>
        </div>
      ) : cameraStep ? (
        /* The viewfinder runs under the first-post notice rather than waiting
           on it — same as the web composer. The notice is a layer on top of
           this screen, not a gate in front of it. */
        camera
      ) : (
        body
      )}

      {isSignedIn && !loading && !cameraStep && (
        /*
         * Back and Next, floating as one piece of glass just over the tab bar
         * (Calvin, 2026-12-22), with the step passing under it. `PhoneNav` owns
         * the floor and is drawn by the /m layout, so this stands on
         * `--phone-nav-space`, the height phone.css publishes for the current nav.
         * z-30 keeps it under the nav's z-40.
         */
        <div className="pm-float-dock">
          {/* Display only — what this plate does to the Friends' Table. */}
          {isLast && (
            <div className="mb-2">
              <RivalPostChip />
            </div>
          )}
          <div className="pm-glass pm-glass-dock flex items-center gap-3 rounded-[28px] p-1.5 pl-4">
            <button
              type="button"
              onClick={() => (index === 0 ? leave() : go(index - 1))}
              className={BACK_CLASS}
            >
              <BackMark label={index === 0 ? "Cancel" : "Back"} />
            </button>

            {/* Always here now. The pickers still answer themselves on tap, but
                the one step that had no Next button at all — the chooser — is
                gone with the comment branch. */}
            <button
              type="submit"
              form="phone-post-form"
              disabled={submitting}
              className="ml-auto flex min-h-11 items-center gap-1.5 rounded-full bg-pm-orange px-6 text-sm font-semibold text-[#F7F4EC] transition-transform active:scale-[0.97] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
            >
              {isLast ? (submitting ? "Posting…" : "Post it") : "Next"}
              {!isLast && <ChevronIcon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}

      {confirmLeave && (
        <Dialog title="Discard this post?" onClose={keepEditing} variant="sheet" look="glass">
          <div className="px-5 pb-5 pt-2">
            <p className="text-sm leading-relaxed text-[#4f4839]">
              Your photo and notes will be lost.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                /* replace, not push: a pushed feed left the discarded composer
                   one back press behind it. */
                onClick={() => router.replace(to("/m/feed"))}
                className="flex min-h-11 items-center justify-center rounded-full bg-red-700 px-6 text-sm font-semibold text-white transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
              >
                Discard post
              </button>
              <button
                type="button"
                onClick={keepEditing}
                className="flex min-h-11 items-center justify-center rounded-full px-6 text-sm font-medium text-zinc-700 transition-colors hover:bg-pm-grey-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
              >
                Keep editing
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
