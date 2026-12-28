-- Daily News Malawi - push notification tables
--
-- push_subscriptions : one row per browser/phone that enabled notifications.
-- notification_log   : which article was already sent to which subscription,
--                      so nobody is told about the same story twice.
--
-- Saved articles and display preferences are kept on the user's own device
-- (localStorage). There are no user accounts, so there is nothing to protect
-- in the database for them. See docs/ARCHITECTURE.md for the reasoning.

create table if not exists public.push_subscriptions (
  id               uuid primary key default gen_random_uuid(),
  endpoint         text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 2000),
  p256dh           text not null check (char_length(p256dh) between 20 and 200),
  auth             text not null check (char_length(auth)   between 8  and 100),
  categories       text[] not null default array['malawi','africa','international','tech','education','business','sports','science'],
  briefing_time    text   not null default '06:00' check (briefing_time in ('06:00', '12:00', '18:00')),
  enabled          boolean not null default true,
  user_agent       text check (user_agent is null or char_length(user_agent) <= 300),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_notified_at timestamptz,
  failure_count    smallint not null default 0
);

create index if not exists push_subs_enabled_slot_idx on public.push_subscriptions (enabled, briefing_time);

create table if not exists public.notification_log (
  subscription_id  uuid not null references public.push_subscriptions(id) on delete cascade,
  article_id       uuid not null references public.articles(id)           on delete cascade,
  sent_at          timestamptz not null default now(),
  primary key (subscription_id, article_id)
);

create index if not exists notification_log_article_idx on public.notification_log (article_id);

-- keep updated_at honest
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists push_subscriptions_updated_at on public.push_subscriptions;
create trigger push_subscriptions_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();
