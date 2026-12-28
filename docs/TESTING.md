# Testing

"Passed" means the command was run and its output checked. Run date: 23 December 2026, Linux sandbox, Node 22.24, Python 3.13, Deno 2.9.10.

## Passed

| Check | Result |
|---|---|
| `npm ci` | installed; `npm audit` 0 vulnerabilities |
| `npm run typecheck`, `npm run typecheck:tests` | no errors |
| `npm test` (logic, push flow, PWA, database and RLS) | 94/94 |
| `npm run build` | succeeded (bundle-size warning) |
| `python -m pytest` (scraper, config, schema consistency) | 75/75 |
| `deno check` on both Edge Functions | no errors |
| `actionlint` on both workflows | no errors |
| Built app in headless Chrome, database replies simulated | home sections, "See all" links, search, save, routes, no sideways overflow at 390 px, service worker registration, offline start with HTTP cache off, manifest parsed without errors |

The Chrome run was a one-off script and is not part of the repository. The database tests use an embedded PostgreSQL, not Supabase.

## Not tested (needs the internet, your accounts or a phone)

| Item | How to verify |
|---|---|
| Live RSS feeds (blocked here) | Actions -> Daily News Collection -> `check-feeds` |
| Real Supabase project, keys and grants | run the migrations, then `collect` |
| GitHub Actions on GitHub, Python 3.12 | first CI run |
| Edge Function deployment | deploy, check logs |
| Vercel deployment | deploy, open the site |
| Push delivery and Android installation | follow DEPLOYMENT.md step 6 |

## Commands

```bash
npm install && npm run typecheck && npm run typecheck:tests && npm test && npm run build
pip install -r scraper/requirements-dev.txt && python -m pytest
```
