import { NextResponse } from "next/server";
import { getPostById, getPostFlavors } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";
import { dropTryNextCache, saveFlavorNote, scoreDescription } from "@/lib/postFlavors";

/**
 * A post's flavors, loaded when someone taps "Flavors?" on a card, not with the feed.
 *
 * Visibility is exactly `GET /api/posts/[id]`: `getPostById` with the viewer's id,
 * which hides the post (404) from anyone blocked either way. `canEdit` is true only
 * for the author; the POST below enforces that again on its own.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  const post = await getPostById(id, user?.id ?? null);
  if (!post) return NextResponse.json({ error: "Post not found." }, { status: 404 });
  const flavors = await getPostFlavors(id);
  if (!flavors) return NextResponse.json({ error: "No flavors for this post." }, { status: 404 });
  return NextResponse.json(
    { ...flavors, canEdit: !!user && post.userId === user.id, canRecalc: !!process.env.ANTHROPIC_API_KEY },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

/** The author describes the dish; the flavors are recalculated from that. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to do that." }, { status: 401 });

  const limited = await limitOrReject({
    scope: "post-flavors:user",
    key: user.id,
    max: 20,
    windowMinutes: 60,
  });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const raw = (body as { description?: unknown } | null)?.description;
  const description = typeof raw === "string" ? raw.trim() : "";
  if (description.length < 3 || description.length > 400) {
    return NextResponse.json({ error: "Describe the dish in 3 to 400 characters." }, { status: 400 });
  }

  const { id } = await params;
  const post = await getPostById(id, user.id);
  if (!post) return NextResponse.json({ error: "Post not found." }, { status: 404 });
  if (post.userId !== user.id) {
    return NextResponse.json({ error: "Only the author can change this." }, { status: 403 });
  }

  const s = await scoreDescription(post.dishName ?? "", post.restaurant ?? "", description);
  if (!s) return NextResponse.json({ error: "Recalculating isn't available right now." }, { status: 503 });

  await saveFlavorNote(id, description, s);
  await dropTryNextCache(user.id);

  const flavors = await getPostFlavors(id);
  if (!flavors) return NextResponse.json({ error: "No flavors for this post." }, { status: 404 });
  return NextResponse.json({ ...flavors, canEdit: true, canRecalc: true });
}
