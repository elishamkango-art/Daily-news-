-- Daily News Malawi - explicit privileges for the server role
--
-- Newer Supabase projects no longer grant table access automatically to the Data API roles.
-- Without these grants the scraper and Edge Functions get "permission denied" (42501)
-- even though they use the secret / service_role key.
--
-- Additive and safe to run on a fresh or an existing database, any number of times.
-- anon / authenticated are deliberately NOT touched: migration 003 defines what browsers may do.

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete
  on public.categories, public.sources, public.articles,
     public.push_subscriptions, public.notification_log
  to service_role;
