-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 5000),
  media_url text,
  destination_url text,
  placement text not null default 'channel_feed'
    check (placement in ('channel_feed','app_banner','sidebar')),
  status text not null default 'draft'
    check (status in ('draft','active','paused','completed')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.ad_campaign_targets (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  target_type text not null check (target_type in ('channel','user')),
  channel_id uuid references public.channels(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint ad_campaign_targets_exactly_one_target check (
    (target_type = 'channel' and channel_id is not null and user_id is null)
    or (target_type = 'user' and user_id is not null and channel_id is null)
  )
);

create unique index if not exists ad_campaign_targets_channel_uq
  on public.ad_campaign_targets(campaign_id, channel_id) where channel_id is not null;
create unique index if not exists ad_campaign_targets_user_uq
  on public.ad_campaign_targets(campaign_id, user_id) where user_id is not null;
create index if not exists ad_campaigns_status_dates_idx
  on public.ad_campaigns(status, starts_at, ends_at);
create index if not exists ad_campaign_targets_campaign_idx
  on public.ad_campaign_targets(campaign_id);

create table if not exists public.ad_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('impression','click')),
  channel_id uuid references public.channels(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ad_events_campaign_type_idx
  on public.ad_events(campaign_id, event_type, created_at desc);

alter table public.ad_campaigns enable row level security;
alter table public.ad_campaign_targets enable row level security;
alter table public.ad_events enable row level security;

drop policy if exists ad_campaigns_admin_all on public.ad_campaigns;
create policy ad_campaigns_admin_all on public.ad_campaigns
for all to authenticated
using (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or coalesce((r.permissions->>'manage_ads')::boolean, false))
))
with check (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or coalesce((r.permissions->>'manage_ads')::boolean, false))
));

drop policy if exists ad_campaigns_active_read on public.ad_campaigns;
create policy ad_campaigns_active_read on public.ad_campaigns
for select to authenticated
using (
  status = 'active'
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
);

drop policy if exists ad_targets_admin_all on public.ad_campaign_targets;
create policy ad_targets_admin_all on public.ad_campaign_targets
for all to authenticated
using (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or coalesce((r.permissions->>'manage_ads')::boolean, false))
))
with check (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or coalesce((r.permissions->>'manage_ads')::boolean, false))
));

drop policy if exists ad_targets_active_read on public.ad_campaign_targets;
create policy ad_targets_active_read on public.ad_campaign_targets
for select to authenticated
using (exists (
  select 1 from public.ad_campaigns c
  where c.id = campaign_id and c.status = 'active'
    and (c.starts_at is null or c.starts_at <= now())
    and (c.ends_at is null or c.ends_at > now())
));

drop policy if exists ad_events_admin_read on public.ad_events;
create policy ad_events_admin_read on public.ad_events
for select to authenticated
using (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or coalesce((r.permissions->>'manage_ads')::boolean, false))
));

drop policy if exists ad_events_owner_insert on public.ad_events;
create policy ad_events_owner_insert on public.ad_events
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.ad_campaigns c
    where c.id = campaign_id and c.status = 'active'
      and (c.starts_at is null or c.starts_at <= now())
      and (c.ends_at is null or c.ends_at > now())
  )
);

grant select, insert, update, delete on public.ad_campaigns to authenticated;
grant select, insert, update, delete on public.ad_campaign_targets to authenticated;
grant select, insert on public.ad_events to authenticated;
grant usage, select on sequence public.ad_events_id_seq to authenticated;
