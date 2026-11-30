-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function private.rim_user_owns_bot(p_bot_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public,auth as $$
 select exists(select 1 from public.rim_bots b where b.id=p_bot_id and b.owner_id=auth.uid() and b.is_active=true)
$$;
revoke all on function private.rim_user_owns_bot(uuid) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.rim_user_owns_bot(uuid) to authenticated;
drop policy if exists rim_bot_projects_owner_all on public.rim_bot_projects;
create policy rim_bot_projects_owner_all on public.rim_bot_projects for all to authenticated
using(owner_id=(select auth.uid()))
with check(owner_id=(select auth.uid()) and private.rim_user_owns_bot(bot_id));
drop function if exists public.rim_user_owns_bot(uuid);
