-- supabase-migration-phone-local.sql — remove the 88 from saved phone numbers.
-- Orders (and the customers list) now store 01XXXXXXXXX. New orders already do.
-- Run ONCE in Supabase → SQL Editor, AFTER the new code is live (it reads both forms).
-- Safe to re-run. Only touches numbers that are a valid BD mobile with 88 / +88 / 0088.

-- 1) Orders: 8801XXXXXXXXX / +8801XXXXXXXXX → 01XXXXXXXXX
update orders
set customer_phone = '0' || right(regexp_replace(customer_phone, '\D', '', 'g'), 10)
where regexp_replace(customer_phone, '\D', '', 'g') ~ '^(00)?8801[3-9][0-9]{8}$';

-- 2) Customers list: same, but skip a number that already has a 01… row (no duplicates).
update customers c
set phone = '0' || right(regexp_replace(c.phone, '\D', '', 'g'), 10)
where regexp_replace(c.phone, '\D', '', 'g') ~ '^(00)?8801[3-9][0-9]{8}$'
  and not exists (
    select 1 from customers c2
    where c2.phone = '0' || right(regexp_replace(c.phone, '\D', '', 'g'), 10)
  );

-- Check: how many are left with 88 (should be 0 for orders)
select
  (select count(*) from orders where customer_phone ~ '^\+?88') as orders_with_88,
  (select count(*) from customers where phone ~ '^\+?88') as customers_with_88;
