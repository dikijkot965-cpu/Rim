\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA private;
GRANT USAGE ON SCHEMA private TO authenticated, anon;
CREATE TABLE private.rim_e2e_activation_context (
  transaction_id bigint NOT NULL,
  scope_type text NOT NULL,
  scope_id uuid NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO private.rim_e2e_activation_context(transaction_id, scope_type, scope_id, user_id)
VALUES (42, 'group', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001');

\ir ../../supabase/archive/unapplied/20261218100000_rim_e2e_activation_context_enable_rls.sql

DO $catalog$
DECLARE v_rls boolean; v_force boolean; v_policies integer;
BEGIN
  SELECT relrowsecurity, relforcerowsecurity INTO v_rls, v_force
  FROM pg_class WHERE oid = 'private.rim_e2e_activation_context'::regclass;
  SELECT count(*) INTO v_policies FROM pg_policies
  WHERE schemaname = 'private' AND tablename = 'rim_e2e_activation_context';
  IF NOT v_rls THEN RAISE EXCEPTION 'E2E activation context must have RLS enabled'; END IF;
  IF v_force THEN RAISE EXCEPTION 'RLS must not be forced on the postgres-owned definer path'; END IF;
  IF v_policies <> 0 THEN RAISE EXCEPTION 'No client-facing policies are allowed on the internal context table'; END IF;
  IF has_table_privilege('anon', 'private.rim_e2e_activation_context', 'SELECT')
     OR has_table_privilege('authenticated', 'private.rim_e2e_activation_context', 'SELECT') THEN
    RAISE EXCEPTION 'API roles must not have direct SELECT on the E2E activation context';
  END IF;
END
$catalog$;

-- Simulate a future accidental SELECT grant: RLS still hides every row from
-- authenticated users, while a trusted SECURITY DEFINER function keeps working.
GRANT SELECT ON TABLE private.rim_e2e_activation_context TO authenticated;
CREATE OR REPLACE FUNCTION public.test_e2e_activation_context_definer_read()
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $$
  SELECT count(*) FROM private.rim_e2e_activation_context
$$;
GRANT EXECUTE ON FUNCTION public.test_e2e_activation_context_definer_read() TO authenticated;

SET ROLE authenticated;
DO $access$
DECLARE v_direct bigint; v_definer bigint;
BEGIN
  SELECT count(*) INTO v_direct FROM private.rim_e2e_activation_context;
  IF v_direct <> 0 THEN RAISE EXCEPTION 'RLS must hide activation context from authenticated direct reads'; END IF;
  SELECT public.test_e2e_activation_context_definer_read() INTO v_definer;
  IF v_definer <> 1 THEN RAISE EXCEPTION 'Trusted SECURITY DEFINER path must retain access'; END IF;
END
$access$;
RESET ROLE;
