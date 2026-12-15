// Read-only: run db.ts's real TRENDING_SCORE text (as check-feed-order extracts it) on live posts.
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import * as F from "../../src/lib/feedSort.ts";
const src = readFileSync("src/lib/db.ts", "utf8");
const body = src.slice(src.indexOf("const TRENDING_NET ="), src.indexOf("export const FEED_PAGE_SIZE"));
const expr = new Function("TRENDING_COMMENT_WEIGHT","TRENDING_EDGE","TRENDING_GRAVITY","TRENDING_WINDOW_HOURS",
  body + "; return TRENDING_SCORE;")(F.TRENDING_COMMENT_WEIGHT, F.TRENDING_EDGE, F.TRENDING_GRAVITY, F.TRENDING_WINDOW_HOURS);
const sql = neon(process.env.DATABASE_URL);
const rows = await sql.query(`SELECT p.dish_name, p.restaurant, p.created_at,
   COALESCE(uv.count,0)+p.upvote_boost-COALESCE(dv.count,0) AS net, ${expr} AS s
 FROM posts p
 LEFT JOIN (SELECT post_id, count(*) FROM post_upvotes GROUP BY post_id) uv ON uv.post_id=p.id
 LEFT JOIN (SELECT post_id, count(*) FROM post_downvotes GROUP BY post_id) dv ON dv.post_id=p.id
 WHERE p.meal_id IS NULL AND p.created_at > $1::timestamptz - interval '60 days'
 ORDER BY s DESC LIMIT 10`, [new Date().toISOString()]);
let maxErr = 0;
rows.forEach((r, i) => { const age = (Date.now() - new Date(r.created_at)) / 3.6e6;
  const js = F.trendingScore({ up: Number(r.net), down: 0, ageHours: age }); maxErr = Math.max(maxErr, Math.abs(js / r.s - 1));
  console.log(`${i+1}. +${r.net} ${(age/24).toFixed(1)}d ${(r.dish_name||"").slice(0,26)} @ ${(r.restaurant||"").slice(0,22)}`); });
console.log("max SQL/JS rel diff", maxErr.toExponential(1));
