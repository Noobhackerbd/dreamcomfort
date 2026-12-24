-- supabase-migration-visitor-map.sql — Admin → Visitor map.
-- Run once in Supabase → SQL Editor. Safe to run again.
--
-- 1) page_visits (one row per browser session) also keeps WHERE the visitor is (from the
--    request: IP, city, region, country, map point), their device and where they came from,
--    and stays "live" while the tab is open: the site pings last_seen / last_path / pages
--    about once a minute.
alter table public.page_visits add column if not exists ip text;
alter table public.page_visits add column if not exists city text;
alter table public.page_visits add column if not exists region text;
alter table public.page_visits add column if not exists country text;
alter table public.page_visits add column if not exists lat double precision;
alter table public.page_visits add column if not exists lng double precision;
alter table public.page_visits add column if not exists device text;
alter table public.page_visits add column if not exists source text;
alter table public.page_visits add column if not exists referrer text;
alter table public.page_visits add column if not exists last_path text;
alter table public.page_visits add column if not exists pages int not null default 1;
alter table public.page_visits add column if not exists last_seen timestamptz default now();
create index if not exists page_visits_last_seen_idx on public.page_visits (last_seen desc);

-- 2) Where each website order was placed from (IP + approximate location). A separate table,
--    so saving an order can never fail because of it.
create table if not exists public.order_geo (
  order_id     uuid primary key references public.orders(id) on delete cascade,
  order_number text,
  ip           text,
  city         text,
  region       text,
  country      text,
  lat          double precision,
  lng          double precision,
  visitor_id   text,
  created_at   timestamptz not null default now()
);
create index if not exists order_geo_created_idx on public.order_geo (created_at desc);
alter table public.order_geo enable row level security; -- server (service role) only

-- 3) Fast "same device / same IP" check on the orders page (lib/ip-risk.ts).
create index if not exists orders_client_ip_idx on public.orders (client_ip) where client_ip is not null;
create index if not exists orders_fbp_idx on public.orders (fbp) where fbp is not null;
