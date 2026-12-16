import { NextResponse } from "next/server";
import { getPostById, deletePost, getUserPublicPosts } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";
import { cachedJson } from "@/lib/httpCache";
import { invalidateRestaurantPage } from "@/lib/restaurantPage";
import { isAdminUser } from "@/lib/adminGate";

/**
 * A single post by id, for the case a deep link (a share, or a bubble on the
 * map) points at a post that's fallen out of Discover's top-N ranked slice.
 * Not itself a discovery surface — nothing lists posts through this route,
 * it only resolves one already-known id.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  const { id } = await params;
  const post = await getPostById(id, user?.id ?? null);
  if (!post) {
    return NextResponse.json({ error: "Post not found." }, { status: 404 });
  }
  // Whether the viewer voted rides on the row, so never shared; the ETag
  // still saves the body when nothing changed.
  // `posts` is the same row as a one-item list, the shape `usePostFeed`
  // reads, so the phone profile can open a plate as the feed's own card
  // (PhoneProfilePostScreen) with the feed's own handlers.
  //
  // `?author=1` (Calvin, 2026-12-15: open someone's post and scroll down to
  // see all their posts) appends the author's other public posts, newest
  // first, after the tapped one. getPostById above already said no when a
  // block stands between viewer and author, so nothing leaks past it, and
  // getUserPublicPosts is the same public-history query the profile uses.
  if (new URL(req.url).searchParams.get("author") === "1") {
    const rest = (await getUserPublicPosts(post.userId, user?.id ?? null)).filter(
      (p) => p.id !== post.id
    );
    return cachedJson(req, { post, posts: [post, ...rest] }, { scope: "private" });
  }
  return cachedJson(req, { post, posts: [post] }, { scope: "private" });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to delete posts." }, { status: 401 });
  }

  const limited = await limitOrReject({
    scope: "post-delete:user",
    key: user.id,
    max: 60,
    windowMinutes: 60,
  });
  if (limited) return limited;

  const { id } = await params;
  const post = await getPostById(id);
  if (!post) {
    return NextResponse.json({ error: "Post not found." }, { status: 404 });
  }
  // An admin (lib/adminGate.ts) may delete anyone's post, by session id.
  if (post.userId !== user.id && !isAdminUser(user.id)) {
    return NextResponse.json(
      { error: "You can only delete your own posts." },
      { status: 403 }
    );
  }

  await deletePost(id);
  // The restaurant page it counted toward is cached (lib/restaurantPage.ts).
  invalidateRestaurantPage(post.restaurantId);
  return NextResponse.json({ ok: true });
}
