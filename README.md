# Daily News Malawi

A free, mobile-first news PWA. A Python collector reads public RSS feeds every morning, Supabase stores headlines and short snippets, and a React app shows them with search, saved articles, offline support and Web Push notifications.

Covers Malawi, Africa, International, Technology and AI, Education, Business and Economics, Sports, and Science and Innovation. Only headline, short snippet, date, source and link are stored.

## Technology

React 19, TypeScript, Vite, Tailwind CSS 4 · Supabase (PostgreSQL, Edge Functions) · Python 3.12 · GitHub Actions · Vercel · service worker and Web Push (VAPID)

## Structure

```
.github/workflows/   ci.yml (checks), daily-news.yml (collection schedule)
docs/                SETUP, DEPLOYMENT, ARCHITECTURE, TESTING, AUDIT_REPORT
public/              service worker, manifest, icons
scraper/             Python collector (sources.py = the news feeds) and tests
scripts/             VAPID key and icon generators
src/                 React app
supabase/            migrations and Edge Functions
tests/               Vitest tests
```

## Prerequisites

Node.js 22.12+, Python 3.12+, Git, and free GitHub, Supabase and Vercel accounts.

## Install and configure

```bash
npm install
python3 -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r scraper/requirements-dev.txt
cp .env.example .env                                   # Windows: copy .env.example .env
```

`.env.example` explains every variable. Anything starting with `VITE_` is public; secret keys never go there.

## Database setup

In the Supabase SQL Editor run these in order:

1. `supabase/migrations/20261115000001_core_schema.sql`
2. `supabase/migrations/20261115000002_push_tables.sql`
3. `supabase/migrations/20261115000003_rls_policies.sql`
4. `supabase/migrations/20261223000004_service_role_grants.sql`

Or use the CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.

## Run

```bash
npm run dev                       # website on http://localhost:5173
python -m scraper.verify_sources  # test the feeds, no database needed
python -m scraper.scraper         # collect news (needs section B of .env)
```

## Test

```bash
npm run typecheck && npm run typecheck:tests && npm test && npm run build
python -m pytest
```

## GitHub Actions

Add repository secrets `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and (for notifications) `PUSH_TRIGGER_SECRET`. The collector runs daily at 04:00 UTC (06:00 Malawi); edit the `cron` line in `daily-news.yml` to change it. **Run workflow** offers `check-feeds` or `collect`.

## Deploy the website (Vercel)

Import the repository (the framework is detected as Vite), add the three `VITE_` variables, deploy.

## Deploy the Edge Functions and notifications (Supabase)

```bash
npm run vapid -- --secret
npx supabase login
npx supabase link --project-ref <ref>
npx supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:... PUSH_TRIGGER_SECRET=...
npx supabase functions deploy push-subscribe --no-verify-jwt
npx supabase functions deploy send-push --no-verify-jwt
```

Put the same public key in Vercel as `VITE_VAPID_PUBLIC_KEY` and the same trigger secret in GitHub. Full walkthrough: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). First-time setup: [docs/SETUP.md](docs/SETUP.md).

## Add or remove a news source

Edit `scraper/sources.py`. Use official RSS feeds, respect each site's terms, never guess addresses, then run `python -m scraper.verify_sources`.

## Status

Code-level tests pass. Live feeds, your Supabase project, deployment and a real phone have **not** been tested: see [docs/TESTING.md](docs/TESTING.md).

## Licence

None chosen yet.
