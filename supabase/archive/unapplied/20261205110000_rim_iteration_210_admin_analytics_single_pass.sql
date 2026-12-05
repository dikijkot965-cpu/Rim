-- RIM Iteration 210 — staged single-pass admin analytics aggregation.
-- STATUS: UNAPPLIED. Keep under supabase/archive/unapplied/ until isolated-branch validation.
-- Replaces per-day correlated scans with one grouped scan per source table.

create or replace function public.rim_admin_analytics_timeseries(p_days integer default 14)
returns table(
  day date,
  registrations bigint,
  active_users bigint,
  messages bigint,
  comments bigint,
  channel_views bigint,
  ad_impressions bigint,
  ad_clicks bigint,
  poll_votes bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 14), 90));
  v_start date := current_date - v_days + 1;
  v_end date := current_date + 1;
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.app_user_roles r
       where r.user_id = auth.uid() and r.role = 'superadmin'
     ) then
    raise exception 'Доступ только для суперадминистратора' using errcode = '42501';
  end if;

  return query
  with days as (
    select generate_series(v_start::timestamp, (v_end - 1)::timestamp, interval '1 day')::date as day_key
  ),
  registrations as (
    select u.created_at::date as day_key, count(*) as registration_count
    from auth.users u
    where u.created_at >= v_start::timestamptz
      and u.created_at < v_end::timestamptz
    group by 1
  ),
  activity as (
    select
      e.created_at::date as day_key,
      count(distinct e.user_id) as active_user_count,
      count(*) filter (where e.event_type = 'channel_view') as channel_view_count
    from public.app_analytics_events e
    where e.created_at >= v_start::timestamptz
      and e.created_at < v_end::timestamptz
    group by 1
  ),
  messages as (
    select m.created_at::date as day_key, count(*) as message_count
    from public.chat_messages m
    where m.created_at >= v_start::timestamptz
      and m.created_at < v_end::timestamptz
    group by 1
  ),
  comments as (
    select c.created_at::date as day_key, count(*) as comment_count
    from public.channel_post_comments c
    where c.created_at >= v_start::timestamptz
      and c.created_at < v_end::timestamptz
    group by 1
  ),
  ad_activity as (
    select
      a.created_at::date as day_key,
      count(*) filter (where a.event_type = 'impression') as impression_count,
      count(*) filter (where a.event_type = 'click') as click_count
    from public.ad_events a
    where a.created_at >= v_start::timestamptz
      and a.created_at < v_end::timestamptz
    group by 1
  ),
  poll_votes as (
    select v.created_at::date as day_key, count(*) as vote_count
    from public.channel_poll_votes v
    where v.created_at >= v_start::timestamptz
      and v.created_at < v_end::timestamptz
    group by 1
  )
  select
    d.day_key,
    coalesce(r.registration_count, 0),
    coalesce(a.active_user_count, 0),
    coalesce(m.message_count, 0),
    coalesce(c.comment_count, 0),
    coalesce(a.channel_view_count, 0),
    coalesce(ad.impression_count, 0),
    coalesce(ad.click_count, 0),
    coalesce(pv.vote_count, 0)
  from days d
  left join registrations r on r.day_key = d.day_key
  left join activity a on a.day_key = d.day_key
  left join messages m on m.day_key = d.day_key
  left join comments c on c.day_key = d.day_key
  left join ad_activity ad on ad.day_key = d.day_key
  left join poll_votes pv on pv.day_key = d.day_key
  order by d.day_key;
end;
$function$;
