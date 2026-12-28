# DEPLOYMENT - GitHub Actions, Vercel, Edge Functions, Android

Do `docs/SETUP.md` first (database exists, website runs locally).

Everything here uses free tiers. Nothing asks for a payment card, except that some providers may ask for one at sign-up - if so, decline and use another option rather than adding a card.

---

## 1. Generate your push-notification keys

On your computer, in the project folder:
```bash
npm install
npm run vapid -- --secret
```
It prints three values. Save them in a private place (password manager):

| Value | Used in |
|---|---|
| **Public key** | Vercel (`VITE_VAPID_PUBLIC_KEY`) and Supabase secret `VAPID_PUBLIC_KEY` |
| **Private key** | Supabase secret `VAPID_PRIVATE_KEY` **only** |
| **PUSH_TRIGGER_SECRET** | GitHub secret **and** Supabase secret (same value) |

Never commit these to GitHub or paste them into the website code.

## 2. Deploy the two Supabase Edge Functions

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>      # the abcd1234 part of your Supabase URL

npx supabase secrets set \
  VAPID_PUBLIC_KEY="<public key>" \
  VAPID_PRIVATE_KEY="<private key>" \
  VAPID_SUBJECT="mailto:you@example.com" \
  PUSH_TRIGGER_SECRET="<trigger secret>"

npx supabase functions deploy push-subscribe --no-verify-jwt
npx supabase functions deploy send-push --no-verify-jwt
```
- You do not set a server key for the functions: Supabase provides it (`SUPABASE_SECRET_KEYS` on new projects, `SUPABASE_SERVICE_ROLE_KEY` on older ones) and the code accepts either.
- `push-subscribe` is called by phones. It validates every request itself (push-service addresses only, size limits, key formats).
- `send-push` is called only by the GitHub scraper and rejects anything without the correct `x-trigger-secret`.
- `--no-verify-jwt` is intentional (see `supabase/config.toml`); both functions authenticate in their own way.

After deploying, optional: set `ALLOWED_ORIGINS=https://your-app.vercel.app` with `npx supabase secrets set` so only your website's address may call `push-subscribe` from a browser.

## 3. Add the GitHub secrets (so the daily job can run)

GitHub -> your repository -> **Settings -> Secrets and variables -> Actions -> New repository secret**. Create exactly these three (names must match):

| Secret name | Value |
|---|---|
| `SUPABASE_URL` | `https://abcd1234.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the **secret key** (`sb_secret_...`) from Supabase -> Project Settings -> API Keys |
| `PUSH_TRIGGER_SECRET` | the trigger secret from step 1 |

Secrets are encrypted and never shown in logs. This is a **public** repository, so never type them into any committed file.

## 4. Run the collector once by hand

GitHub -> **Actions** tab -> **Daily News Collection** -> **Run workflow**. First choose mode **check-feeds** (no database needed) and remove any source that says FAIL. Then run it again with mode **collect**.
- If GitHub shows "Workflows aren't being run on this forked repository" or asks you to enable workflows, click the green button to enable them.
- Open the run. The **summary** shows a table of sources: OK / FAILED, new articles, duplicates.
- A failed source shows a yellow warning but the job continues. The job turns **red** only if *every* source failed, the configuration is wrong, or the database cannot be reached.

The schedule (`cron: "0 4 * * *"`) starts by itself at **04:00 UTC = 06:00 Malawi time** (Malawi has no daylight-saving time). GitHub scheduled runs can start 5-30 minutes late during busy periods; that is normal.

> **Free-tier gotcha:** on public repositories GitHub **disables scheduled workflows after 60 days with no repository activity**. If news stops, open the Actions tab and click **Enable workflow**; any commit also resets the timer.
> **Supabase free projects pause after about a week of no activity.** The daily collector counts as activity, but if it ever stops for a long time, open the Supabase dashboard and click **Restore project**.

### Optional extra briefings (12:00 and 18:00)
Settings lets a user choose 06:00, 12:00 or 18:00. The collector only runs at 06:00 unless you remove the `#` from the two extra `cron` lines in `.github/workflows/daily-news.yml`. More runs use more of the free Actions allowance (each run is about one minute; public repositories have generous free minutes).

