-- supabase-migration-cancel-reason.sql — why an order was cancelled (asked in the admin).
-- Run once in Supabase → SQL Editor. Safe to run again.
alter table public.orders add column if not exists cancel_reason text;
