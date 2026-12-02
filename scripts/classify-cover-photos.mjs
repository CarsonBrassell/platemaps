/**
 * Labels each restaurant cover photo as food or not, into `photo_labels`.
 *
 * Discover's bare grid shows restaurants whose cover is a plate of food ahead
 * of ones whose cover is a storefront, a dining room, a sign or a crowd
 * (lib/discover.ts). This is where that knowledge comes from.
 *
 * The model is CLIP (ViT-B/32), run locally through transformers.js, zero-shot
 * against a handful of written descriptions. It is free per photo and needs no
 * API key, which is why it was chosen over a billed vision call: ~2,200 covers
 * label in a few minutes on a laptop, and re-running after a data refresh costs
 * nothing. A drink counts as food: a latte or a cocktail on a coffee shop's or
 * a bar's cover is the thing they serve, which is the point.
 *
 * Not a project dependency, because it pulls in onnxruntime (~100 MB) that
 * every Vercel build would then install. Install it for the run only:
 *
 *   npm i --no-save @huggingface/transformers
 *   node --env-file=.env.local scripts/classify-cover-photos.mjs [--limit N] [--relabel] [--dry]
 *
 * Only labels URLs it has not labeled before, unless --relabel. Writes nothing
 * with --dry; prints each verdict instead.
 */
import { neon } from "@neondatabase/serverless";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const limitArg = args.indexOf("--limit");
const LIMIT = limitArg >= 0 ? Number(args[limitArg + 1]) : null;
const DRY = flag("--dry");
const RELABEL = flag("--relabel");
const CONCURRENCY = 4;
const MODEL = "Xenova/clip-vit-base-patch32";

const FOOD = [
  "a close-up photo of a plate of food",
  "a photo of a meal on a table",
  "a photo of a dessert or pastry",
  "a photo of a drink, coffee or cocktail",
  "a photo of food held in a hand",
  "a photo of a pizza, burger, sandwich or tacos",
  "a photo of a dish of food with a restaurant in the background",
];
const OTHER = [
  "a photo of a restaurant dining room interior",
  "a photo of a building exterior or storefront",
  "a photo of a sign or logo",
  "a photo of people sitting or standing",
  "a photo of a menu",
  "a photo of a bar counter or kitchen",
];

let pipeline;
try {
  ({ pipeline } = await import("@huggingface/transformers"));
} catch {
  console.error("Needs @huggingface/transformers: npm i --no-save @huggingface/transformers");
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

/** Yelp's 600px copy downloads in a third of the time and is plenty for CLIP's 224px input. */
const smaller = (url) => url.replace(/(\.fl\.yelpcdn\.com\/bphoto\/[^/]+\/)o\.jpg$/, "$1l.jpg");

const rows = await sql.query(
  `SELECT r.photo AS url FROM restaurants r
    ${RELABEL ? "" : "LEFT JOIN photo_labels p ON p.url = r.photo"}
    WHERE r.photo IS NOT NULL ${RELABEL ? "" : "AND p.url IS NULL"}
      AND r.id = (SELECT min(r2.id) FROM restaurants r2 WHERE r2.photo = r.photo)
    -- Covers the app can show today first (our own Blob store and public/;
    -- third-party ones are hidden, see SHOW_THIRD_PARTY_PHOTOS in lib/db.ts).
    ORDER BY (r.photo LIKE '%.public.blob.vercel-storage.com/%' OR r.photo LIKE '/%') DESC
    ${LIMIT ? `LIMIT ${Number(LIMIT)}` : ""}`,
);
console.log(`${rows.length} photo(s) to label${DRY ? " (dry run)" : ""}`);
if (!rows.length) process.exit(0);

const classify = await pipeline("zero-shot-image-classification", MODEL);
const labels = [...FOOD, ...OTHER];

let done = 0;
let food = 0;
let failed = 0;
const pending = [];

async function flush() {
  if (DRY || !pending.length) return;
  const batch = pending.splice(0);
  await sql.query(
    `INSERT INTO photo_labels (url, food, label, model)
       SELECT * FROM unnest($1::text[], $2::real[], $3::text[], $4::text[])
     ON CONFLICT (url) DO UPDATE
       SET food = EXCLUDED.food, label = EXCLUDED.label, model = EXCLUDED.model, labeled_at = now()`,
    [batch.map((b) => b.url), batch.map((b) => b.food), batch.map((b) => b.label), batch.map(() => MODEL)],
  );
}

async function one(url) {
  try {
    const scores = await classify(smaller(url), labels);
    const p = scores.filter((s) => FOOD.includes(s.label)).reduce((sum, s) => sum + s.score, 0);
    const label = scores[0].label.replace(/^a (close-up )?photo of (a |an )?/, "");
    if (p >= 0.5) food++;
    if (DRY) console.log(p.toFixed(2), label.padEnd(36), url);
    pending.push({ url, food: p, label });
  } catch (e) {
    failed++;
    if (DRY) console.log("fail", url, e.message);
  }
  done++;
  if (done % 100 === 0) {
    await flush();
    console.log(`${done}/${rows.length} labeled, ${food} food, ${failed} failed`);
  }
}

const queue = rows.map((r) => r.url);
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) await one(queue.shift());
  }),
);
await flush();
console.log(`Done: ${done} labeled, ${food} food (${Math.round((100 * food) / Math.max(1, done - failed))}%), ${failed} failed.`);
