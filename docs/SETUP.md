# SETUP - from zero to a working app on your computer

Written for a learner. Do the steps in order. Each step says what you should see when it worked.

You need: a computer with **Node.js 22.12+**, **Python 3.12+**, a **GitHub** account and a free **Supabase** account.
Check versions in a terminal: `node --version` and `python3 --version`.

---

## Step 1 - Put the project into your GitHub repository

Your repository `elishamkango-art/daily-news-malawi` already has `README.md` and `.gitignore`. This ZIP **replaces** both.

> **Replace the old `.gitignore`.** The old Python template ignores every folder called `lib/`, which would silently leave `src/lib/` out of your repository and break the build.

### Option A - Using the GitHub website (no Git needed)
1. Unzip `daily-news-malawi.zip` on your computer. You get a folder called `daily-news-malawi`.
2. Open https://github.com/elishamkango-art/daily-news-malawi
3. Click **Add file -> Upload files**.
4. Open the unzipped folder and select **everything inside it** (all folders and files), then drag them onto the GitHub page.
   - **Hidden folders matter:** `.github` (the automation) and `.gitignore`/`.env.example` start with a dot. On Windows turn on *View -> Hidden items*; on Mac press `Cmd + Shift + .` in Finder.
   - Do **not** upload a `node_modules` folder or a `.env` file (the ZIP contains neither).
5. Scroll down, write a message like `Add Daily News Malawi project`, choose **Commit directly to the main branch**, click **Commit changes**.

> The web uploader sometimes skips folders that start with a dot. After uploading, check that `.github/workflows/daily-news.yml` exists in the repository. If it does not, click **Add file -> Create new file**, type `.github/workflows/daily-news.yml` as the name, and paste the file's contents.

### Option B - Using Git in a terminal
```bash
git clone https://github.com/elishamkango-art/daily-news-malawi.git
cd daily-news-malawi
# copy everything from the unzipped folder into this folder (overwrite README.md and .gitignore)
git add -A
git ls-files --cached src/lib   # must list 4 files
git status            # make sure no .env file is listed
git commit -m "Add Daily News Malawi project"
git push origin main
```

**You should see:** the folders `.github`, `docs`, `public`, `scraper`, `scripts`, `src`, `supabase`, `tests` on GitHub.

---

## Step 2 - Create the Supabase project (free)

1. Go to https://supabase.com, sign in, click **New project**. Choose any name (for example `daily-news-malawi`), set a database password (save it in a password manager), pick the region closest to you, click **Create**. Wait about 2 minutes.
2. Open **SQL Editor -> New query**.
3. Open the file `supabase/migrations/20261115000001_core_schema.sql`, copy **all** of it, paste, click **Run**. You should see `Success`.
4. Repeat for `20261115000002_push_tables.sql`, then `20261115000003_rls_policies.sql`, then `20261223000004_service_role_grants.sql`. **Order matters: 1, 2, 3, 4.**
5. Check: **Table Editor** should list `articles`, `categories`, `sources`, `push_subscriptions`, `notification_log`. `categories` should already contain 8 rows.
6. Copy your keys from **Project Settings -> API**:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - **Publishable key** (`sb_publishable_...`, or the legacy `anon` key) - safe for the website. Goes in `VITE_SUPABASE_ANON_KEY`.
   - **Secret key** (`sb_secret_...`, or the legacy `service_role` key) - **private**. Goes in `SUPABASE_SERVICE_ROLE_KEY`. Never in the website, never in a chat, never committed.

   The variable names keep the old wording; put the new-style keys in them. Supabase is retiring the legacy keys, so prefer the new ones.

---

## Step 3 - Run the website on your computer

```bash
cd daily-news-malawi
npm install
cp .env.example .env      # Windows: copy .env.example .env
```
Open `.env` in a text editor and fill **only section A**:
```
VITE_SUPABASE_URL=https://abcd1234.supabase.co
VITE_SUPABASE_ANON_KEY=<the anon key>
VITE_VAPID_PUBLIC_KEY=            (leave empty for now)
```
Then:
```bash
npm run dev
```
Open the address shown (usually http://localhost:5173).

**You should see:** the Daily News Malawi app with an empty state, "No stories collected yet". That is correct: nothing has been collected. (If you see a yellow "setup needed" screen, a variable is missing or still has the placeholder text.)

---

## Step 4 - Collect news for the first time (on your computer)

```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r scraper/requirements.txt
python -m scraper.verify_sources   # checks every feed, does not touch the database
```
**You should see** `OK` or `FAIL` for each source. Sources that fail are simply skipped by the real scraper. Open `scraper/sources.py` to remove or fix a source. **This check has not been run against the live internet by the author** - see `docs/TESTING.md`.

To really save news into Supabase, add these to `.env` (section B):
```
SUPABASE_URL=https://abcd1234.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<the service_role key>
```
```bash
python -m scraper.scraper
```
**You should see** log lines like `malawi24: 20 parsed, 20 new, 0 duplicates`, then `Done: 87 new articles; 9/13 sources OK.` Refresh the website: stories appear.

Run it again: you should see `0 new` - duplicates are rejected.

---

## Step 5 - Run the automated tests (optional but recommended)

```bash
pip install -r scraper/requirements-dev.txt
python -m pytest        # Python tests
npm test                # frontend, Edge Function logic, PWA and database tests
npm run build           # production build of the website
```

---

## Step 6 - Turn on automation and notifications

Continue with `docs/DEPLOYMENT.md` (GitHub secrets, Vercel, Edge Functions, VAPID keys, installing on your phone).

## Common problems

| Message | Meaning | Fix |
|---|---|---|
| Yellow "setup needed" screen | `.env` missing or has placeholders | Fill section A of `.env`, restart `npm run dev` |
| "news tables were not found" | SQL not run | Run the three migration files in order |
| "database refused the request" | RLS migration (003) not run | Run file 3 |
| `permission denied for table ...` (42501) from the scraper | Grants migration not run | Run file 4 |
| `Invalid configuration: SUPABASE_URL is missing` | Python can't see `.env` | Run from the project root folder; check section B |
| `The categories table is empty` | Migration 1 not run | Run file 1 |
| Every source `FAIL` | No internet, or you are behind a proxy | Check connection; try again |
