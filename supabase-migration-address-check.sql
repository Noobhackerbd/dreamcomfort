-- supabase-migration-address-check.sql — AI address check result on each order.
-- Run once in Supabase → SQL Editor. Safe to run again.
alter table public.orders add column if not exists address_check jsonb;
