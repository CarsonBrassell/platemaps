import { NextResponse } from "next/server";
import { put, del } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { getCurrentUser } from "@/lib/session";
import { MAX_UPLOAD_BYTES, isStoredPhotoUrl, looksLikeJpeg, storedPhotoOwner } from "@/lib/photos";
import { limitOrReject } from "@/lib/rateLimit";
import { checkPhoto } from "@/lib/photoModeration";
import { spendOk } from "@/lib/spendGuard";

export const maxDuration = 30;

/**
 * The one door photos go through on their way to the blob store.
 *
 * The bytes pass through this function rather than going straight from the
 * browser to the store, which costs a hop but buys the two things that hop is
 * for: the store's write token never reaches a client, and nothing lands in
 * the bucket that wasn't signed in and checked first. A 1080px capture is
 * ~150KB, so the hop is cheap and stays well inside the request body limit —
 * if photos ever get big enough for that to stop being true, this is the
 * place that becomes a client-side upload with a scoped token.
 *
 * The pathname carries the owner and a UUID. The UUID is what makes the URL
 * unguessable, which matters because the store is public: an address handed
 * out is an address that works, so `photos_public` decides who is *told* a
 * URL, never who could fetch one they already have. See the note on
 * `photosPublic` in lib/db.ts.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to add a photo." }, { status: 401 });
  }

  const limited = await limitOrReject({
    scope: "blob-upload:user",
    key: user.id,
    max: 30,
    windowMinutes: 60,
  });
  if (limited) return limited;

  // Refused before the body is parsed: formData() buffers all of it. The extra
  // 64KB is the multipart wrapping around the file.
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "That image is too large." }, { status: 413 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "No image provided." }, { status: 400 });
  }
  // Both writers encode JPEG and nothing else does; anything else is either a
  // bug or a forged request, and neither should be able to fill the bucket.
  if (file.type !== "image/jpeg") {
    return NextResponse.json({ error: "Photos have to be JPEG." }, { status: 415 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "That image is too large." }, { status: 413 });
  }

  // file.type is the caller's word for it; the bytes are the evidence.
  if (!looksLikeJpeg(new Uint8Array(await file.slice(0, 3).arrayBuffer()))) {
    return NextResponse.json({ error: "Photos have to be JPEG." }, { status: 415 });
  }

  const folder = form?.get("kind") === "avatar" ? "avatars" : "posts";

  // Cost guard for the whole app (the per-user limit above only stops one
  // account): uploads and bytes stored, each with a ceiling and a breaker.
  if (!(await spendOk("blob")) || !(await spendOk("blob-bytes", file.size))) {
    return NextResponse.json(
      { error: "Photo uploads are paused for a bit. Try again later." },
      { status: 503 },
    );
  }

  // Food-only (posts) and safe-only (avatars), checked before anything is stored.
  const verdict = await checkPhoto(
    new Uint8Array(await file.arrayBuffer()),
    folder === "avatars" ? "avatar" : "post",
  );
  if (!verdict.ok) {
    const status = verdict.reason === "unavailable" ? 503 : 422;
    return NextResponse.json({ error: verdict.message, code: verdict.reason }, { status });
  }

  try {
    const { url } = await put(`${folder}/${user.id}/${randomUUID()}.jpg`, file, {
      access: "public",
      contentType: "image/jpeg",
    });
    return NextResponse.json({ url });
  } catch (error) {
    /* Logged, not swallowed. This catch used to be bare, and it cost an
       afternoon: every upload in production was failing and the only evidence
       anywhere was a 502 and "Couldn't save that photo" on a phone. The actual
       reason was one sentence long and the store had been saying it the whole
       time — "Cannot use public access on a private store" — because a second
       blob store had been connected to the project and taken over
       BLOB_READ_WRITE_TOKEN, pointing writes at an empty private bucket while
       every existing photo lived in the public one.
       A blob failure is infrastructure, not user error, so it belongs in the
       function logs where it can be read. */
    console.error("[blob/upload] put failed", error);
    /* The composer still holds the JPEG either way — a draft is the blob in
       memory, not a thing in the store — so a failure here costs the press of
       Post, not the post. */
    return NextResponse.json({ error: "Couldn't save that photo. Try again." }, { status: 502 });
  }
}

/**
 * Takes a photo back out of the store.
 *
 * `uploadPhotos` calls this to roll back a partly-uploaded post: if the third
 * of four photos fails, the two that landed belong to a post that will never
 * exist, and they have to go before the error reaches anyone.
 *
 * The ownership check is the pathname, not a database read. Every upload is
 * written to `<folder>/<userId>/<uuid>.jpg` by the POST above, so a URL whose
 * path does not carry the caller's own id is not theirs to delete — and
 * nothing else can put a file in that shape. Without it this is an endpoint
 * for deleting any photo on the app whose URL you happen to know.
 */
export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const limited = await limitOrReject({
    scope: "blob-delete:user",
    key: user.id,
    max: 60,
    windowMinutes: 60,
  });
  if (limited) return limited;

  const { url } = (await req.json().catch(() => ({}))) as { url?: unknown };
  if (typeof url !== "string" || !isStoredPhotoUrl(url)) {
    return NextResponse.json({ error: "Not a stored photo." }, { status: 400 });
  }
  if (storedPhotoOwner(url) !== user.id) {
    return NextResponse.json({ error: "That isn't your photo." }, { status: 403 });
  }

  try {
    await del(url);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[blob/upload] del failed", error);
    return NextResponse.json({ error: "Couldn't remove that photo." }, { status: 502 });
  }
}
