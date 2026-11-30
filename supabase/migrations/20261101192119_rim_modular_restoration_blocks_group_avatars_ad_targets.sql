-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

-- RIM additive restoration: group avatars, personal blocks, ad targeting and finance.
alter table public.conversations
  add column if not exists avatar_path text;

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
drop policy if exists rim_user_blocks_select_own on public.user_blocks;
create policy rim_user_blocks_select_own on public.user_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
drop policy if exists rim_user_blocks_insert_own on public.user_blocks;
create policy rim_user_blocks_insert_own on public.user_blocks
  for insert to authenticated with check (blocker_id = (select auth.uid()) and blocked_id <> (select auth.uid()));
drop policy if exists rim_user_blocks_delete_own on public.user_blocks;
create policy rim_user_blocks_delete_own on public.user_blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));

alter table public.ad_campaign_targets enable row level security;
drop policy if exists rim_ad_targets_admin_all on public.ad_campaign_targets;
create policy rim_ad_targets_admin_all on public.ad_campaign_targets
  for all to authenticated
  using (exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid())
      and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  ))
  with check (exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid())
      and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  ));
drop policy if exists rim_ad_targets_read_authenticated on public.ad_campaign_targets;
create policy rim_ad_targets_read_authenticated on public.ad_campaign_targets
  for select to authenticated using (
    exists (
      select 1 from public.ad_campaigns c
      where c.id = campaign_id and c.status = 'active'
        and (c.starts_at is null or c.starts_at <= now())
        and (c.ends_at is null or c.ends_at > now())
    )
  );

create table if not exists public.ad_campaign_financials (
  campaign_id uuid primary key references public.ad_campaigns(id) on delete cascade,
  contract_amount numeric(12,2) not null default 0 check (contract_amount >= 0),
  currency text not null default 'RUB',
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid','pending','paid','refunded')),
  updated_at timestamptz not null default now()
);
alter table public.ad_campaign_financials enable row level security;
drop policy if exists rim_ad_financials_admin_all on public.ad_campaign_financials;
create policy rim_ad_financials_admin_all on public.ad_campaign_financials
  for all to authenticated
  using (exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid())
      and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  ))
  with check (exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid())
      and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  ));

create index if not exists user_blocks_blocked_id_idx on public.user_blocks(blocked_id);
create index if not exists ad_campaign_targets_channel_idx on public.ad_campaign_targets(channel_id) where channel_id is not null;
