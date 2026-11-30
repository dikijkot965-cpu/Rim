-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

drop policy if exists rim_e2e_device_owner_all on public.rim_e2e_devices;
drop policy if exists rim_e2e_device_public_read on public.rim_e2e_devices;
create policy rim_e2e_device_read_active on public.rim_e2e_devices for select to authenticated using(status='active' or user_id=(select auth.uid()));
create policy rim_e2e_device_insert_owner on public.rim_e2e_devices for insert to authenticated with check(user_id=(select auth.uid()));
create policy rim_e2e_device_update_owner on public.rim_e2e_devices for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy rim_e2e_device_delete_owner on public.rim_e2e_devices for delete to authenticated using(user_id=(select auth.uid()));
drop policy if exists rim_e2e_signed_prekey_owner_all on public.rim_e2e_signed_prekeys;
drop policy if exists rim_e2e_signed_prekey_read on public.rim_e2e_signed_prekeys;
create policy rim_e2e_signed_prekey_read_active on public.rim_e2e_signed_prekeys for select to authenticated using(exists(select 1 from public.rim_e2e_devices d where d.id=device_id and d.status='active'));
create policy rim_e2e_signed_prekey_insert_owner on public.rim_e2e_signed_prekeys for insert to authenticated with check(exists(select 1 from public.rim_e2e_devices d where d.id=device_id and d.user_id=(select auth.uid())));
create policy rim_e2e_signed_prekey_update_owner on public.rim_e2e_signed_prekeys for update to authenticated using(exists(select 1 from public.rim_e2e_devices d where d.id=device_id and d.user_id=(select auth.uid()))) with check(exists(select 1 from public.rim_e2e_devices d where d.id=device_id and d.user_id=(select auth.uid())));
create policy rim_e2e_signed_prekey_delete_owner on public.rim_e2e_signed_prekeys for delete to authenticated using(exists(select 1 from public.rim_e2e_devices d where d.id=device_id and d.user_id=(select auth.uid())));
