-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_admin_analytics_timeseries(p_days integer default 14)
returns table(day date,registrations bigint,active_users bigint,messages bigint,comments bigint,channel_views bigint,ad_impressions bigint,ad_clicks bigint,poll_votes bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Доступ только для суперадминистратора'; end if;
 return query
 with days as (
  select generate_series(current_date-greatest(1,least(coalesce(p_days,14),90))+1,current_date,interval '1 day')::date as d
 )
 select days.d,
  (select count(*) from auth.users u where u.created_at::date=days.d),
  (select count(distinct e.user_id) from public.app_analytics_events e where e.created_at::date=days.d),
  (select count(*) from public.chat_messages m where m.created_at::date=days.d),
  (select count(*) from public.channel_post_comments c where c.created_at::date=days.d),
  (select count(*) from public.app_analytics_events e where e.event_type='channel_view' and e.created_at::date=days.d),
  (select count(*) from public.ad_events a where a.event_type='impression' and a.created_at::date=days.d),
  (select count(*) from public.ad_events a where a.event_type='click' and a.created_at::date=days.d),
  (select count(*) from public.channel_poll_votes v where v.created_at::date=days.d)
 from days order by days.d;
end $$;
revoke all on function public.rim_admin_analytics_timeseries(integer) from public,anon;
grant execute on function public.rim_admin_analytics_timeseries(integer) to authenticated;
notify pgrst,'reload schema';
