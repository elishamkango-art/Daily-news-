# ARCHITECTURE

```
        04:00 UTC (06:00 Malawi)
GitHub Actions ──────────────► python -m scraper.scraper
 (daily-news.yml)                 │  reads RSS feeds (sources.py), politely:
                                  │  robots.txt, timeouts, retries, backoff
                                  │  cleans + categorises + removes duplicates
                                  ▼
                       Supabase PostgreSQL  ◄──── React PWA (Vercel)
                       articles / categories      reads with the public anon key
                       sources                    (Row Level Security = read-only)
                                  │
                                  │ POST article ids + x-trigger-secret
                                  ▼
                       Edge Function: send-push ──► Web Push (VAPID) ──► Android phone
                                  ▲                                          │
                                  │                                   service worker sw.js
        Edge Function: push-subscribe ◄──── Settings page (enable / update / disable)
```

## Folder map

| Path | What it is |
|---|---|
| `scraper/` | Python collector. `sources.py` = list of feeds; `categorizer.py` = category rules; `database.py` = Supabase access; `scraper.py` = the program; `notifier.py` = asks the push function to send; `tests/` = pytest tests |
| `.github/workflows/` | `daily-news.yml` (the schedule), `ci.yml` (tests + build on every push) |
| `supabase/migrations/` | SQL: schema, push tables, security policies, server grants |
| `supabase/functions/` | `push-subscribe`, `send-push`, and `_shared/notify.ts` (the testable logic) |
| `src/` | The React app: `pages/`, `components/`, `hooks/`, `lib/` (Supabase + API), `utils/`, `types/` |
| `public/` | `sw.js` (service worker), `manifest.webmanifest`, icons |
| `tests/` | Vitest tests (Edge Function logic, push flow, PWA files, database + RLS) |
| `scripts/` | VAPID key generator, icon generator |

## Data model

- `categories` (8 rows: malawi, africa, international, tech, education, business, sports, science)
- `sources` (one per feed; stores last fetch status for debugging)
- `articles` - headline, **short snippet (max ~280 chars)**, link, date, image URL, source, category, region.
  `url_hash` is **unique** (same link twice is impossible); `title_fingerprint` stops the same headline from two sites being stored twice.
- `push_subscriptions` - one per phone/browser: push endpoint, keys, chosen categories, briefing slot, enabled flag.
- `notification_log` - (subscription, article) pairs already sent. Primary key on the pair guarantees nobody is notified about the same article twice.

Category vs. region: every article has both. `region` says where the story is about (malawi / africa / world); `category` is its topic (or its geographic bucket when no topic fits). A Malawian football story is category `sports`, region `malawi`, and appears on the Sports page *and* the Malawi page.

## Security model

| Concern | How it is handled |
|---|---|
| Who can read news | Anyone (anon key) - `select` only |
| Who can write/modify/delete news | **Only** the service role (scraper). RLS has no write policy for browsers; table privileges are also revoked. Verified by `tests/database.test.ts` |
| Service role key | Only in GitHub Actions secrets and (automatically) inside Supabase functions. The frontend refuses to start if it detects such a key (`src/lib/env.ts`) |
| Push subscriptions | Not readable or writable from the browser at all (RLS on, no policies). Only `push-subscribe` touches them, validating input; changing/removing one requires the subscription's own `auth` secret |
| `send-push` | Needs `x-trigger-secret`, compared in constant time |
| SSRF | Subscription endpoints must be `https://` on real push-service domains (Google FCM, Mozilla, Windows, Apple) |
| Copyright | Only headline, <=280-char snippet, date, source and link are stored; the app always links to the publisher |
| Scraping etiquette | Official RSS only, robots.txt honoured, identifying User-Agent, 15 s timeouts, 3 retries with backoff |
| Secrets in Git | None committed; `.env` is git-ignored; `.env.example` has placeholders only |

## Why no user accounts?

Accounts add login screens, password handling and legal duties. The brief asked for saved articles and preferences, which work perfectly well stored on the device (localStorage). Trade-off: they do not sync between phones. Push subscriptions are identified by the push endpoint itself.

## Design choices worth knowing

- **Three briefing slots, not any minute:** a free GitHub cron cannot run per-user. Slots 06:00/12:00/18:00 are supported by the code; only 06:00 is scheduled by default.
- **Shared logic is in `supabase/functions/_shared/notify.ts`** with no Deno-only APIs, so Vitest can test the exact code that runs in production.
- **Service worker never caches API calls**, so news is never stale because of caching; offline you still get the app shell and saved articles.
