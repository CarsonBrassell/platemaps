"use client";

import { useState } from "react";
import { PhoneSectionLabel } from "@/components/mobile/PhoneSectionLabel";
import { MAX_SHOOT_REPLY, dayLabel, formatBooking, messageTime } from "@/lib/shootSlots";

/*
 * Mirrors of the row shapes in lib/db.ts (ShootBoard and friends). Declared
 * here rather than imported because db.ts pulls the database driver into
 * whatever imports it — see CLAUDE.md.
 */
type ShootReply = { body: string; at: string };
type ShootPerson = { id: string; name: string; answeredToday: boolean; lastReply: ShootReply | null };
type ShootCard = {
  id: string;
  title: string;
  dueDate: string | null;
  lengthMin: number;
  status: "open" | "booked" | "done" | "cancelled";
  bookedStart: string | null;
  bookedEnd: string | null;
  people: ShootPerson[];
};
type ShootThreadItem =
  | { kind: "reply"; body: string; at: string }
  | { kind: "booked" | "reopened" | "cancelled"; title: string; detail: string | null; at: string };
type ShootBoard = {
  me: { answeredToday: boolean; thread: ShootThreadItem[] };
  team: { id: string; name: string }[];
  shoots: ShootCard[];
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange";
const PRIMARY = `min-h-11 w-full rounded-full bg-pm-orange px-4 text-sm font-medium text-[#F7F4EC] transition-transform active:scale-[0.98] disabled:opacity-50 ${FOCUS}`;
const CHIP = `min-h-11 rounded-full px-3 text-[13px] font-medium transition-transform active:scale-95 ${FOCUS}`;
const CHIP_ON = "bg-pm-orange text-[#F7F4EC]";
const CHIP_OFF = "bg-pm-grey-tint text-zinc-700";

function threadText(item: ShootThreadItem): string {
  if (item.kind === "reply") return item.body;
  if (item.kind === "booked") return `${item.title} is booked${item.detail ? `: ${item.detail}` : "."}`;
  if (item.kind === "reopened") return `${item.title} needs a new time. You'll get a notification when it's set.`;
  return `${item.title} is off.`;
}

/**
 * The content-shoot screen: your thread with PlateMaps (what you said, and the
 * bookings that came back), every shoot with each person's latest reply, and a
 * form to add one. The daily push lands here, under the check-in takeover
 * (PhoneShootCheckin) when today's answer is still owed.
 *
 * Nothing here books. Claude reads the replies on Calvin's laptop and books
 * with scripts/shoots.mjs; the booking arrives as a push and in the thread.
 */
export function PhoneShootsScreen({ initial, meId }: { initial: ShootBoard; meId: string }) {
  const [board, setBoard] = useState(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/shoots/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setText("");
      const next = await fetch("/api/shoots", { cache: "no-store" });
      if (next.ok) setBoard((await next.json()) as ShootBoard);
    } catch {
      setError("Didn't send. Try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="min-h-dvh pb-8">
      <div className="mx-4 rounded-2xl bg-white px-4 pb-5 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <h1 className="font-display mb-1 mt-2 text-[22px] font-semibold leading-tight tracking-tight text-zinc-900">
          Shoots
        </h1>
        <p className="mb-4 text-[13px] leading-snug text-zinc-500">
          Tell us your usual week, like classes and work, and anything that changes. Calvin plans the week from it. On a shoot day you&apos;ll get a check-in to confirm.
        </p>

        <PhoneSectionLabel>Your messages</PhoneSectionLabel>
        <div className="mb-3 flex flex-col gap-2 rounded-[16px] bg-[#F7F4EC] p-2.5" aria-live="polite">
          {board.me.thread.length === 0 ? (
            <p className="px-1 py-2 text-[13px] text-pm-grey-text">Nothing yet. Tell us your usual week.</p>
          ) : (
            board.me.thread.map((item, i) => {
              const mine = item.kind === "reply";
              return (
                <div key={`${item.at}-${i}`} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                  <div
                    className={`max-w-[85%] whitespace-pre-wrap rounded-[20px] px-3.5 py-2.5 text-[15px] leading-snug ${
                      mine ? "rounded-br-md bg-pm-orange text-[#F7F4EC]" : "rounded-bl-md bg-white text-zinc-800"
                    }`}
                  >
                    {threadText(item)}
                  </div>
                  <span className="mt-0.5 px-1 font-mono text-[11px] text-pm-grey-text">{messageTime(item.at)}</span>
                </div>
              );
            })
          )}
        </div>

        {error && (
          <p role="alert" className="mb-1.5 text-[13px] text-red-700">
            {error}
          </p>
        )}
        <div className="flex items-end gap-2">
          <label className="sr-only" htmlFor="shoot-reply">
            Your schedule
          </label>
          <textarea
            id="shoot-reply"
            rows={1}
            value={text}
            maxLength={MAX_SHOOT_REPLY}
            onChange={(e) => setText(e.target.value)}
            placeholder="Free MWF after 2, most weekends…"
            className={`max-h-32 min-h-11 flex-1 resize-none rounded-[22px] bg-[#F7F4EC] px-4 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-500 ${FOCUS}`}
          />
          <button
            type="button"
            aria-label="Send"
            disabled={sending || !text.trim()}
            onClick={() => void send()}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pm-orange text-[#F7F4EC] transition-transform active:scale-95 disabled:opacity-40 ${FOCUS}`}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        </div>
      </div>

      <div className="mx-4 mt-3 flex flex-col gap-3">
        {board.shoots.length === 0 ? (
          <div className="rounded-2xl bg-white px-4 py-5 text-[15px] text-zinc-500">No shoots yet. Add one below.</div>
        ) : (
          board.shoots.map((s) => <ShootCardView key={s.id} shoot={s} />)
        )}
      </div>

      <AddShoot team={board.team} meId={meId} onAdded={setBoard} />
    </div>
  );
}

function ShootCardView({ shoot }: { shoot: ShootCard }) {
  const answered = shoot.people.filter((p) => p.answeredToday).length;
  return (
    <section className="rounded-2xl bg-white px-4 py-4">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="font-display text-[18px] font-semibold leading-tight text-zinc-900">{shoot.title}</h2>
        {shoot.dueDate && <span className="shrink-0 font-mono text-[12px] text-zinc-500">due {dayLabel(shoot.dueDate)}</span>}
      </div>

      {shoot.status === "booked" && shoot.bookedStart && shoot.bookedEnd ? (
        <p className="mb-3 text-[15px] text-zinc-800">
          Booked:{" "}
          <span className="font-mono font-medium text-pm-orange-text">
            {formatBooking(new Date(shoot.bookedStart), new Date(shoot.bookedEnd))}
          </span>
        </p>
      ) : shoot.status === "done" ? (
        <p className="mb-3 text-[15px] text-zinc-500">Shot.</p>
      ) : (
        <p className="mb-3 text-[13px] text-zinc-500">
          <span className="font-mono">
            {answered}/{shoot.people.length}
          </span>{" "}
          answered today · <span className="font-mono">{shoot.lengthMin}</span> min
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {shoot.people.map((p) => (
          <li key={p.id} className="text-[14px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-mono text-zinc-800">@{p.name.toLowerCase()}</span>
              <span className="font-mono text-[11px] text-zinc-500">
                {p.lastReply ? messageTime(p.lastReply.at) : "waiting"}
              </span>
            </div>
            {p.lastReply && <p className="mt-0.5 text-[13px] leading-snug text-zinc-700">&ldquo;{p.lastReply.body}&rdquo;</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddShoot({
  team,
  meId,
  onAdded,
}: {
  team: { id: string; name: string }[];
  meId: string;
  onAdded: (b: ShootBoard) => void;
}) {
  const [title, setTitle] = useState("");
  const [people, setPeople] = useState(() => new Set<string>([meId]));
  const [due, setDue] = useState("");
  const [length, setLength] = useState(90);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/shoots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, peopleIds: [...people], dueDate: due || null, lengthMin: length }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg((body as { error?: string }).error ?? "Couldn't add it. Try again.");
        return;
      }
      onAdded(body as ShootBoard);
      setTitle("");
      setDue("");
      setPeople(new Set([meId]));
      setMsg("Added. Everyone on it gets asked the next time they open PlateMaps.");
    } catch {
      setMsg("Couldn't add it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const field = `w-full rounded-[10px] bg-[#F7F4EC] px-3 py-2.5 text-[15px] text-zinc-900 placeholder:text-zinc-500 ${FOCUS}`;

  return (
    <form onSubmit={add} className="mx-4 mt-3 rounded-2xl bg-white px-4 py-5">
      <PhoneSectionLabel>Add a shoot</PhoneSectionLabel>
      <label htmlFor="shoot-title" className="sr-only">
        Shoot name
      </label>
      <input
        id="shoot-title"
        value={title}
        maxLength={120}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Tamale reel"
        className={`${field} mb-3`}
      />
      <p className="mb-1.5 text-[13px] font-medium text-zinc-700">Who&apos;s needed</p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {team.map((t) => {
          const on = people.has(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setPeople((prev) => {
                  const next = new Set(prev);
                  if (next.has(t.id)) next.delete(t.id);
                  else next.add(t.id);
                  return next;
                })
              }
              className={`${CHIP} font-mono ${on ? CHIP_ON : CHIP_OFF}`}
            >
              @{t.name.toLowerCase()}
            </button>
          );
        })}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2">
        <label className="text-[13px] font-medium text-zinc-700">
          Due
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={`${field} mt-1 font-mono`} />
        </label>
        <label className="text-[13px] font-medium text-zinc-700">
          Length
          <select
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            className={`${field} mt-1 min-h-11 font-mono`}
          >
            {[30, 60, 90, 120, 180].map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="submit" disabled={busy || !title.trim() || people.size === 0} className={PRIMARY}>
        {busy ? "Adding…" : "Add shoot"}
      </button>
      {msg && (
        <p role="status" className="mt-2 text-[13px] text-zinc-500">
          {msg}
        </p>
      )}
    </form>
  );
}
