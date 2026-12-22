"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { formatMiles, milesBetween } from "@/lib/geo";
import { useNearby } from "@/lib/nearby";
import { MAX_CHAT_CHARS, type ChatEvent, type ChatMessage, type ChatResponse, type ChatSpot } from "@/lib/groupChallenges";
import { GROUP_CHAT_READ_EVENT } from "@/lib/useGroupChatUnread";
import { BubbleLink, BubbleStack, PersonLink } from "./GroupBubbles";
import { getJson, postJson } from "./groupsClient";
import { SuggestSpotSheet } from "./SuggestSpotSheet";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const TZ = "America/Los_Angeles";
const POLL_MS = 5000;
/** A run of one person's messages breaks after this long a pause. */
const RUN_GAP_MS = 5 * 60_000;
const TONES = ["var(--pm-tone-1)", "var(--pm-tone-2)", "var(--pm-tone-3)"];
const toneFor = (s: string) => TONES[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % TONES.length];
const first = (n: string) => n.split(" ")[0];

const REASONS: { key: string; label: string }[] = [
  { key: "spam", label: "Spam" },
  { key: "harassment", label: "Harassment or bullying" },
  { key: "hate", label: "Hate speech" },
  { key: "sexual", label: "Sexual content" },
  { key: "violence", label: "Violence or threats" },
  { key: "other", label: "Something else" },
];

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
function dayLabel(iso: string): string {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const k = dayKey(iso);
  if (k === today) return "Today";
  if (k === yesterday) return "Yesterday";
  return new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
}

type Item =
  | { t: "msg"; at: string; m: ChatMessage; run: boolean }
  | { t: "ev"; at: string; e: ChatEvent }
  | { t: "day"; at: string; label: string };

