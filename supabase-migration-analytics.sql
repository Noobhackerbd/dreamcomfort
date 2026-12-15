-- supabase-migration-analytics.sql — fast visitor stats for the admin Dashboard / Analytics.
-- Run once in Supabase → SQL Editor. Safe to re-run. Read-only function: it changes no data.
--
-- Without it the admin pages still work, but they page through every page_visits row
-- (tens of thousands for a 30-day range), which is slower.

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

revoke all on function dc_visit_stats(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function dc_visit_stats(timestamptz, timestamptz) to service_role;
