"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNotifications, type NotificationRow } from "@/lib/notifications";
import { NavCount } from "@/components/NavDot";
import { Dialog } from "@/components/feed/Dialog";
import { BellIcon } from "@/components/icons";
import {
  PlateDetailSheet,
  type CommentVotePatch,
  type DetailComment,
  type PostVotePatch,
} from "@/components/PlateDetailSheet";
import type { ShelfPost } from "@/components/ProfileShelves";
import { useOnPhone } from "@/lib/useOnPhone";
import { avatarPalette, initials, relativeTime } from "@/lib/format";
import { UpvotersSheet } from "@/components/feed/UpvotersSheet";
import { ShimmerImage } from "@/components/ShimmerImage";
import { GlassSwitch } from "@/components/mobile/GlassSwitch";

/**
 * The platter: top-right of the feed's tabs row and of the profile. A badge
 * counts unread rows; tapping opens the list of what other people did to your
 * plates plus incoming friend requests. Unread rows stay pinned under "New"
 * until that row is clicked, then drop into "Earlier" and the count goes down
 * by one. Opening the list alone reads nothing. Rows, read state and the
 * count all come from lib/notifications.ts, the same store the nav's Profile
 * count reads, so the two can never disagree.
 *
 * Data comes from /api/notifications, which is author-scoped (see its header):
 * upvotes are grouped per plate here ("Carson and 3 others upvoted…") and
 * tapping one opens the "Upvoted by" sheet over the list; hearts name the
 * sender only to you. Nothing is invented — if the data layer has no row for
 * it, it does not appear.
 */

type Row = NotificationRow;

type Filter = "all" | "comments" | "likes" | "friends";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "comments", label: "Comments" },
  { value: "likes", label: "Likes" },
  { value: "friends", label: "Friends" },
];

/**
 * The plate a row is about, small at the right edge. A plate with no photo
 * gets a warm tone block instead (DESIGN.md: never a gray box or an icon),
 * picked from the post id so the same plate keeps the same tone.
 */
function PlateThumb({ postId, url }: { postId: string; url?: string }) {
  if (url) {
    return (
      <span className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-[10px]">
        <ShimmerImage src={url} alt="" sizes="44px" className="object-cover" />
      </span>
    );
  }
  let hash = 0;
  for (let i = 0; i < postId.length; i++) hash = (hash * 31 + postId.charCodeAt(i)) >>> 0;
  return (
    <span
      aria-hidden="true"
      className="block h-11 w-11 shrink-0 rounded-[10px]"
      style={{ background: `var(--pm-tone-${(hash % 3) + 1})` }}
    />
  );
}

