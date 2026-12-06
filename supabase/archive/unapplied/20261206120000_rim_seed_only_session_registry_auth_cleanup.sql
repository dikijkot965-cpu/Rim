-- Keep the private Seed-only session registry synchronized with Supabase Auth.
-- Deleting an Auth session revokes refresh capability, but already-issued JWTs can
-- remain valid until expiry. The restrictive Seed-only RLS gate also checks this
-- private registry, so its row must not outlive the corresponding Auth session.
--
-- This trigger is deliberately narrow: it removes only the registry row matching
-- the deleted Auth session ID AND owner. It does not change other devices' sessions.

create or replace function private.rim_cleanup_seed_only_session_registry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.rim_seed_only_sessions
  where session_id = old.id
    and user_id = old.user_id;

  return old;
end;
$$;

revoke all on function private.rim_cleanup_seed_only_session_registry() from public, anon, authenticated, service_role;

drop trigger if exists rim_cleanup_seed_only_session_registry on auth.sessions;

create trigger rim_cleanup_seed_only_session_registry
after delete on auth.sessions
for each row
execute function private.rim_cleanup_seed_only_session_registry();
