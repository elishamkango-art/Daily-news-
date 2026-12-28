-- Daily News Malawi - Row Level Security
--
-- Goal:
--   * Anyone (the app, using the public "anon" key) can READ news.
--   * Nobody except the server (service role key) can create, change or delete news.
--   * Push subscriptions and the notification log are NOT reachable from the browser
--     at all. The app talks to them only through the `push-subscribe` Edge Function,
--     which validates every request.
--
-- The service role key bypasses RLS by design. It is only used by the GitHub Actions
-- scraper and by Edge Functions. It must never appear in frontend code.

alter table public.categories         enable row level security;
alter table public.sources            enable row level security;
alter table public.articles           enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_log   enable row level security;

-- Start from zero privileges for the browser-facing roles...
revoke all on public.categories, public.sources, public.articles,
              public.push_subscriptions, public.notification_log
  from anon, authenticated;

-- ...then grant READ ONLY on public news data.
grant select on public.categories to anon, authenticated;
grant select on public.articles   to anon, authenticated;
-- sources: expose only harmless columns (no error messages, no feed URLs)
grant select (id, slug, name, website_url, region, priority) on public.sources to anon, authenticated;

drop policy if exists "Public can read categories" on public.categories;
create policy "Public can read categories"
  on public.categories for select to anon, authenticated using (true);

drop policy if exists "Public can read active sources" on public.sources;
create policy "Public can read active sources"
  on public.sources for select to anon, authenticated using (is_active);

drop policy if exists "Public can read articles" on public.articles;
create policy "Public can read articles"
  on public.articles for select to anon, authenticated using (true);

-- No INSERT / UPDATE / DELETE policies exist for anon or authenticated, so those
-- actions are denied. No policies at all exist on push_subscriptions and
-- notification_log, so every browser request to them is denied.
