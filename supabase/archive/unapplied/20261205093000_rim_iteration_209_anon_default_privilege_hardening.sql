-- RIM Iteration 209 — staged least-privilege hardening.
-- STATUS: UNAPPLIED. This file is intentionally stored under supabase/archive/unapplied/.
-- Do not move into supabase/migrations/ or apply to production until validated on an isolated
-- Supabase branch and the RPC inventory has been reviewed for explicit grants.

begin;

-- RLS is enabled on all 188 public tables and the production catalog has no anon/PUBLIC
-- policies for these tables. Remove redundant anonymous SQL privileges rather than relying
-- on RLS as the only barrier. Authenticated and service_role table grants are left unchanged.
revoke all privileges on all tables in schema public from anon;
revoke all privileges on all sequences in schema public from anon;

-- Future objects created by either known owner must not silently inherit anonymous access.
alter default privileges for role postgres in schema public
  revoke all on tables from anon;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated, service_role;

alter default privileges for role supabase_admin in schema public
  revoke all on tables from anon;
alter default privileges for role supabase_admin in schema public
  revoke all on sequences from anon;
alter default privileges for role supabase_admin in schema public
  revoke execute on functions from anon, authenticated, service_role;

commit;
