// Read-only: current Trending top 10 vs gentler-time variants.
import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL);
const rows = await sql.query(`
  SELECT u.name, p.dish_name, p.restaurant,
         EXTRACT(EPOCH FROM (now()-p.created_at))/3600.0 AS age,
         COALESCE(uv.c,0)+p.upvote_boost-COALESCE(dv.c,0) AS net, COALESCE(cm.c,0) AS cm
  FROM posts p JOIN users u ON u.id=p.user_id
  LEFT JOIN (SELECT post_id,count(*) c FROM post_upvotes GROUP BY post_id) uv ON uv.post_id=p.id
  LEFT JOIN (SELECT post_id,count(*) c FROM post_downvotes GROUP BY post_id) dv ON dv.post_id=p.id
  LEFT JOIN (SELECT post_id,count(*) c FROM comments GROUP BY post_id) cm ON cm.post_id=p.id
  WHERE p.meal_id IS NULL AND p.created_at > now()-interval '60 days'`);
const score = (r, W, E, G, P) => { const n = Number(r.net); const v = n >= 0 ? (n+1)**P : 1/(1-n)**2;
  return v * (1 + (Number(r.age)/W)**E) ** (-G/E); };
const show = (label, W, E, G, P) => { console.log(`\n== ${label}`);
  [...rows].sort((a,b)=>score(b,W,E,G,P)-score(a,W,E,G,P)).slice(0,10).forEach((r,i)=>
    console.log(`${i+1}. +${r.net} ${(Number(r.age)/24).toFixed(1)}d  ${(r.dish_name||"").slice(0,26)} @ ${(r.restaurant||"").slice(0,22)}`)); };
show("NOW  window24 gravity2.25", 24,6,2.25,1);
show("A    window48 gravity1.5", 48,6,1.5,1);
show("B    window72 gravity1.2", 72,6,1.2,1);
