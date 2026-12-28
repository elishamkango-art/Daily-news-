# Audit report - 23 December 2026

Scope: every file in `daily-news-malawi-main.zip`. The application was buried at `daily-news-malawi-main/daily-news-malawi/daily-news-malawi/`; the outer folder held only a one-line README and a `.gitignore`.

## Baseline before changes
Dependencies installed; both TypeScript checks and the production build passed; 91/91 Vitest tests passed; 70/71 Python tests passed (the failure: `daily-news.yml` did not exist). The code base was sound; the problems were in packaging, platform changes and a set of specific bugs.

## Findings and fixes

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | Critical | `.gitignore` (Python template) ignored `lib/`, so Git would leave out `src/lib/` and the build would fail. It also did not ignore `node_modules/` | New `.gitignore` |
| 2 | Critical | No GitHub Actions workflows, although docs and a test expect them | Added `ci.yml`, `daily-news.yml` |
| 3 | Critical | No `.env.example`, although docs and the setup screen point to it | Added |
| 4 | Critical | Migrations granted nothing to `service_role`. Supabase has announced that new projects no longer grant this automatically; the scraper would get "permission denied" | New migration 004. The existing test hid this by granting everything itself |
| 5 | High | Edge Functions read only the legacy `SUPABASE_SERVICE_ROLE_KEY`; Supabase is retiring legacy keys | Read `SUPABASE_SECRET_KEYS` first, legacy as fallback |
| 6 | High | Browser sent the public key as `Authorization: Bearer`; new-style keys belong in `apikey` only | Header removed |
| 7 | High | Offline start failed in real Chrome: built JS/CSS were not cached on first visit, and `Vary: Origin` stopped cache matches | Precache built files; match with `ignoreVary` |
| 8 | High | "See all" on Tech, Education, Business, Sports and Science opened the World page | `pathForSection()` |
| 9 | Medium | An HTTP error page could overwrite the offline copy of the app | Only successful responses are cached |
| 10 | Medium | The word "must" classified stories as Education | Matches only `MUST` (the university) |
| 11 | Medium | Duplicate check read at most 1,000 headlines (API row limit) | Paginated |
| 12 | Medium | `send-push` queries would be truncated or too long with many subscribers | Paginated and chunked |
| 13 | Medium | A failed save could stop another source saving the same headline in that run | Remember headlines only after saving |
| 14 | Medium | A delayed 12:00 or 18:00 run would notify the 06:00 group | Workflow passes the slot from the schedule that fired |
| 15 | Low | robots.txt returning 5xx/429 was treated as permission | Now skips that source for the run |
| 16 | Low | Search text carried across category pages; refresh/"load more" spinners could stick | Page keyed by route; flags reset |
| 17 | Low | `axios` had a moderate advisory | Upgraded to 1.23.0 (`npm audit`: 0) |

Checked with no defect found: imports and paths, declared dependencies, duplicate files, column names across SQL / scraper / functions / frontend, secrets in files, RLS (browsers read public news only).

## Database migrations
Migrations 001-003 are **unchanged**. 004 is new, only adds privileges, and is safe on a fresh or existing database, repeatedly.

## News sources
All 13 sources are unchanged. **None could be fetched**: this environment blocks those sites, so none is confirmed working or broken. Run the workflow in `check-feeds` mode.

## Remaining risks (not fixed)
- `push-subscribe` has no rate limit: someone could create junk subscription rows. Setting `ALLOWED_ORIGINS` only restricts browsers, not scripts.
- A feed is downloaded completely before the 5 MB limit is applied.
- A browser that renews its push subscription by itself is not re-registered until the user toggles notifications.
- The JavaScript bundle is about 591 kB (177 kB compressed).
- BBC feeds are offered for personal, non-commercial use, and Vercel Hobby is non-commercial. **Decide before Otechy runs this commercially** (recommendation: get permission or replace the BBC feeds, and use a paid or other host).
- No licence file.

## Needs your accounts or credentials
1. Upload to GitHub and confirm `src/lib/` is present.
2. Create the Supabase project; run the four migrations.
3. Add GitHub secrets; run `check-feeds`, then `collect`.
4. Generate VAPID keys; set function secrets; deploy both functions.
5. Import into Vercel with the three `VITE_` variables.
6. Install on an Android phone and confirm a real notification arrives.
