\set ON_ERROR_STOP on

create extension if not exists pgcrypto;
do $do$ begin create role anon nologin; exception when duplicate_object then null; end; $do$;
do $do$ begin create role authenticated nologin; exception when duplicate_object then null; end; $do$;
create schema auth;
create schema private;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.channels (
  id uuid primary key,
  owner_id uuid not null references auth.users(id),
  is_public boolean not null default false
);
create table public.channel_members (
  channel_id uuid not null references public.channels(id),
  user_id uuid not null references auth.users(id),
  role text not null default 'subscriber',
  joined_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create table public.channel_posts (
  id uuid primary key,
  channel_id uuid not null references public.channels(id),
  created_at timestamptz not null default now()
);
create table public.channel_reactions (
  id uuid primary key,
  post_id uuid not null references public.channel_posts(id),
  user_id uuid not null references auth.users(id),
  emoji text not null
);

insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003'),
  ('00000000-0000-4000-8000-000000000004');
insert into public.channels(id, owner_id, is_public) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', false),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', true);
insert into public.channel_members(channel_id, user_id, role, joined_at) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'subscriber', '2026-01-02T10:00:00Z');
insert into public.channel_posts(id, channel_id, created_at) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '2026-01-02T11:00:00Z');
insert into public.channel_reactions(id, post_id, user_id, emoji) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '👍');

create function public.app_can_manage_channel(p_channel_id uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.channels c
    where c.id = p_channel_id
      and (
        c.owner_id = auth.uid()
        or exists (
          select 1 from public.channel_members cm
          where cm.channel_id = c.id
            and cm.user_id = auth.uid()
            and cm.role in ('admin', 'moderator')
        )
      )
  )
$$;

alter table public.channels enable row level security;
create policy channels_visible_to_public_or_members on public.channels
  for select to authenticated
  using (
    is_public
    or owner_id = auth.uid()
    or exists (
      select 1 from public.channel_members cm
      where cm.channel_id = channels.id and cm.user_id = auth.uid()
    )
  );
alter table public.channel_members enable row level security;
create policy channel_members_self_read on public.channel_members
  for select to authenticated using (user_id = auth.uid());
grant usage on schema public, auth to authenticated;
grant select on public.channels, public.channel_members to authenticated;

\ir ../../supabase/migrations/20261227183000_rim_channel_daily_analytics_v1.sql

-- The old reaction row was assigned a migration-time created_at default and
-- must not be backfilled as though it happened on the migration date.
do $check$
begin
  if exists (
    select 1 from public.channel_daily_stats
    where channel_id = '10000000-0000-4000-8000-000000000001'
      and stat_date = date '2026-01-02'
      and reactions_count <> 0
  ) then
    raise exception 'historical_reactions_were_misattributed';
  end if;
  if not exists (
    select 1 from public.channel_daily_stats
    where channel_id = '10000000-0000-4000-8000-000000000001'
      and stat_date = date '2026-01-02'
      and subscribers_count = 1 and posts_count = 1
  ) then
    raise exception 'channel_daily_backfill_failed';
  end if;
end; $check$;

-- Insert fresh events after trigger installation.
insert into public.channel_members(channel_id, user_id, role)
values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'subscriber');
insert into public.channel_posts(id, channel_id)
values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001');
insert into public.channel_reactions(id, post_id, user_id, emoji)
values ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', '🔥');

-- The unique index caps one authenticated view per channel/day without
-- granting read access to event rows.
do $check$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'channel_views_unique_user_day_idx'
      and indexdef ilike '%UNIQUE%'
  ) then
    raise exception 'channel_view_daily_uniqueness_index_missing';
  end if;
end; $check$;

-- Member may record one private-channel view for themselves.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
insert into public.channel_views(channel_id, user_id)
values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002');
do $check$
begin
  if (select count(*) from public.channel_daily_stats
      where channel_id = '10000000-0000-4000-8000-000000000001'
        and stat_date = (now() at time zone 'UTC')::date) <> 0 then
    raise exception 'non_manager_read_daily_stats';
  end if;
  begin
    if exists (select channel_id, user_id, view_date from public.channel_views) then
      raise exception 'channel_views_rows_must_remain_invisible';
    end if;
  exception when insufficient_privilege then
    null;
  end;
end; $check$;

insert into public.channel_views(channel_id, user_id)
values ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002');

-- A user outside the private channel cannot attribute a view to it.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', false);
do $check$
begin
  begin
    insert into public.channel_views(channel_id, user_id)
    values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004');
    raise exception 'private_channel_view_policy_should_deny_outsider';
  exception when insufficient_privilege then
    null;
  end;
end; $check$;

reset role;
insert into public.channel_views(channel_id, user_id)
values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')
on conflict (channel_id, user_id, view_date) do nothing;
do $check$
begin
  if (select count(*) from public.channel_views
      where channel_id = '10000000-0000-4000-8000-000000000001'
        and user_id = '00000000-0000-4000-8000-000000000002'
        and view_date = (now() at time zone 'UTC')::date) <> 1 then
    raise exception 'channel_view_daily_uniqueness_failed';
  end if;
end; $check$;

-- Replaying the migration must preserve reaction events accumulated after rollout.
\\ir ../../supabase/migrations/20261227183000_rim_channel_daily_analytics_v1.sql
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
set role authenticated;
do $check$
declare
  stats record;
begin
  select views_count, subscribers_count, posts_count, reactions_count
    into stats
  from public.channel_daily_stats
  where channel_id = '10000000-0000-4000-8000-000000000001'
    and stat_date = (now() at time zone 'UTC')::date;
  if stats.views_count <> 1 or stats.subscribers_count <> 1
     or stats.posts_count <> 1 or stats.reactions_count <> 1 then
    raise exception 'channel_daily_trigger_counts_incorrect: %, %, %, %',
      stats.views_count, stats.subscribers_count, stats.posts_count, stats.reactions_count;
  end if;
end; $check$;
reset role;

select 'channel daily analytics integration passed' as result;
