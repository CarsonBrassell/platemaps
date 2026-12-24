"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { withMarket } from "@/lib/market";
import { formatMiles, milesBetween } from "@/lib/geo";
import { useNearby } from "@/lib/nearby";
import { MAX_SPOT_NOTE_CHARS } from "@/lib/groupChallenges";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const TONES = ["var(--pm-tone-1)", "var(--pm-tone-2)", "var(--pm-tone-3)"];
const toneFor = (s: string) => TONES[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % TONES.length];

type Row = { id: string; name: string; cuisine: string | null; neighborhood: string; distance: string; lat: number; lng: number };

/**
 * "Suggest a spot": search the restaurants (the same /api/restaurants the
 * composer's picker and the header search use), or pick from the near-you
 * list, and Send posts it to the chat as a card. Near you needs a location
 * fix from lib/nearby.ts; without one the list is the app's default order
 * and says "Popular".
 */
export function SuggestSpotSheet({
  groupName,
  onClose,
  onSend,
}: {
  groupName: string;
  onClose: () => void;
  onSend: (restaurantId: string, note: string) => Promise<string | null>;
}) {
  const { state, coords, request } = useNearby();
  const [index, setIndex] = useState<Row[] | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Row[] | null>(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let dead = false;
    fetch(withMarket(`/api/restaurants?fields=index`))
      .then((r) => r.json())
      .then((j: { restaurants?: Row[] }) => {
        if (!dead) setIndex(j.restaurants ?? []);
      })
      .catch(() => {
        if (!dead) setIndex([]);
      });
    return () => {
      dead = true;
    };
  }, []);

  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let dead = false;
    const t = setTimeout(() => {
      fetch(withMarket(`/api/restaurants?q=${encodeURIComponent(q)}`))
        .then((r) => r.json())
        .then((j: { restaurants?: Row[] }) => {
          if (!dead) setFound((j.restaurants ?? []).slice(0, 40));
        })
        .catch(() => {
          if (!dead) setFound([]);
        });
    }, 250);
    return () => {
      dead = true;
      clearTimeout(t);
    };
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const rows = useMemo(() => {
    const base = q ? (found ?? []) : (index ?? []);
    if (!coords) return q ? base : base.slice(0, 12);
    const ranked = base
      .map((r) => ({ r, mi: milesBetween(coords, { lat: r.lat, lng: r.lng }) }))
      .sort((a, b) => a.mi - b.mi)
      .map((x) => x.r);
    return q ? ranked : ranked.slice(0, 12);
  }, [q, found, index, coords]);

  const label = (r: Row) => {
    const dist = coords ? formatMiles(milesBetween(coords, { lat: r.lat, lng: r.lng })) : null;
    return [r.cuisine, r.neighborhood, dist].filter(Boolean).join(" · ");
  };
  const heading = q ? "Results" : coords ? "Near you" : "Popular";
  const loading = q ? found === null : index === null;

  async function send(id: string) {
    setSending(id);
    setError(null);
    const err = await onSend(id, note.trim());
    setSending(null);
    if (err) setError(err);
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[rgba(23,20,16,.5)]" tabIndex={-1} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Suggest a spot"
        tabIndex={-1}
        className="relative flex max-h-[85dvh] min-h-[60dvh] flex-col rounded-t-[26px] bg-[#F7F4EC] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 outline-none"
      >
        <div className="mx-auto mb-2.5 h-1 w-10 rounded bg-[#cfc8b8]" aria-hidden="true" />
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-display text-[22px] font-semibold tracking-tight text-zinc-900">Suggest a spot</h2>
          <button type="button" onClick={onClose} className={`min-h-11 rounded-full px-3 text-[13px] font-bold text-pm-grey-text ${FOCUS}`}>
            Cancel
          </button>
        </div>
        <label htmlFor="suggest-search" className="sr-only">Search restaurants</label>
        <input
          id="suggest-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search restaurants"
          autoComplete="off"
          className={`min-h-11 w-full rounded-full bg-white px-4 text-base placeholder:text-zinc-500 ${FOCUS}`}
        />

        <div className="mb-1.5 mt-3 flex items-center justify-between">
          <p className="mono-label text-pm-grey-text">{heading}</p>
          {!q && !coords && (state === "idle" || state === "failed") && (
            <button type="button" onClick={request} className={`min-h-11 rounded-full px-2 font-mono text-[11px] font-bold text-pm-orange-text ${FOCUS}`}>
              Use my location
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-white px-2.5" role="list">
          {loading ? (
            <div className="skeleton my-2 h-40 w-full rounded-xl" aria-busy="true" />
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-500">{q ? "No restaurants match that." : "No restaurants to show yet."}</p>
          ) : (
            rows.map((r) => (
              <div key={r.id} role="listitem" className="flex items-center gap-2.5 py-2">
                <span className="h-[42px] w-[42px] shrink-0 rounded-[11px]" style={{ background: toneFor(r.id) }} aria-hidden="true" />
                <span className="font-display min-w-0 flex-1 text-[15px] font-semibold leading-[1.15] text-zinc-900">
                  <span className="block truncate">{r.name}</span>
                  <small className="mt-0.5 block truncate font-mono text-[10px] font-normal text-pm-grey-text">{label(r)}</small>
                </span>
                <button
                  type="button"
                  disabled={sending !== null}
                  onClick={() => send(r.id)}
                  aria-label={`Send ${r.name} to ${groupName}`}
                  className={`min-h-11 rounded-full bg-pm-orange px-4 text-[12px] font-bold text-[#F7F4EC] shadow-[0_2px_0_#8f3f14] transition-transform active:scale-[0.97] disabled:opacity-60 ${FOCUS}`}
                >
                  {sending === r.id ? "Sending" : "Send"}
                </button>
              </div>
            ))
          )}
        </div>

        <label htmlFor="suggest-note" className="mono-label mb-1.5 mt-3 block text-pm-grey-text">Message (optional)</label>
        <input
          id="suggest-note"
          value={note}
          maxLength={MAX_SPOT_NOTE_CHARS}
          onChange={(e) => setNote(e.target.value)}
          placeholder="who wants to go here rn"
          autoComplete="off"
          className={`min-h-11 w-full rounded-2xl bg-white px-3 text-base placeholder:text-zinc-500 ${FOCUS}`}
        />
        {error ? (
          <p role="alert" className="mt-2 text-center text-sm text-zinc-700">{error}</p>
        ) : (
          <p className="mt-2 px-2 text-center font-mono text-[10px] leading-snug text-pm-grey-text">
            Tap Send on a spot and it posts to {groupName} as a card with an I&apos;m in button.
          </p>
        )}
      </div>
    </div>
  );
}
