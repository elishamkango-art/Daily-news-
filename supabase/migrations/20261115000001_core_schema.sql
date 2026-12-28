-- Daily News Malawi - core schema
-- Tables: categories, sources, articles
-- Safe to run once on a fresh Supabase project (SQL Editor -> paste -> Run).

create extension if not exists pg_trgm;   -- fast headline search (ILIKE '%word%')

-- ---------------------------------------------------------------- categories
create table if not exists public.categories (
  id          smallint generated always as identity primary key,
  slug        text    not null unique,
  name        text    not null,
  sort_order  smallint not null default 0
);

insert into public.categories (slug, name, sort_order) values
  ('malawi',        'Malawi News',                    1),
  ('africa',        'African News',                   2),
  ('international', 'International News',             3),
  ('tech',          'Technology and AI',              4),
  ('education',     'Education',                      5),
  ('business',      'Business and Economics',         6),
  ('sports',        'Sports',                         7),
  ('science',       'Science and Innovation',         8)
on conflict (slug) do update
  set name = excluded.name, sort_order = excluded.sort_order;

-- ------------------------------------------------------------------- sources
create table if not exists public.sources (
  id               integer generated always as identity primary key,
  slug             text not null unique,
  name             text not null,
  website_url      text not null,
  feed_url         text not null,
  region           text not null check (region in ('malawi', 'africa', 'world')),
  priority         smallint not null default 50,
  is_active        boolean  not null default true,
  last_fetched_at  timestamptz,
  last_status      text check (last_status in ('ok', 'error')),
  last_error       text
);

-- ------------------------------------------------------------------ articles
-- We store headline + short snippet + link only. Never the full article text.
create table if not exists public.articles (
  id                 uuid primary key default gen_random_uuid(),
  url                text not null check (url ~* '^https?://'),
  url_hash           text not null unique,            -- duplicate prevention (same link)
  title              text not null check (char_length(title) between 1 and 300),
  title_fingerprint  text not null,                   -- duplicate prevention (same headline, other site)
  description        text check (description is null or char_length(description) <= 600),
  image_url          text check (image_url is null or image_url ~* '^https?://'),
  published_at       timestamptz not null,
  fetched_at         timestamptz not null default now(),
  source_id          integer  not null references public.sources(id)    on delete cascade,
  category_id        smallint not null references public.categories(id) on delete restrict,
  region             text     not null check (region in ('malawi', 'africa', 'world'))
);

create index if not exists articles_published_idx        on public.articles (published_at desc);
create index if not exists articles_category_pub_idx     on public.articles (category_id, published_at desc);
create index if not exists articles_region_pub_idx      on public.articles (region, published_at desc);
create index if not exists articles_source_idx          on public.articles (source_id);
create index if not exists articles_fetched_idx         on public.articles (fetched_at desc);
create index if not exists articles_fingerprint_idx     on public.articles (title_fingerprint);
create index if not exists articles_title_trgm_idx      on public.articles using gin (title gin_trgm_ops);
