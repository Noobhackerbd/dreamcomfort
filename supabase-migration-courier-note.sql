-- supabase-migration-courier-note.sql
-- A separate note for the courier (rider instructions: call first, deliver after 5 pm,
-- landmark …). Only this is sent to CarryBee / Pathao as the special instruction; the
-- order's "notes" stay inside the shop. Run once in Supabase → SQL editor.
alter table public.orders add column if not exists courier_note text;
