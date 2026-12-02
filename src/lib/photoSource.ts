/**
 * Picks a photo file sized for the box it is drawn in.
 *
 * Measured 2026-12-02: photos were most of what a page downloaded. Discover's
 * first screen pulled 1.49 MB of images on desktop and 720 KB on a phone,
 * because every photo was the original file. Through this, the same screens
 * fetch 574 KB and 248 KB. Two sources account for nearly all photos:
 *
 * - **Yelp covers** (`…/bphoto/<id>/o.jpg`, 95% of restaurant photos, hidden
 *   for now by SHOW_THIRD_PARTY_PHOTOS in lib/db.ts). `o` is the original,
 *   usually 1000px wide and ~113 KB of JPEG.
 * - **Post photos** in our Blob store, written at 1080px (~180 KB) by
 *   lib/image.ts.
 *
 * Both hosts are already allowed through `/_next/image`
 * (`images.remotePatterns` in next.config.ts), so both go through it: the
 * browser gets a WebP at the width its `sizes` calls for, typically a quarter
 * of the bytes. Tiny slots that can never need more than 600px (`small`) skip
 * the optimizer for Yelp's own 600px `l.jpg`, which costs nothing to make.
 *
 * Any other host is returned as is: those URLs come from thousands of
 * restaurant sites the optimizer must never be opened to (SECURITY-FINDINGS
 * #6). `ShimmerImage` falls back to the untouched URL if a sized one fails, so
 * a bad guess here costs one extra request, never a missing photo.
 */

export type PhotoSource = { src: string; srcSet?: string };

const YELP_ORIGINAL = /^(https:\/\/s3-media\d*\.fl\.yelpcdn\.com\/bphoto\/[^/]+\/)o\.jpg$/;
const BLOB_HOST = /\.public\.blob\.vercel-storage\.com$/;

/** Widths `/_next/image` accepts by default (from deviceSizes + imageSizes). */
const WIDTHS = [256, 384, 640, 828, 1080];

function optimized(url: string, width: number): string {
  return `/_next/image?url=${encodeURIComponent(url)}&w=${width}&q=75`;
}

export function photoSource(url: string, { small = false }: { small?: boolean } = {}): PhotoSource {
  const yelp = YELP_ORIGINAL.exec(url);
  if (yelp && small) return { src: `${yelp[1]}l.jpg` };

  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return { src: url };
  }
  if (yelp || BLOB_HOST.test(host)) {
    return {
      src: optimized(url, 640),
      srcSet: WIDTHS.map((w) => `${optimized(url, w)} ${w}w`).join(", "),
    };
  }
  return { src: url };
}