function Face({ name }: { name?: string }) {
  if (!name) {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-pm-grey-tint text-pm-charcoal">
        <BellIcon className="h-5 w-5" />
      </span>
    );
  }
  return (
    <span
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-mono text-[12px] font-medium text-white ${avatarPalette(name).avatarBg}`}
    >
      {initials(name)}
    </span>
  );
}

export function NotificationCenter({
  className = "",
  onOpenChange,
}: {
  className?: string;
  /** The list opened or closed: it covers the clock, and the night map colours that. */
  onOpenChange?: (open: boolean) => void;
}) {
  const { signedIn, loaded, rows, badgeCount, acknowledge, reload, markRead, markAllRead, dismiss } =
    useNotifications();
  const onPhone = useOnPhone();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [mounted, setMounted] = useState(false);
  const [plate, setPlate] = useState<ShelfPost | null>(null);
  const [voters, setVoters] = useState<{ postId: string; subject?: string } | null>(null);

  // Portal target only exists after mount.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const visible = rows.filter((r) =>
    filter === "all"
      ? true
      : filter === "comments"
        ? r.kind === "comment"
        : filter === "likes"
          ? r.kind === "heart" || r.kind === "upvote"
          : r.kind === "friend",
  );
  const fresh = visible.filter((r) => r.unread);
  const earlier = visible.filter((r) => !r.unread);

  // Opening refreshes the list but reads nothing: a row is read when it is
  // clicked (markRead), or by "Mark all read".
  // It does spend the count badges, though (bell and Profile slot): once now
  // for what is listed, and again for anything the refresh brings in.
  const openCenter = () => {
    setOpen(true);
    onOpenChange?.(true);
    acknowledge();
    void reload().then(acknowledge);
  };

  /* Your plate opens in the same sheet the profile uses, over the list, so
     closing it lands back on the notifications. */
  const openPlate = async (postId: string) => {
    try {
      const res = await fetch(`/api/posts/${postId}`, { cache: "no-store" });
      if (res.ok) setPlate(((await res.json()) as { post: ShelfPost }).post);
    } catch {}
  };

  const respond = async (row: Row, action: "accept" | "decline") => {
    markRead(row);
    dismiss(row.key);
    try {
      await fetch("/api/friends/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: row.requestId, action }),
      });
    } catch {}
  };

  if (!signedIn) return null;

  const label =
    badgeCount > 0 ? `Notifications, ${badgeCount} new` : "Notifications";

  const renderRow = (r: Row) => {
    const body = (
      <>
        <Face name={r.who} />
        <p className="min-w-0 flex-1 text-[13.5px] leading-snug text-pm-charcoal">
          {r.who && <span className="font-semibold">{r.who} </span>}
          {r.text}{" "}
          <span className="font-mono text-[11px] text-zinc-500">
            {relativeTime(r.at)}
          </span>
        </p>
        {r.postId && <PlateThumb postId={r.postId} url={r.thumbUrl} />}
      </>
    );
    return (
      <li
        key={r.key}
        className={`flex items-center gap-3 px-4 py-2.5 ${r.unread ? "bg-pm-orange-tint/50" : ""}`}
      >
        {r.postId ? (
          <button
            type="button"
            onClick={() => {
              markRead(r);
              if (r.kind === "upvote") setVoters({ postId: r.postId!, subject: r.subject });
              else void openPlate(r.postId!);
            }}
            aria-label={r.unread ? `New: ${r.who ? `${r.who} ` : ""}${r.text}` : undefined}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"
          >
            {body}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">{body}</div>
        )}
        {r.kind === "friend" && (
          <span className="flex shrink-0 gap-1.5">
            <button
              type="button"
              onClick={() => respond(r, "accept")}
              className="min-h-11 rounded-full bg-pm-orange px-4 text-[12px] font-semibold text-white"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={() => respond(r, "decline")}
              className="min-h-11 rounded-full bg-pm-grey-tint px-4 text-[12px] font-semibold text-pm-charcoal"
            >
              Hide
            </button>
          </span>
        )}
      </li>
    );
  };

  /* The shared "screen" dialog: back arrow below the status bar, swipe right
     to leave, same as the comments screen. */
  const overlay =
    open && mounted
      ? createPortal(
          <div className="relative z-[60]">
            <Dialog
              title="Notifications"
              variant="screen"
              onClose={() => {
                setOpen(false);
                onOpenChange?.(false);
              }}
              headerFloat={
                <GlassSwitch
                  label="Show"
                  options={FILTERS}
                  active={filter}
                  onChange={setFilter}
                />
              }
              headerBelow={
                onPhone ? undefined : (
                  <div className="flex gap-1.5 pt-2.5">
                    {FILTERS.map((f) => (
                      <button
                        key={f.value}
                        type="button"
                        onClick={() => setFilter(f.value)}
                        aria-pressed={filter === f.value}
                        className={`min-h-9 rounded-full px-3 text-[12px] font-medium ${filter === f.value ? "bg-pm-charcoal text-white" : "bg-pm-grey-tint text-pm-charcoal"}`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )
              }
            >
              <div className="mx-auto w-full max-w-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                {visible.length === 0 ? (
                  <p className="px-4 py-10 text-center text-[13px] text-pm-grey-text">
                    {loaded
                      ? "Nothing here yet. Comments, upvotes and friend requests land here."
                      : "Loading…"}
                  </p>
                ) : (
                  <>
                    {fresh.length > 0 && (
                      <>
                        <div className="flex items-center justify-between px-4 pt-1.5">
                          <h3 className="text-[13px] font-semibold text-pm-charcoal">New</h3>
                          <button
                            type="button"
                            onClick={markAllRead}
                            className="-mr-2 min-h-11 rounded-full px-2 text-[12px] font-medium text-pm-orange-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange"
                          >
                            Mark all read
                          </button>
                        </div>
                        <ul>{fresh.map(renderRow)}</ul>
                      </>
                    )}
                    {earlier.length > 0 && (
                      <>
                        <h3 className="px-4 pb-1 pt-4 text-[13px] font-semibold text-pm-charcoal">
                          Earlier
                        </h3>
                        <ul>{earlier.map(renderRow)}</ul>
                      </>
                    )}
                  </>
                )}
              </div>
            </Dialog>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={openCenter}
        aria-label={label}
        data-notification-button
        className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-pm-charcoal active:bg-pm-grey-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange ${className || "-mr-2 ml-auto"}`}
      >
        <BellIcon className="h-6 w-6" />
        <NavCount count={badgeCount} className="absolute right-[3px] top-[5px]" />
      </button>
      {overlay}
      {voters && (
        <UpvotersSheet
          postId={voters.postId}
          subject={voters.subject}
          onClose={() => setVoters(null)}
        />
      )}
      {plate &&
        mounted &&
        createPortal(
          <div className="relative z-[70]">
            <PlateDetailSheet
              post={plate}
              onClose={() => setPlate(null)}
              onCommentAdded={(comment: DetailComment) =>
                setPlate((p) =>
                  p ? { ...p, comments: [...(p.comments ?? []), comment] } : p,
                )
              }
              onCommentVoted={(commentId: string, patch: CommentVotePatch) =>
                setPlate((p) =>
                  p
                    ? {
                        ...p,
                        comments: (p.comments ?? []).map((c) =>
                          c.id === commentId ? { ...c, ...patch } : c,
                        ),
                      }
                    : p,
                )
              }
              onVoted={(patch: PostVotePatch) =>
                setPlate((p) => (p ? { ...p, ...patch } : p))
              }
            />
          </div>,
          document.body,
        )}
    </>
  );
}