## 5. Deploy the website on Vercel (free Hobby plan)

1. https://vercel.com -> sign in with GitHub -> **Add New -> Project** -> import `daily-news-malawi`.
2. Framework preset: **Vite** (detected automatically; `vercel.json` already contains the right settings).
3. **Environment Variables** - add exactly these three:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (the **publishable** key - never a secret key)
   - `VITE_VAPID_PUBLIC_KEY` (the VAPID **public** key)
4. Click **Deploy**. When it finishes you get an address like `https://daily-news-malawi.vercel.app`.
5. Whenever you change an environment variable, redeploy (Deployments -> ... -> Redeploy).

Vercel Hobby is for personal, non-commercial use. If Otechy later runs this as a commercial product, check Vercel's current terms or move to another free static host.

## 6. Install on Android and turn on notifications

Requirements (this is why things sometimes "don't work"):
- **HTTPS is mandatory.** Service workers, installation and push only work on `https://` addresses (and on `localhost` for development). Vercel gives you HTTPS automatically.
- Use **Chrome on Android** (recommended). Firefox, Samsung Internet and Edge also support Web Push; some privacy browsers and some "lite" browsers do not.
- Android 8+ with notifications allowed for Chrome in system settings, and Chrome not restricted by battery saver.

Steps on your phone:
1. Open your Vercel address in Chrome.
2. Chrome menu (three dots) -> **Install app** (or **Add to Home screen**). The app icon appears on your home screen.
3. Open the installed app -> **Settings** -> switch on **Alert me about new stories** -> tap **Allow** on the permission prompt.
4. Choose your categories and briefing time. Tap **Show a test notification on this device** - this proves the phone can *display* notifications (it does **not** prove the server can send them).
5. Real test of the full chain: in GitHub Actions, run the workflow manually. If there are new articles matching your categories, you receive **one** summary notification.

Notifications only fire when there are **new** articles. If you run the collector twice in a row, the second run finds nothing new and sends nothing - that is how repeats are avoided.

## 7. How to check each part is alive

| Part | How to check |
|---|---|
| Database | Supabase -> Table Editor -> `articles` has rows |
| Collector | GitHub -> Actions -> latest run is green, summary lists sources |
| Edge function `send-push` | Supabase -> Edge Functions -> `send-push` -> Logs |
| Subscriptions | Supabase -> Table Editor -> `push_subscriptions` has a row after you enable notifications |
| Already-sent log | Table `notification_log` gets rows after a notification is sent |

## 8. Updating later

- Add or remove news sources: edit `scraper/sources.py`, commit. Nothing else changes.
- Change the schedule: edit the `cron` line in `.github/workflows/daily-news.yml`. Remember cron uses **UTC** (Malawi = UTC + 2).
- Change database structure: add a **new** file in `supabase/migrations/` (never edit old ones after running them).

## Feature limits on free tiers (honest list)

| Feature | Limit |
|---|---|
| Exact-minute delivery | Not possible: GitHub cron can be late; Android may delay push when the phone is dozing. Treat 06:00 as "around 06:00". |
| Per-user custom times (any minute) | Not offered. Three fixed slots keep it inside the free Actions allowance. |
| Reuters / Associated Press | No free public RSS feeds; deliberately not included. See `scraper/sources.py`. |
| Notifications on iPhone | Needs iOS 16.4+, installed to the home screen. Not tested; you use Android. |
| Accounts / syncing saved articles between devices | Not included (saved articles live on each device). |
| Database size | Supabase free gives 500 MB; the scraper deletes articles older than 30 days (`RETENTION_DAYS`). |
