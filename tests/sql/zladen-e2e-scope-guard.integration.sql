\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.rim_zladen_scope_is_excluded(p_e2e_mode text, p_is_secret boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT coalesce(p_e2e_mode, 'off') IN ('pending', 'required')
      OR coalesce(p_is_secret, false);
$function$;

REVOKE ALL ON FUNCTION private.rim_zladen_scope_is_excluded(text, boolean) FROM public, anon, authenticated;

DO $scope_guard$
BEGIN
  IF private.rim_zladen_scope_is_excluded('off', false) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'ordinary non-secret conversations must remain available to Zlydia';
  END IF;
  IF private.rim_zladen_scope_is_excluded('pending', false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'pending E2E scopes must be excluded';
  END IF;
  IF private.rim_zladen_scope_is_excluded('required', false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'required E2E scopes must be excluded';
  END IF;
  IF private.rim_zladen_scope_is_excluded('off', true) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'secret conversations must be excluded even when E2E mode is off';
  END IF;
  IF private.rim_zladen_scope_is_excluded('pending', true) IS DISTINCT FROM true
     OR private.rim_zladen_scope_is_excluded('required', true) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'secret and E2E exclusions must compose';
  END IF;
  IF private.rim_zladen_scope_is_excluded(NULL, NULL) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'null legacy values must preserve ordinary-scope compatibility';
  END IF;
END
$scope_guard$;

DO $acl$
BEGIN
  IF has_function_privilege('anon','private.rim_zladen_scope_is_excluded(text,boolean)','execute')
     OR has_function_privilege('authenticated','private.rim_zladen_scope_is_excluded(text,boolean)','execute') THEN
    RAISE EXCEPTION 'API roles must not invoke the private Zlydia guard directly';
  END IF;
  IF NOT has_function_privilege('postgres','private.rim_zladen_scope_is_excluded(text,boolean)','execute') THEN
    RAISE EXCEPTION 'migration/function owner must retain execute permission';
  END IF;
END
$acl$;

SELECT 'Zlydia pending/required E2E and secret-scope guard passed.' AS result;
