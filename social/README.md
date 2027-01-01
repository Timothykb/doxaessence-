# Timothy Instagram: social media dashboard

A private dashboard for @timothy.boona that runs as an artifact on claude.ai. There is no server, no password and no API key. It shares nothing with the Doxa Essence shop.

## How it works

- `src/`: the screens (Preact). `store.js` keeps one document per item in the artifact's own database, `backend.js` checks and saves, `ai.js` holds every question to Claude.
- `shared/`: all calculations, used by the screens and the tests.
- `test/`: unit tests, and a browser test that runs the built page in a sandbox against a stand-in for `window.claude`.

`pnpm build` makes one file, `dist/index.html`. That file is published as the artifact, with the capabilities `db`, `sample` (with web search and images) and `downloads`. Publishing a new version keeps the stored data.

## Getting figures in

Instagram has no live connection to a page inside Claude. Under Settings:

- **Screenshots** of post insights, the profile or the audience. Claude reads the numbers; nothing is saved until they are checked.
- **CSV export** from Meta Business Suite (needs a creator or business account).
- **By hand**, per post or per day.

Unknown figures stay empty. Posts with hidden likes and no views are left out of comparisons.

## What it cannot do

- It does not collect figures by itself, and only works out alerts and reports when it is opened.
- Trend Radar is a web search with sources, started by hand. There is no official trend feed for Instagram or TikTok.
- Instagram does not share retention curves, interests of followers, or private figures of other creators.
- Reach over a period adds up days, so one person can count more than once.
- It does not publish posts.

An earlier version ran on Cloudflare with the Instagram API. It is in the git history before version 2.0.0.

## Develop and test

```bash
pnpm install && pnpm test && pnpm test:e2e
```

`node test/e2e.mjs flow` and `node test/e2e.mjs views` run the two halves separately after `pnpm build`.
