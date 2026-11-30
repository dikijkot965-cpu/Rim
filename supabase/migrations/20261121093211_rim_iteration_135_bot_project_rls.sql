-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.rim_bot_projects enable row level security;
alter table public.rim_bot_project_files enable row level security;
alter table public.rim_bot_project_versions enable row level security;
alter table public.rim_bot_runtime_state enable row level security;
alter table public.rim_bot_runtime_logs enable row level security;
drop policy if exists rim_bot_projects_owner_all on public.rim_bot_projects;
drop policy if exists rim_bot_project_files_owner_all on public.rim_bot_project_files;
drop policy if exists rim_bot_project_versions_owner_read on public.rim_bot_project_versions;
drop policy if exists rim_bot_runtime_state_owner_read on public.rim_bot_runtime_state;
drop policy if exists rim_bot_runtime_logs_owner_read on public.rim_bot_runtime_logs;
create policy rim_bot_projects_owner_all on public.rim_bot_projects for all to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()) and exists(select 1 from public.rim_bots b where b.id=bot_id and b.owner_id=(select auth.uid())));
create policy rim_bot_project_files_owner_all on public.rim_bot_project_files for all to authenticated using(owner_id=(select auth.uid()) and exists(select 1 from public.rim_bot_projects p where p.id=project_id and p.owner_id=(select auth.uid()))) with check(owner_id=(select auth.uid()) and exists(select 1 from public.rim_bot_projects p where p.id=project_id and p.owner_id=(select auth.uid())));
create policy rim_bot_project_versions_owner_read on public.rim_bot_project_versions for select to authenticated using(owner_id=(select auth.uid()));
create policy rim_bot_runtime_state_owner_read on public.rim_bot_runtime_state for select to authenticated using(owner_id=(select auth.uid()));
create policy rim_bot_runtime_logs_owner_read on public.rim_bot_runtime_logs for select to authenticated using(owner_id=(select auth.uid()));
revoke all on public.rim_bot_projects,public.rim_bot_project_files,public.rim_bot_project_versions,public.rim_bot_runtime_state,public.rim_bot_runtime_logs from anon;
grant select,insert,update,delete on public.rim_bot_projects,public.rim_bot_project_files to authenticated;
grant select on public.rim_bot_project_versions,public.rim_bot_runtime_state,public.rim_bot_runtime_logs to authenticated;
