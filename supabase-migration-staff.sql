-- supabase-migration-staff.sql — managers (Admin → Team) and the order activity log.
-- Run once in Supabase → SQL Editor. Safe to run again.

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,                       -- auth.users id
  email text not null unique,                -- always lower case
  name text not null,
  role text not null default 'manager' check (role in ('manager')),
  active boolean not null default true,
  avatar_url text,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.staff enable row level security;  -- server (service key) only

create table if not exists public.order_activity (
  id bigserial primary key,
  order_id uuid references public.orders(id) on delete cascade,
  action text not null,                      -- status, call, edit_info, edit_items, booked, carrybee, …
  detail jsonb not null default '{}'::jsonb,
  actor_email text,
  actor_name text,
  actor_role text,
  created_at timestamptz not null default now()
);
create index if not exists order_activity_order_idx on public.order_activity (order_id, created_at desc);
create index if not exists order_activity_actor_idx on public.order_activity (actor_email, created_at desc);
alter table public.order_activity enable row level security;  -- server (service key) only
