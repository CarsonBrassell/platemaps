"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/feed/Dialog";
import { CommentsScreen } from "@/components/feed/CommentsScreen";
import { usePostFeed } from "@/components/feed/usePostFeed";
import { PhoneFeedPostCard } from "@/components/mobile/PhoneFeedPostCard";
import { useAuth } from "@/lib/auth";
import { setStatusBarOnDark } from "@/lib/nativeChrome";

/**
 * A plate tapped on someone's phone profile, drawn exactly as the feed draws
 * it (Calvin, 2026-12-14: "show how it looks if looking at it from the feed").
 *
 * It used to open `PlateDetailSheet`, a separate layout of the same post. Now
 * it is the shipped `PhoneFeedPostCard` on the feed's cream ground, inside the
 * full-screen `Dialog` the comments screen already uses, so the back arrow,
 * Escape and the swipe away behave like every other phone screen.
 *
 * A post with a photo opens on it: the photo is the top of the screen, behind
 * the clock, with Back on it, like the restaurant page. One without keeps the
 * plain header (Calvin, 2026-12-21). Only the first card; "More from" below are
 * the feed's cards untouched.
 *
 * The card's handlers come from `usePostFeed` pointed at the single-post
 * route, so votes, saves, share, comments and the admin delete are the feed's
 * own code paths rather than copies. `onChanged` hands the live post back so
 * the profile mosaic underneath stays in step (counts, a deleted plate).
 */
export function PhoneProfilePostScreen({
  postId,
  onClose,
  onDeleted,
  onDelete,
  onVoted,
}: {
  postId: string;
  onClose: () => void;
  onDeleted?: (postId: string) => void;
  /** The owner's own delete (their profile already has one, with its own
      rollback); when given, the card's delete goes there instead. */
  onDelete?: (postId: string) => void;
  /** Vote counts changed here, so the grid underneath can follow. */
  onVoted?: (patch: {
    upvotedByMe: boolean;
    downvotedByMe: boolean;
    upvoteCount: number;
    downvoteCount: number;
  }) => void;
}) {
  const { account } = useAuth();
  /* `?author=1`: the tapped plate first, then the rest of that person's
     plates underneath, so you can keep scrolling through everything they
     posted (Calvin, 2026-12-15). */
  const feed = usePostFeed({ endpoint: `/api/posts/${postId}?author=1` });
  const post = feed.posts?.find((p) => p.id === postId) ?? null;
  const more = feed.posts?.filter((p) => p.id !== postId) ?? [];
  const [commentsId, setCommentsId] = useState<string | null>(null);
  const commentsPost = commentsId ? feed.posts?.find((p) => p.id === commentsId) ?? null : null;

  /* The first card can turn into a notice (hidden, reported, blocked), and
     white Back needs a photo under it. */
  const [notice, setNotice] = useState(false);
  /* Most posts have a photo, so the wait is drawn as one. */
  const onPhoto =
    !feed.loadError &&
    !notice &&
    (!post || post.media.length > 0 || !!post.courses?.some((c) => c.media.length > 0));

  /* White clock while the photo is behind it, as in PhoneDetailHero. */
  const firstRef = useRef<HTMLDivElement>(null);
  const commentsOpen = commentsId !== null;
  useEffect(() => {
    const photo = firstRef.current?.querySelector("article")?.firstElementChild;
    if (!onPhoto || commentsOpen || !photo) return;
    const watch = new IntersectionObserver(
      ([entry]) => void setStatusBarOnDark(entry.isIntersecting),
      { rootMargin: "0px 0px -95% 0px" },
    );
    watch.observe(photo);
    return () => {
      watch.disconnect();
      void setStatusBarOnDark(false);
    };
  }, [onPhoto, commentsOpen, post?.id]);

  /* The hook drops a deleted post from its list; the profile follows. */
  useEffect(() => {
    if (feed.posts && !feed.posts.some((p) => p.id === postId)) {
      onDeleted?.(postId);
      onClose();
    }
  }, [feed.posts, postId, onDeleted, onClose]);

  const up = post?.upvoteCount, down = post?.downvoteCount;
  const upMine = post?.upvotedByMe, downMine = post?.downvotedByMe;
  const onVotedRef = useRef(onVoted);
  useEffect(() => {
    onVotedRef.current = onVoted;
  });
  useEffect(() => {
    if (up === undefined || down === undefined) return;
    onVotedRef.current?.({
      upvoteCount: up,
      downvoteCount: down,
      upvotedByMe: !!upMine,
      downvotedByMe: !!downMine,
    });
  }, [up, down, upMine, downMine]);

  const renderCard = (p: NonNullable<typeof post>, first = false) => (
            <PhoneFeedPostCard
              key={p.id}
              post={p}
              currentUserId={account?.id ?? null}
              surface="discover"
              bleed={first && onPhoto}
              onNotice={first ? setNotice : undefined}
              reactPoints={feed.reactPoints[p.id] ?? null}
              onVote={feed.vote}
              onSave={feed.save}
              onShare={feed.share}
              onOpenComments={(id: string) => setCommentsId(id)}
              onDelete={
                onDelete
                  ? (id: string) => {
                      onDelete(id);
                      onClose();
                    }
                  : feed.remove
              }
              onRequireSignIn={() => feed.setBanner("Sign in to join in — it takes a second.")}
            />
  );

  const title = post?.dishName ?? post?.restaurant ?? "Plate";

  return (
    <>
      <Dialog
        title={title}
        onClose={onClose}
        variant="screen"
        background="#F7F4EC"
        look={onPhoto ? "photo" : undefined}
      >
        <div className={`px-3 pb-24 ${onPhoto ? "" : "pt-3"}`}>
          {feed.loadError ? (
            <p className="rounded-2xl bg-white px-5 py-8 text-center text-sm text-zinc-500">
              Couldn&apos;t load this plate.
            </p>
          ) : !post ? (
            <div className="relative -mx-3 aspect-[3/4]" aria-label="Loading plate">
              <div className="h-full animate-pulse bg-[var(--pm-tone-2)]" />
              <div
                className="absolute inset-x-0 top-0 h-[calc(9.5rem+env(safe-area-inset-top))]"
                style={{ background: "linear-gradient(rgba(0,0,0,.55), rgba(0,0,0,0))" }}
              />
            </div>
          ) : (
            <>
              <div ref={firstRef} className={onPhoto ? "-mx-3" : ""}>
                {renderCard(post, true)}
              </div>
              {more.length > 0 && (
                <>
                  <p className="mono-label mt-8 mb-3 px-1 text-[color:var(--pm-grey-text)]">
                    More from {post.authorName}
                  </p>
                  <div className="space-y-3">{more.map((p) => renderCard(p))}</div>
                </>
              )}
            </>
          )}
          {feed.banner && (
            <p role="status" className="mt-3 px-1 text-center text-sm text-zinc-600">
              {feed.banner}
            </p>
          )}
        </div>
      </Dialog>
      {commentsPost && (
        <CommentsScreen
          post={commentsPost}
          currentUserId={account?.id ?? null}
          onClose={() => setCommentsId(null)}
          onSubmit={feed.comment}
          onVoteComment={feed.voteComment}
          reactPoints={feed.commentReactPoints}
        />
      )}
    </>
  );
}
