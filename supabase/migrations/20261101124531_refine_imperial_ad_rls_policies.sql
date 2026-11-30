-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

drop policy if exists ad_campaigns_admin_all on public.ad_campaigns;
drop policy if exists ad_campaigns_active_read on public.ad_campaigns;
create policy ad_campaigns_read on public.ad_campaigns
for select to authenticated
using (
  (status = 'active'
   and (starts_at is null or starts_at <= now())
   and (ends_at is null or ends_at > now()))
  or exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid())
      and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  )
);
create policy ad_campaigns_admin_insert on public.ad_campaigns
for insert to authenticated
with check (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
));
create policy ad_campaigns_admin_update on public.ad_campaigns
for update to authenticated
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
create policy ad_campaigns_admin_delete on public.ad_campaigns
for delete to authenticated
using (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
));

drop policy if exists ad_targets_admin_all on public.ad_campaign_targets;
drop policy if exists ad_targets_active_read on public.ad_campaign_targets;
create policy ad_targets_read on public.ad_campaign_targets
for select to authenticated
using (
  exists (
    select 1 from public.ad_campaigns c
    where c.id = campaign_id and c.status = 'active'
      and (c.starts_at is null or c.starts_at <= now())
      and (c.ends_at is null or c.ends_at > now())
  )
  or exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid())
      and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  )
);
create policy ad_targets_admin_insert on public.ad_campaign_targets
for insert to authenticated
with check (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
));
create policy ad_targets_admin_update on public.ad_campaign_targets
for update to authenticated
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
create policy ad_targets_admin_delete on public.ad_campaign_targets
for delete to authenticated
using (exists (
  select 1 from public.app_user_roles r
  where r.user_id = (select auth.uid())
    and (r.role = 'superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
));
