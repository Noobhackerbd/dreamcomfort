-- supabase-migration-courier-audit.sql — Admin → কুরিয়ার হিসাব (courier payment check).
-- Run once in Supabase → SQL Editor. Safe to run again.
--
-- Every line of every courier invoice the owner uploads (Pathao "paid invoice" CSV, CarryBee
-- invoice CSV). The page compares them with our orders: unpaid delivered orders, short
-- collections, wrong fees, return fees on delivered parcels, returns not handed back.
create table if not exists public.courier_invoice_lines (
  id              bigserial primary key,
  line_key        text not null unique,      -- courier|consignment|type|date|payout (same line uploaded twice = one row)
  courier         text not null,             -- pathao | carrybee | other
  consignment     text not null,
  line_type       text not null,             -- delivery | return | insta_fee | exchange | returned_to_merchant | paid_return | lost …
  line_date       timestamptz,
  order_number    text,
  order_id        uuid references public.orders(id) on delete set null,
  phone           text,
  collectable     numeric(12,2) not null default 0,
  collected       numeric(12,2) not null default 0,
  delivery_fee    numeric(12,2) not null default 0,
  cod_fee         numeric(12,2) not null default 0,
  discount        numeric(12,2) not null default 0,
  promo           numeric(12,2) not null default 0,
  additional      numeric(12,2) not null default 0,
  compensation    numeric(12,2) not null default 0,
  adjustment      numeric(12,2) not null default 0,
  final_fee       numeric(12,2) not null default 0,
  payout          numeric(12,2) not null default 0,
  weight          numeric(8,2),
  invoice_id      text,
  payment_status  text,
  invoice_file    text,
  uploaded_by     text,
  uploaded_at     timestamptz not null default now()
);
create index if not exists cil_consignment_idx on public.courier_invoice_lines (consignment);
create index if not exists cil_order_idx on public.courier_invoice_lines (order_id);
create index if not exists cil_order_number_idx on public.courier_invoice_lines (order_number);
create index if not exists cil_date_idx on public.courier_invoice_lines (line_date desc);
alter table public.courier_invoice_lines enable row level security; -- server (service role) only
