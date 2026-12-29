-- RIM channel analytics: durable daily aggregates for channel owners and managers.
-- The old UI queried channel_daily_stats without a migration creating or maintaining it.
-- This migration makes the counters explicit, RLS-protected and trigger-maintained.

create table if not exists public.channel_views (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  view_date date not null default ((now() at time zone 'UTC')::date)
);

alter table public.channel_views
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists view_date date not null default ((now() at time zone 'UTC')::date);

update public.channel_views set created_at = now() where created_at is null;
update public.channel_views
set view_date = (created_at at time zone 'UTC')::date
where created_at is not null
  and view_date is distinct from (created_at at time zone 'UTC')::date;

alter table public.channel_views
  alter column created_at set default now(),
  alter column created_at set not null,
  alter column view_date set default ((now() at time zone 'UTC')::date),
  alter column view_date set not null;

create index if not exists channel_views_channel_date_idx
  on public.channel_views(channel_id, view_date desc);
-- Count at most one view per authenticated user/channel/day to limit trivial inflation.
create unique index if not exists channel_views_unique_user_day_idx
  on public.channel_views(channel_id, user_id, view_date);

alter table public.channel_views enable row level security;
drop policy if exists channel_views_insert_self on public.channel_views;
create policy channel_views_insert_self on public.channel_views
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.channels c
      where c.id = channel_views.channel_id
        and (
          c.is_public is true
          or c.owner_id = (select auth.uid())
          or exists (
            select 1 from public.channel_members cm
            where cm.channel_id = c.id and cm.user_id = (select auth.uid())
          )
        )
    )
  );
revoke all on public.channel_views from public, anon, authenticated;
grant insert on public.channel_views to authenticated;
-- ON CONFLICT needs column-level SELECT rights; RLS has no SELECT policy, so rows remain invisible.
grant select (channel_id, user_id, view_date) on public.channel_views to authenticated;

