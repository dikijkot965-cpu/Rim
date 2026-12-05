-- RIM Iteration 212 — remove existing anonymous SQL privileges.
-- Production catalog check: all 188 public tables have RLS enabled and zero policies
-- target anon; 76 objects carried anon table grants and 23 sequences carried anon grants.
-- The migration executor cannot alter defaults owned by postgres/supabase_admin (42501),
-- so default ACL changes are intentionally excluded. No authenticated/service_role grants
-- or function EXECUTE ACLs are modified.

begin;

revoke all privileges on all tables in schema public from anon;
revoke all privileges on all sequences in schema public from anon;

commit;
