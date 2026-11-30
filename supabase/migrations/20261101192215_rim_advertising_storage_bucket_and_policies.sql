-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('rim-advertising','rim-advertising',true,5242880,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set
  public=true,
  file_size_limit=5242880,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists rim_advertising_admin_upload on storage.objects;
create policy rim_advertising_admin_upload on storage.objects
for insert to authenticated
with check (
  bucket_id='rim-advertising'
  and (storage.foldername(name))[1]=auth.uid()::text
  and exists (
    select 1 from public.app_user_roles r
    where r.user_id=auth.uid()
      and (r.role='superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  )
);
drop policy if exists rim_advertising_admin_delete on storage.objects;
create policy rim_advertising_admin_delete on storage.objects
for delete to authenticated
using (
  bucket_id='rim-advertising'
  and exists (
    select 1 from public.app_user_roles r
    where r.user_id=auth.uid()
      and (r.role='superadmin' or r.permissions @> '{"manage_ads": true}'::jsonb)
  )
);
