-- supabase-migration-analytics.sql — makes the admin Dashboard / Analytics fast.
-- Run once in Supabase → SQL Editor (paste all, Run). Safe to re-run. Changes no data.
--
-- Why: events_log (pixel events) grows ~6,000 rows a day. Counting it by event name over
-- weeks took 8–17 seconds and sometimes hit the database timeout. The index below lets
-- Postgres count straight from the index; the two functions return ready-made totals.
-- Without this file the admin pages still work, just slower (and some pixel numbers show —).

-- 1) Index for counting pixel events by name / source / time.
--    Takes a few seconds on a big table; event writes wait meanwhile, so run it at a quiet hour.
create index if not exists idx_events_name_src_created on events_log (event_name, source, created_at);

-- 2) Visitors: unique per Dhaka day, sessions per hour, and the window total — one call.
create or replace function dc_visit_stats(p_from timestamptz, p_to timestamptz)
returns table(day text, hour int, visitors bigint, sessions bigint)
language sql stable security definer set search_path = public as $$
  select
    case when grouping(s.d) = 0 then to_char(s.d, 'YYYY-MM-DD') end as day,
    case when grouping(s.h) = 0 then s.h end as hour,
    count(distinct s.vid) as visitors,
    count(*) as sessions
  from (
    select (created_at at time zone 'Asia/Dhaka')::date as d,
           extract(hour from created_at at time zone 'Asia/Dhaka')::int as h,
           coalesce(visitor_id, id::text) as vid
    from page_visits
    where created_at >= p_from and created_at < p_to
  ) s
  group by grouping sets ((), (s.d), (s.h));
$$;

-- 3) Pixel event totals (funnel + tracking checks), optionally per Dhaka day.
create or replace function dc_event_counts(p_from timestamptz, p_to timestamptz, p_by_day boolean default false)
returns table(day text, event_name text, source text, n bigint)
language sql stable security definer set search_path = public as $$
  select
    case when p_by_day then to_char((created_at at time zone 'Asia/Dhaka')::date, 'YYYY-MM-DD') end as day,
    event_name, source, count(*) as n
  from events_log
  where event_name in ('PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase')
    and created_at >= p_from and created_at < p_to
  group by 1, 2, 3;
$$;

revoke all on function dc_visit_stats(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function dc_visit_stats(timestamptz, timestamptz) to service_role;
revoke all on function dc_event_counts(timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function dc_event_counts(timestamptz, timestamptz, boolean) to service_role;
