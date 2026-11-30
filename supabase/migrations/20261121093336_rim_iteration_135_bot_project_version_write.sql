-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

drop policy if exists rim_bot_project_versions_owner_insert on public.rim_bot_project_versions;
create policy rim_bot_project_versions_owner_insert on public.rim_bot_project_versions for insert to authenticated with check(owner_id=(select auth.uid()) and exists(select 1 from public.rim_bot_projects p where p.id=project_id and p.owner_id=(select auth.uid())));
grant insert on public.rim_bot_project_versions to authenticated;
