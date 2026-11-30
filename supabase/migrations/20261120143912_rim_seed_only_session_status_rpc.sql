-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_seed_only_session_status(p_user_id uuid,p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(
    select 1 from private.rim_seed_only_sessions
    where user_id=p_user_id and session_id=p_session_id
  );
$$;
revoke all on function public.rim_seed_only_session_status(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rim_seed_only_session_status(uuid,uuid) to service_role;
