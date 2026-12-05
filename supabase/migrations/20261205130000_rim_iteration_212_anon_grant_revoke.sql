-- RIM Iteration 212 — remove redundant anonymous SQL privileges.
-- Production catalog check: 188/188 public tables have RLS enabled and zero public policies
-- target anon; 76 objects carried anon table grants, 23 sequences carried anon usage grants.
-- This migration does not change authenticated/service_role grants or function EXECUTE ACLs.

begin;

revoke all privileges on all tables in schema public from anon;
revoke all privileges on all sequences in schema public from anon;

alter default privileges for role postgres in schema public
  revoke all on tables from anon;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon;

alter default privileges for role supabase_admin in schema public
  revoke all on tables from anon;
alter default privileges for role supabase_admin in schema public
  revoke all on sequences from anon;

commit;