create table if not exists public.channel_daily_stats (
  channel_id uuid not null references public.channels(id) on delete cascade,
  stat_date date not null,
  views_count bigint not null default 0 check (views_count >= 0),
  subscribers_count bigint not null default 0 check (subscribers_count >= 0),
  posts_count bigint not null default 0 check (posts_count >= 0),
  reactions_count bigint not null default 0 check (reactions_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (channel_id, stat_date)
);

alter table public.channel_daily_stats
  add column if not exists views_count bigint not null default 0,
  add column if not exists subscribers_count bigint not null default 0,
  add column if not exists posts_count bigint not null default 0,
  add column if not exists reactions_count bigint not null default 0,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists channel_daily_stats_channel_date_uidx
  on public.channel_daily_stats(channel_id, stat_date);
create index if not exists channel_daily_stats_date_idx
  on public.channel_daily_stats(stat_date desc);

alter table public.channel_daily_stats enable row level security;
drop policy if exists channel_daily_stats_manager_read on public.channel_daily_stats;
create policy channel_daily_stats_manager_read on public.channel_daily_stats
  for select to authenticated
  using (public.app_can_manage_channel(channel_id));
revoke all on public.channel_daily_stats from public, anon, authenticated;
grant select on public.channel_daily_stats to authenticated;

-- Reaction rows predate the aggregate table; adding a timestamp lets the
-- initial backfill and future trigger events use the same UTC day boundary.
alter table public.channel_reactions
  add column if not exists created_at timestamptz not null default now();

update public.channel_reactions set created_at = now() where created_at is null;
alter table public.channel_reactions
  alter column created_at set default now(),
  alter column created_at set not null;

create or replace function private.rim_channel_stats_add(
  p_channel_id uuid,
  p_stat_date date,
  p_metric text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_views bigint := 0;
  v_subscribers bigint := 0;
  v_posts bigint := 0;
  v_reactions bigint := 0;
begin
  if p_channel_id is null or p_stat_date is null then return; end if;
  case p_metric
    when 'views' then v_views := 1;
    when 'subscribers' then v_subscribers := 1;
    when 'posts' then v_posts := 1;
    when 'reactions' then v_reactions := 1;
    else raise exception 'unsupported_channel_stat_metric';
  end case;

  insert into public.channel_daily_stats(
    channel_id, stat_date, views_count, subscribers_count, posts_count, reactions_count, updated_at
  ) values (
    p_channel_id, p_stat_date, v_views, v_subscribers, v_posts, v_reactions, now()
  )
  on conflict (channel_id, stat_date) do update set
    views_count = public.channel_daily_stats.views_count + excluded.views_count,
    subscribers_count = public.channel_daily_stats.subscribers_count + excluded.subscribers_count,
    posts_count = public.channel_daily_stats.posts_count + excluded.posts_count,
    reactions_count = public.channel_daily_stats.reactions_count + excluded.reactions_count,
    updated_at = now();
end;
$$;

create or replace function private.rim_channel_stats_record_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_channel_id uuid;
  v_stat_date date;
  v_metric text;
begin
  if tg_table_name = 'channel_views' then
    v_channel_id := new.channel_id;
    v_stat_date := new.view_date;
    v_metric := 'views';
  elsif tg_table_name = 'channel_members' then
    v_channel_id := new.channel_id;
    v_stat_date := (coalesce(new.joined_at, now()) at time zone 'UTC')::date;
    v_metric := 'subscribers';
  elsif tg_table_name = 'channel_posts' then
    v_channel_id := new.channel_id;
    v_stat_date := (coalesce(new.created_at, now()) at time zone 'UTC')::date;
    v_metric := 'posts';
  elsif tg_table_name = 'channel_reactions' then
    select p.channel_id into v_channel_id
    from public.channel_posts p
    where p.id = new.post_id;
    v_stat_date := (coalesce(new.created_at, now()) at time zone 'UTC')::date;
    v_metric := 'reactions';
  else
    return new;
  end if;

  perform private.rim_channel_stats_add(v_channel_id, v_stat_date, v_metric);
  return new;
end;
$$;

revoke all on function private.rim_channel_stats_add(uuid, date, text) from public, anon, authenticated;
revoke all on function private.rim_channel_stats_record_event() from public, anon, authenticated;

drop trigger if exists rim_channel_stats_view_insert on public.channel_views;
create trigger rim_channel_stats_view_insert
  after insert on public.channel_views
  for each row execute function private.rim_channel_stats_record_event();

drop trigger if exists rim_channel_stats_member_insert on public.channel_members;
create trigger rim_channel_stats_member_insert
  after insert on public.channel_members
  for each row execute function private.rim_channel_stats_record_event();

drop trigger if exists rim_channel_stats_post_insert on public.channel_posts;
create trigger rim_channel_stats_post_insert
  after insert on public.channel_posts
  for each row execute function private.rim_channel_stats_record_event();

drop trigger if exists rim_channel_stats_reaction_insert on public.channel_reactions;
create trigger rim_channel_stats_reaction_insert
  after insert on public.channel_reactions
  for each row execute function private.rim_channel_stats_record_event();

-- Backfill the aggregate from source rows already retained by RIM.
with events as (
  select channel_id, view_date as stat_date, count(*)::bigint as views_count,
         0::bigint as subscribers_count, 0::bigint as posts_count, 0::bigint as reactions_count
  from public.channel_views group by channel_id, view_date
  union all
  select channel_id, (joined_at at time zone 'UTC')::date, 0, count(*)::bigint, 0, 0
  from public.channel_members group by channel_id, (joined_at at time zone 'UTC')::date
  union all
  select channel_id, (created_at at time zone 'UTC')::date, 0, 0, count(*)::bigint, 0
  from public.channel_posts group by channel_id, (created_at at time zone 'UTC')::date
  -- Historical reactions are excluded: adding created_at above assigns a
  -- migration-time default to pre-existing rows, not their true event time.
  -- New reaction inserts are counted by the trigger from this migration onward.
), totals as (
  select channel_id, stat_date,
         sum(views_count)::bigint as views_count,
         sum(subscribers_count)::bigint as subscribers_count,
         sum(posts_count)::bigint as posts_count,
         sum(reactions_count)::bigint as reactions_count
  from events
  group by channel_id, stat_date
)
insert into public.channel_daily_stats(
  channel_id, stat_date, views_count, subscribers_count, posts_count, reactions_count, updated_at
)
select channel_id, stat_date, views_count, subscribers_count, posts_count, reactions_count, now()
from totals
on conflict (channel_id, stat_date) do update set
  views_count = excluded.views_count,
  subscribers_count = excluded.subscribers_count,
  posts_count = excluded.posts_count,
  reactions_count = excluded.reactions_count,
  updated_at = now();

comment on table public.channel_daily_stats is
  'Daily channel metrics maintained by trusted database triggers; readable only by channel managers.';
notify pgrst, 'reload schema';
