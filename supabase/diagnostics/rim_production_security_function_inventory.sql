-- Read-only inventory of authenticated-executable SECURITY DEFINER functions.
-- Run against the RIM Messenger production project with a read-only database role.
-- This query reports static review signals; it does not prove authorization correctness.

WITH inventory AS (
  SELECT p.oid, p.oid::regprocedure::text AS signature, n.nspname AS schema_name,
    p.prosecdef AS security_definer, pg_get_userbyid(p.proowner) AS owner_name,
    COALESCE(array_to_string(p.proconfig, ','), '') AS function_config,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_executable,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_executable,
    position('auth.uid' IN lower(pg_get_functiondef(p.oid))) > 0 AS references_auth_uid,
    position('execute ' IN lower(pg_get_functiondef(p.oid))) > 0 AS contains_dynamic_execute_marker,
    length(pg_get_functiondef(p.oid)) AS definition_bytes
  FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
)
SELECT signature, schema_name, security_definer, owner_name, function_config,
  anon_executable, authenticated_executable, references_auth_uid,
  contains_dynamic_execute_marker, definition_bytes
FROM inventory ORDER BY signature;

WITH inventory AS (
  SELECT p.oid,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_executable,
    position('auth.uid' IN lower(pg_get_functiondef(p.oid))) > 0 AS references_auth_uid,
    position('execute ' IN lower(pg_get_functiondef(p.oid))) > 0 AS contains_dynamic_execute_marker,
    EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) AS setting WHERE setting LIKE 'search_path=%') AS has_explicit_search_path
  FROM pg_catalog.pg_proc AS p JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
)
SELECT count(*) AS total_authenticated_executable_security_definers,
  count(*) FILTER (WHERE anon_executable) AS anon_executable,
  count(*) FILTER (WHERE references_auth_uid) AS references_auth_uid,
  count(*) FILTER (WHERE NOT references_auth_uid) AS auth_without_uid_review,
  count(*) FILTER (WHERE contains_dynamic_execute_marker) AS dynamic_execute_marker,
  count(*) FILTER (WHERE has_explicit_search_path) AS explicit_search_path,
  count(*) FILTER (WHERE NOT has_explicit_search_path) AS missing_search_path
FROM inventory;
