-- RIM security hardening — remove broad API-role defaults for objects created by postgres.
-- This is scoped to objects created by role postgres in schema public.
-- service_role defaults are deliberately preserved. Platform-owned defaults for
-- supabase_admin require a separate supported administrative path.

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
