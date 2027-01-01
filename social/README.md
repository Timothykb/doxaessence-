# Timothy Boons: social media dashboard

A private dashboard for @timothy.boona. It collects figures from the official Instagram API, keeps their history, and uses Claude for analysis, ideas and writing. It is its own Cloudflare Worker with its own database and shares nothing with the Doxa Essence shop.

## What runs where

- `src/`: the screens (Preact, built with Vite)
- `worker/`: login, Instagram updates, Claude, reports, hourly schedule
- `shared/`: all calculations, used by the screens, the server and the tests
- `migrations/`: the D1 database
- `test/`: unit tests, and a browser test against invented Instagram and Claude servers

Keys live only on the server. Instagram tokens are stored encrypted with `SESSION_SECRET`; if you change that secret, connect Instagram again.

## Put it online

Needs Node 22 or later, pnpm and a Cloudflare account. Run these in `social/`.

```bash
pnpm install
```

```bash
pnpm run deploy
```

The first deploy creates the database. Then create its tables:

```bash
pnpm run db:migrate
```

Set the secrets. Each command asks for the value.

```bash
pnpm wrangler secret put DASHBOARD_PASSWORD
```

```bash
pnpm wrangler secret put SESSION_SECRET
```

```bash
pnpm wrangler secret put ANTHROPIC_API_KEY
```

`DASHBOARD_PASSWORD` needs 10 characters or more, `SESSION_SECRET` 32 random ones or more. The API key comes from the Claude Console and is billed separately from a Claude subscription.

## Connect Instagram

1. Make the account professional (Creator or Business) in the Instagram app.
2. At developers.facebook.com, choose Create App, use case Other, type Business.
3. Add the Instagram product with Set up. This opens API setup with Instagram login.
4. Under Generate access tokens, add @timothy.boona and log in. The account must be public. If Meta asks for a role, add it under App Roles as Instagram tester and accept the invitation in Instagram.
5. The token needs `instagram_business_basic` and `instagram_business_manage_insights`. Paste it in the dashboard under Settings, Instagram.

For the login button instead of a token, set `IG_APP_ID` and `IG_APP_SECRET`, and register `https://<your address>/api/connect/instagram/callback` as redirect address.

Following other creators needs a Facebook login, because Instagram only offers their public figures there. Link Instagram to a Facebook Page and use Settings, Facebook.

## Without a connection

Settings, Import posts reads the CSV export of Meta Business Suite. Posts and daily figures can also be typed in.

## What it cannot do

- It is not live. It checks hourly, collects about every six hours, and Instagram can be up to 48 hours behind.
- There is no official trend feed for Instagram or TikTok. Trend Radar uses web search every three days and shows its sources.
- Instagram does not share retention curves, the interests of followers, or private figures of others. Spoken hooks are not transcribed; the hook is taken from the caption unless you correct it.
- Reach over a period adds up days, so one person can count more than once.
- Demographics need at least 100 followers.
- It does not publish posts, and it does not collect Stories.
- Stored history starts at the first update, as far back as Instagram allows.

## Develop and test

```bash
cp .dev.vars.example .dev.vars
```

```bash
pnpm dev
```

```bash
pnpm test
```

```bash
pnpm test:e2e
```

The tests never contact Instagram or Claude. Metric names live in `worker/instagram.js`. When Instagram retires one, the update skips it and says so in Settings.
