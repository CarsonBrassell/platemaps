"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/feed/Dialog";
import { CommentsScreen } from "@/components/feed/CommentsScreen";
import { usePostFeed } from "@/components/feed/usePostFeed";
import { PhoneFeedPostCard } from "@/components/mobile/PhoneFeedPostCard";
import { useAuth } from "@/lib/auth";

/**
 * A plate tapped on someone's phone profile, drawn exactly as the feed draws
 * it (Calvin, 2026-12-14: "show how it looks if looking at it from the feed").
 *
 * It used to open `PlateDetailSheet`, a separate layout of the same post. Now
 * it is the shipped `PhoneFeedPostCard` on the feed's cream ground, inside the
 * full-screen `Dialog` the comments screen already uses, so the back arrow,
 * Escape and the swipe away behave like every other phone screen.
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

  const renderCard = (p: NonNullable<typeof post>) => (
            <PhoneFeedPostCard
              key={p.id}
              post={p}
              currentUserId={account?.id ?? null}
              surface="discover"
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
      <Dialog title={title} onClose={onClose} variant="screen" background="#F7F4EC">
        <div className="px-3 pb-24 pt-3">
          {feed.loadError ? (
            <p className="rounded-2xl bg-white px-5 py-8 text-center text-sm text-zinc-500">
              Couldn&apos;t load this plate.
            </p>
          ) : !post ? (
            <div className="h-80 animate-pulse rounded-2xl bg-white" aria-label="Loading plate" />
          ) : (
            <>
              {renderCard(post)}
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