function buildTimeline(messages: ChatMessage[], events: ChatEvent[]): Item[] {
  const all = [
    ...messages.map((m) => ({ at: m.createdAt, m })),
    ...events.map((e) => ({ at: e.at, e })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const out: Item[] = [];
  let lastDay = "";
  let prev: Item | null = null;
  for (const x of all) {
    const d = dayKey(x.at);
    if (d !== lastDay) {
      out.push({ t: "day", at: x.at, label: dayLabel(x.at) });
      lastDay = d;
      prev = null;
    }
    if ("m" in x) {
      const run: boolean = !(prev && prev.t === "msg" && prev.m.userId === x.m.userId && new Date(x.at).getTime() - new Date(prev.at).getTime() < RUN_GAP_MS);
      const item: Item = { t: "msg", at: x.at, m: x.m, run };
      out.push(item);
      prev = item;
    } else {
      const item: Item = { t: "ev", at: x.at, e: x.e };
      out.push(item);
      prev = item;
    }
  }
  return out;
}

/** The compact restaurant card (Draft 2): small photo, name, a line, the note, I'm in and who is in. */
function SpotCard({ spot, note, youId, onToggle }: { spot: ChatSpot; note: string; youId?: string; onToggle: () => void }) {
  const { coords } = useNearby();
  const dist = coords && spot.lat != null && spot.lng != null ? formatMiles(milesBetween(coords, { lat: spot.lat, lng: spot.lng })) : null;
  const meta = [spot.cuisine, spot.neighborhood, dist].filter(Boolean).join(" · ");
  const restHref = `/m/restaurant/${spot.restaurantId}`;
  return (
    <div className="flex w-full items-center gap-2.5 rounded-2xl bg-white p-2">
      <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5">
        <Link
          href={spot.dish ? `${restHref}?dish=${spot.dish.id}` : restHref}
          aria-label={`Open ${spot.dish ? spot.dish.name : spot.name}`}
          tabIndex={-1}
          className={`relative h-[54px] w-[54px] shrink-0 overflow-hidden rounded-xl ${FOCUS}`}
          style={{ background: toneFor(spot.restaurantId) }}
        >
          {spot.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={spot.photoUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          )}
        </Link>
        <span className="min-w-0 flex-1">
          {spot.dish && (
            <Link
              href={`${restHref}?dish=${spot.dish.id}`}
              className={`font-display block truncate rounded-sm text-[15.5px] font-semibold leading-[1.15] tracking-tight text-zinc-900 ${FOCUS}`}
            >
              {spot.dish.name}
            </Link>
          )}
          <Link
            href={restHref}
            className={
              spot.dish
                ? `mt-0.5 block truncate rounded-sm text-[12.5px] font-medium leading-tight text-zinc-600 ${FOCUS}`
                : `font-display block truncate rounded-sm text-[15.5px] font-semibold leading-[1.15] tracking-tight text-zinc-900 ${FOCUS}`
            }
          >
            {spot.name}
          </Link>
          {meta && <span className="mt-0.5 block truncate font-mono text-[10px] text-pm-grey-text">{meta}</span>}
          {note && <span className="mt-[3px] line-clamp-2 block break-words text-[12px] leading-[1.3] text-zinc-900">{note}</span>}
        </span>
      </div>
      <span className="flex w-[92px] shrink-0 flex-col items-center gap-[5px]">
        <button
          type="button"
          aria-pressed={spot.youIn}
          onClick={onToggle}
          className={`min-h-11 whitespace-nowrap rounded-full px-3 text-[12px] font-bold text-[#F7F4EC] transition-transform active:scale-[0.97] ${
            spot.youIn ? "bg-[#4d6b3a] shadow-[0_2px_0_#34492a]" : "bg-pm-orange shadow-[0_2px_0_#8f3f14]"
          } ${FOCUS}`}
        >
          {spot.youIn ? "You’re in ✓" : "I’m in"}
        </button>
        <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold text-pm-grey-text">
          {spot.ins.length > 0 && <BubbleStack people={spot.ins} size={22} youId={youId} max={3} link />}
          <span>{spot.ins.length} in</span>
        </span>
      </span>
    </div>
  );
}

type Anchor = { top: number; bottom: number; left: number; right: number; colLeft: number; colRight: number };
type SheetFor = { m: ChatMessage; step: "menu" | "reason" | "done"; at?: Anchor };
const anchorOf = (el: Element): Anchor => {
  const r = el.getBoundingClientRect();
  // The phone column, so the menu never spills past it on a wide window.
  const col = (el.closest("ul") ?? document.body).getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, colLeft: col.left, colRight: col.right };
};

/** The long-press / right-click menu: Report for someone else's message, Delete for your own. It pops up beside the
 * pressed message, never as a bottom sheet (Calvin, 2026-12-15). */
function MessageSheet({
  sheet,
  onClose,
  onReport,
  onDelete,
  setStep,
}: {
  sheet: SheetFor;
  onClose: () => void;
  onReport: (reason: string) => Promise<boolean>;
  onDelete: () => Promise<void>;
  setStep: (s: SheetFor["step"]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const row = "flex min-h-11 w-full items-center rounded-xl px-3 text-left text-[15px] font-semibold " + FOCUS;
  // Place the menu under the pressed message, or above it when there's no room below; line it up with the
  // bubble's side (right for your own) and keep it on screen.
  const W = 256;
  const vw = typeof window === "undefined" ? 390 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const at = sheet.at ?? { top: vh / 2, bottom: vh / 2, left: (vw - W) / 2, right: (vw + W) / 2, colLeft: 0, colRight: vw };
  const left = Math.min(Math.max(at.colLeft + 4, sheet.m.mine ? at.right - W : at.left), at.colRight - W - 4);
  // Room for the longest step, so picking Report never runs the reasons off the screen.
  const below = at.bottom + 6 + (sheet.m.mine ? 120 : 330) < vh;
  const pos: React.CSSProperties = below ? { left, top: at.bottom + 6, width: W } : { left, bottom: vh - at.top + 6, width: W };
  // Portaled to <body>: an ancestor with a transform would otherwise make `fixed` relative to itself.
  return createPortal(
    <>
      <button type="button" aria-label="Close menu" onClick={onClose} tabIndex={-1} className="fixed inset-0 z-40 cursor-default" />
      <div
        ref={ref}
        role="dialog"
        aria-label="Message options"
        tabIndex={-1}
        style={pos}
        className="pm-glass pm-glass-menu fixed z-50 text-[#17140f] outline-none"
      >
        {sheet.step === "menu" && (
          <div>
            {sheet.m.mine ? (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await onDelete();
                }}
                className={`${row} text-[#a3190f]`}
              >
                Delete message
              </button>
            ) : (
              <button type="button" onClick={() => setStep("reason")} className={row}>
                Report message
              </button>
            )}
            <button type="button" onClick={onClose} className={`${row} text-[#4f4839]`}>
              Cancel
            </button>
          </div>
        )}
        {sheet.step === "reason" && (
          <>
            <p className="px-3 pb-1 pt-1.5 text-[14px] font-semibold">Why are you reporting this?</p>
            <div>
              {REASONS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setErr(null);
                    const ok = await onReport(r.key);
                    setBusy(false);
                    if (!ok) setErr("That didn’t go through. Try again.");
                  }}
                  className={`${row} disabled:opacity-60`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {err && <p role="alert" className="px-3 py-1.5 text-[13px] text-[#a3190f]">{err}</p>}
          </>
        )}
        {sheet.step === "done" && (
          <>
            <p className="px-3 py-3 text-[14px]">Thanks. We&apos;ll take a look at it.</p>
            <button type="button" onClick={onClose} className={`${row} text-[#4f4839]`}>
              Done
            </button>
          </>
        )}
      </div>
    </>,
    document.body,
  );
}

/** A line above the composer. The messages run behind it, so it brings its own glass. */
const NOTE = "pm-glass pm-glass-thick rounded-2xl px-3 py-1 text-center text-[#2b261d]";

/** Chat tab of a group: messages, spot cards, game lines, the composer floating above the nav, and the suggest-a-spot sheet. */
export function GroupChat({ groupId, groupName, youId }: { groupId: string; groupName: string; youId?: string }) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [events, setEvents] = useState<ChatEvent[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggest, setSuggest] = useState(false);
  const [sheet, setSheet] = useState<SheetFor | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const longPressed = useRef(false);
  const stick = useRef(true);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    async (withEvents: boolean) => {
      const j = await getJson<ChatResponse>(`/api/groups/${groupId}/messages${withEvents ? "?events=1" : ""}`);
      if (!j?.enabled || !j.messages) return;
      setMessages(j.messages);
      if (j.events) setEvents(j.events);
      if (j.unread > 0 && !document.hidden) {
        const r = await postJson(`/api/groups/${groupId}/read`, {});
        if (r.ok) window.dispatchEvent(new Event(GROUP_CHAT_READ_EVENT));
      }
    },
    [groupId],
  );

  // Poll while the tab is visible, pause while the page is hidden, catch up the moment it returns.
  useEffect(() => {
    let n = 0;
    const first = setTimeout(() => void load(true), 0);
    const t = setInterval(() => {
      if (document.hidden) return;
      n += 1;
      void load(n % 6 === 0);
    }, POLL_MS);
    const onVis = () => {
      if (!document.hidden) void load(true);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load]);

  const timeline = useMemo(() => (messages ? buildTimeline(messages, events) : []), [messages, events]);

  // Keep the newest message in view: always on open, and afterwards only if you were already at the bottom.
  // Images and wrapping change heights after first paint, so a ResizeObserver on the list re-pins the bottom.
  const loaded = messages !== null;
  const scroller = useCallback(() => bottom.current?.closest<HTMLElement>(".pm-phone-content") ?? null, []);
  const toBottom = useCallback(() => {
    const el = scroller();
    if (el) el.scrollTop = el.scrollHeight;
  }, [scroller]);
  useEffect(() => {
    const el = scroller();
    if (!el) return;
    const onScroll = () => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    const list = listRef.current;
    const ro = list && typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { if (stick.current) toBottom(); }) : null;
    if (list) ro?.observe(list);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [scroller, toBottom, loaded]);
  useEffect(() => {
    if (!timeline.length || !stick.current) return;
    toBottom();
    const raf = requestAnimationFrame(toBottom);
    return () => cancelAnimationFrame(raf);
  }, [timeline, toBottom]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    const r = await postJson(`/api/groups/${groupId}/messages`, { body });
    setSending(false);
    if (!r.ok) {
      setError(r.error ?? "That didn’t send. Try again.");
      return;
    }
    setText("");
    stick.current = true;
    await load(false);
  }

  async function sendSpot(restaurantId: string, note: string): Promise<string | null> {
    const r = await postJson(`/api/groups/${groupId}/messages`, { restaurantId, note });
    if (!r.ok) return r.error ?? "That didn’t send. Try again.";
    setSuggest(false);
    stick.current = true;
    await load(false);
    return null;
  }

  async function toggleIn(m: ChatMessage) {
    if (!m.spot) return;
    const on = !m.spot.youIn;
    // Show it at once; the next read settles it with the server's answer.
    setMessages((cur) =>
      (cur ?? []).map((x) =>
        x.id !== m.id || !x.spot
          ? x
          : {
              ...x,
              spot: {
                ...x.spot,
                youIn: on,
                ins: on
                  ? [...x.spot.ins, { id: youId ?? "me", name: "You" }]
                  : x.spot.ins.filter((p) => p.id !== youId),
              },
            },
      ),
    );
    await postJson(`/api/groups/${groupId}/messages/${m.id}/in`, { in: on });
    await load(false);
  }

  function startPress(m: ChatMessage, el: Element) {
    const at = anchorOf(el);
    if (pressTimer.current) clearTimeout(pressTimer.current);
    longPressed.current = false;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      setSheet({ m, step: "menu", at });
    }, 500);
  }
  function endPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  async function report(reason: string): Promise<boolean> {
    if (!sheet) return false;
    const r = await postJson(`/api/groups/${groupId}/messages/${sheet.m.id}/report`, { reason });
    if (r.ok) setSheet({ ...sheet, step: "done" });
    return r.ok;
  }
  async function remove() {
    if (!sheet) return;
    try {
      await fetch(`/api/groups/${groupId}/messages/${sheet.m.id}`, { method: "DELETE" });
    } catch {
      /* the next poll shows what is true */
    }
    setSheet(null);
    await load(false);
  }

  return (
    <div className="pb-[84px]">
      {messages === null ? (
        <div className="skeleton h-40 w-full rounded-2xl" aria-busy="true" />
      ) : timeline.length === 0 ? (
        <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500">
          No messages yet. Say hi, or suggest a spot to eat.
        </p>
      ) : (
        <ol ref={listRef} aria-live="polite" aria-label={`${groupName} chat`}>
          {timeline.map((it) => {
            if (it.t === "day") {
              return (
                <li key={`d:${it.at}`} className="mb-0.5 mt-3 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-pm-grey-text">
                  {it.label}
                </li>
              );
            }
            if (it.t === "ev") {
              return (
                <li key={it.e.id} className="mb-[3px] mt-[9px] text-center font-mono text-[10px] text-pm-grey-text">
                  {it.e.userId ? (
                    <>
                      <PersonLink id={it.e.userId}>{it.e.lead.split(" ")[0]}</PersonLink>
                      {it.e.lead.slice(it.e.lead.split(" ")[0].length)}
                    </>
                  ) : (
                    it.e.lead
                  )}
                  {it.e.em && <> <b className="font-bold text-pm-orange-text">{it.e.em}</b></>}
                </li>
              );
            }
            const { m, run } = it;
            const mine = m.mine;
            const isSpot = m.kind === "spot" && !!m.spot;
            const press = {
              onPointerDown: (e: React.PointerEvent) => startPress(m, e.currentTarget),
              onPointerUp: endPress,
              onPointerLeave: endPress,
              onPointerCancel: endPress,
              onClickCapture: (e: React.MouseEvent) => {
                if (longPressed.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  longPressed.current = false;
                }
              },
              onContextMenu: (e: React.MouseEvent) => {
                e.preventDefault();
                setSheet({ m, step: "menu", at: anchorOf(e.currentTarget) });
              },
            };
            return (
              <li key={m.id} className={`flex items-start gap-1.5 ${run ? "mt-2.5" : "mt-[3px]"} ${mine && !isSpot ? "justify-end" : ""}`}>
                {!mine && !isSpot && (run ? <BubbleLink who={{ id: m.userId, name: m.name, avatarUrl: m.avatarUrl }} size={26} /> : <span className="w-[26px] shrink-0" />)}
                <div className={`min-w-0 select-none [-webkit-touch-callout:none] ${isSpot ? "w-full" : "max-w-[76%]"}`} {...press}>
                  {!mine && run && (
                    <p className="mb-0.5 ml-1 font-mono text-[10px] font-semibold text-pm-grey-text">
                      <PersonLink id={m.userId}>{first(m.name)}</PersonLink>
                      {isSpot ? (m.spot?.dish ? " sent a dish" : " suggested a spot") : ""}
                    </p>
                  )}
                  {mine && run && isSpot && <p className="mb-0.5 mr-1 text-right font-mono text-[10px] font-semibold text-pm-grey-text">{m.spot?.dish ? "You sent a dish" : "You suggested a spot"}</p>}
                  {isSpot && m.spot ? (
                    <>
                      <SpotCard spot={m.spot} note={m.body} youId={youId} onToggle={() => toggleIn(m)} />
                      <span className={`mt-0.5 block font-mono text-[9px] text-pm-grey-text ${mine ? "mr-1 text-right" : "ml-1"}`}>{timeOf(m.createdAt)}</span>
                    </>
                  ) : (
                    <div
                      className={`break-words px-3 pb-[6px] pt-[7px] text-[14px] leading-[1.3] ${
                        mine
                          ? "rounded-[18px_6px_18px_18px] bg-pm-orange text-[#F7F4EC]"
                          : "rounded-[6px_18px_18px_18px] bg-white text-zinc-900"
                      }`}
                    >
                      {m.body}
                      <span className="mt-0.5 block text-right font-mono text-[9px] opacity-70">{timeOf(m.createdAt)}</span>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div ref={bottom} aria-hidden="true" />

      {/* Floats above the bottom nav, messages passing under it. --phone-nav-space is the nav's own height plus its gap. */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex flex-col items-center gap-1.5 px-3"
        style={{ paddingBottom: "calc(var(--phone-nav-space) + 8px)" }}
      >
        {error && <p role="alert" className={`${NOTE} text-[12px]`}>{error}</p>}
        {text.length > MAX_CHAT_CHARS - 60 && (
          <p className={`${NOTE} self-end font-mono text-[11px]`}>{text.length}/{MAX_CHAT_CHARS}</p>
        )}
        <form
          className="pm-glass pm-glass-thick pointer-events-auto flex w-full items-center gap-1 rounded-full p-[5px]"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <button
            type="button"
            onClick={() => setSuggest(true)}
            className={`flex min-h-11 shrink-0 items-center gap-[5px] whitespace-nowrap rounded-full pl-2.5 pr-2 text-[12px] font-bold text-[#8a3510] ${FOCUS}`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
              <circle cx="12" cy="10" r="2.4" />
            </svg>
            Suggest a spot
          </button>
          <label htmlFor="group-chat-input" className="sr-only">Message {groupName}</label>
          <input
            id="group-chat-input"
            value={text}
            maxLength={MAX_CHAT_CHARS}
            onChange={(e) => setText(e.target.value)}
            placeholder="Message"
            autoComplete="off"
            enterKeyHint="send"
            className={`min-h-11 min-w-0 flex-1 rounded-full bg-white/70 px-3 text-base placeholder:text-[#4f4839] ${FOCUS}`}
          />
          <button
            type="submit"
            aria-label="Send message"
            disabled={!text.trim() || sending}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pm-charcoal transition-opacity disabled:opacity-40 ${FOCUS}`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="#F7F4EC" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V6M6 11l6-6 6 6" />
            </svg>
          </button>
        </form>
      </div>

      {suggest && <SuggestSpotSheet groupName={groupName} onClose={() => setSuggest(false)} onSend={sendSpot} />}
      {sheet && (
        <MessageSheet
          sheet={sheet}
          onClose={() => setSheet(null)}
          onReport={report}
          onDelete={remove}
          setStep={(step) => setSheet({ ...sheet, step })}
        />
      )}
    </div>
  );
}
