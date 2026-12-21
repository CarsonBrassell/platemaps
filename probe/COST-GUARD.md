# Cost guard (2026-12-21)

Goal: nothing that bills us can run away. Two layers: caps set at each provider
(the only thing that can stop platform-billed usage) and an in-app breaker on every
paid call we make ourselves.

## In the app (`src/lib/spendGuard.ts`)

Every paid call asks `spendOk(service)` first. It is counted in `spend_events`; if the last
hour or last 24h passes the ceiling in `LIMITS`, the breaker trips, the service answers
"unavailable" for 12 hours, and an email goes to `MODERATION_EMAIL` (or `MAIL_FROM`).
After 12h it re-checks and trips again if still over. Fails closed if the counter is unreadable.

| service | guarded call | per hour | per day |
|---|---|---|---|
| anthropic | photo check (`photoModeration`), plus anything else that adds `spendOk("anthropic")` | 400 | 2,500 |
| email | Resend (`mail.ts`, both senders) | 400 | 1,500 |
| sms | Twilio Verify send (`twilioSend`) | 25 | 80 |
| blob | photo uploads | 400 | 2,000 |
| blob-bytes | bytes stored | 300 MB | 1 GB |

New paid call? Add a service to `LIMITS` and call `spendOk` before it. Ask Plately's
`/api/plately/parse` (other branch) should call `spendOk("anthropic")` before `parseWithHaiku`.

`npm run spend:status` shows usage and tripped breakers. `npm run spend:reset <service>` turns one back on.
Run `npm run db:migrate` once to create `spend_events` and `spend_breakers`.

`src/proxy.ts` also cuts one IP at 200 `/api/*` calls a minute per server instance (in memory, no DB cost),
because most read routes have no per-user limit.

## At the providers (clicks only Carson can do)

- **Vercel**: Settings > Billing > Spend Management: set a spend amount, turn on "Pause production deployment"
  at 100%, and notifications at 50/75%. Project > Firewall > add a Rate Limit rule on `/api/*` (e.g. 300 per minute per IP).
  Settings > Usage: turn on Spend alerts.
- **Neon**: Billing > set a monthly spend limit / usage alerts. Project settings > Compute: set max compute size
  (autoscaling limit) to a small number (e.g. 1-2 CU) so a flood can't scale it up.
- **Anthropic Console** (the helloplatemaps account): Settings > Limits > monthly spend limit (e.g. $20), and
  keep auto-reload OFF. Use a workspace for PlateMaps with its own limit.
- **Resend**: stay on a plan with a hard monthly send cap; Domain/API key: a sending-only key.
- **Twilio**: Billing > turn Auto-recharge OFF, set a usage trigger/alert (Monitor > Alerts) at about $10/day.
- **Vercel Blob**: Storage > the store > usage alerts. (Stored bytes are guarded in-app too.)
- **Apple / Google Maps / Yelp**: APNs is free. Maps tiles are OpenFreeMap (free). No Google or Yelp calls run in the app.
- Scripts (`fetch-menus*`, `enrich-*`, `serper`, `firecrawl`) are manual and billed per run; never put them on a cron.
