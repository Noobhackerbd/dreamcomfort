-- supabase-migration-app.sql — Android admin app push notifications.
-- Run once in Supabase → SQL Editor. Safe to run again.
create table if not exists public.app_push_tokens (
  token        text primary key,          -- Firebase Cloud Messaging token of one phone
  admin_email  text not null,
  role         text,                      -- owner / manager (managers only get order pushes)
  device       text,
  updated_at   timestamptz not null default now()
);
alter table public.app_push_tokens enable row level security; -- server (service role) only
