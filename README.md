# Maple Classic Multi Tool

A dynamic companion toolkit for **MapleStory Classic World** (built with **Windia** in mind).

## Features

- **Dynamic Reset Checklist**
  - Add, edit, delete, reorder, archive, and categorize tasks on the go.
  - Reset schedules anchored to **`00:00 UTC`** (8:00 PM EDT / 7:00 PM EST — DST-safe!).
  - Supports **Daily**, **Weekly** (configurable weekday), **Bi-weekly**, **Monthly** (configurable day), **Custom Interval**, and **One-off** tasks.
  - Optional starter template import so new users can jump right in.
- **Windia Inventory Price Tracker**
  - One-place overview of items, quantities, unit prices, buy prices, target sell prices, stack totals, and unrealized P&L.
  - Inline price updates that automatically record **price history** with trend sparklines.
  - Stale price highlighting (default >3 days old), CSV/JSON export, and quick links to **Cozy Market**, **NiaMeowDB**, and **MesoWatch**.
  - Optional **Cozy Market API** integration via a Supabase Edge Function (`cozy-price-sync`) backed by a shared 6-hour Postgres cache so your API key is never exposed in the frontend.
- **Guest Mode + Optional SSO Sync**
  - Works out of the box in `localStorage` with zero sign-up required.
  - Optional **Discord & Google SSO** powered by Supabase Auth with strict per-user Row Level Security (`auth.uid() = user_id`).
  - One-click migration to push local guest data into your cloud account on sign-in.
- **Theme**
  - Warm Maple dark mode default + optional Classic Parchment light mode + subtle floating maple leaves.

## Local Development

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` if you want to connect your Supabase project locally:

```bash
cp .env.example .env.local
```

Without `.env.local`, the app automatically runs in **Guest Mode** (`localStorage`).

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run typecheck` — Run TypeScript checks
- `npm test` — Run Vitest unit tests
- `npm run build` — Typecheck and build for GitHub Pages (`dist/`)

## Supabase Setup

1. Create a new Supabase project.
2. Run [`supabase/migrations/0001_initial_schema.sql`](./supabase/migrations/0001_initial_schema.sql) in the SQL Editor.
3. Under **Authentication → URL Configuration**, add:
   - Site URL: `https://ricenric.github.io/maple-classic-multi-tool/`
   - Redirect URLs:
     - `https://ricenric.github.io/maple-classic-multi-tool/`
     - `http://localhost:5173/maple-classic-multi-tool/`
4. Enable **Discord** and/or **Google** under **Authentication → Providers**.
5. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to your GitHub repo **Settings → Secrets and variables → Actions**.

## Optional: Cozy Market Edge Function

```bash
supabase secrets set COZY_MARKET_API_KEY=your_api_key_here
supabase functions deploy cozy-price-sync
```

See [`supabase/functions/cozy-price-sync/index.ts`](./supabase/functions/cozy-price-sync/index.ts) for endpoint configuration details once you receive your Cozy Market API key.

## Deployment

Pushes to `main` build and deploy automatically to `gh-pages` via `.github/workflows/deploy.yml`.

---

Built by [Ricenric](https://github.com/ricenric)
