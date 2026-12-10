-- RIM production capacity and reliability audit.
-- Read-only. Run before/after migrations and after a load-test window.

-- Database capacity and RLS coverage.
SELECT
  current_setting('server_version') AS postgres_version,
  current_setting('max_connections') AS max_connections,
  (SELECT count(*) FROM pg_stat_activity) AS current_sessions,
  (SELECT count(*) FROM pg_stat_activity WHERE state = 'active') AS active_sessions,
  pg_size_pretty(pg_database_size(current_database())) AS database_size,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')) AS public_tables,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity) AS rls_enabled_tables,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND has_function_privilege('anon', p.oid, 'EXECUTE')) AS anon_executable_definer_functions,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')) AS authenticated_executable_definer_functions;

-- SECURITY DEFINER functions in the exposed public schema.
SELECT
  p.oid::regprocedure AS function_signature,
  p.proconfig AS function_settings,
  coalesce(array_to_string(p.proconfig, ','), '') ILIKE '%search_path%' AS search_path_pinned,
  pg_get_functiondef(p.oid) ILIKE '%auth.uid()%' AS references_auth_uid,
  pg_get_functiondef(p.oid) ~* '\\mEXECUTE\\M' AS contains_dynamic_execute,
  CASE
    WHEN p.proname ~* '(e2e|bank|finance|rin|exchange|currency|mcp|ledger|wallet)'
      THEN 'excluded-module'
    ELSE 'non-e2e-non-financial-candidate'
  END AS review_scope,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
ORDER BY p.proname;

-- Foreign keys without a supporting left-prefix index.
-- E2E, financial, RIN, MCP, ledger and wallet modules are intentionally reported
-- but excluded from the non-E2E capacity remediation migration.
SELECT
  con.conrelid::regclass AS table_name,
  con.conname AS constraint_name,
  pg_get_constraintdef(con.oid) AS constraint_definition,
  CASE
    WHEN c.relname ~* '(e2e|bank|finance|rin|exchange|currency|mcp|ledger|wallet)'
      THEN 'excluded-module'
    ELSE 'candidate'
  END AS remediation_scope
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE con.contype = 'f'
  AND n.nspname = 'public'
  AND NOT EXISTS (
    SELECT 1
    FROM pg_index i
    WHERE i.indrelid = con.conrelid
      AND i.indisvalid
      AND i.indisready
      AND (
        SELECT array_agg(k.attnum ORDER BY k.ordinality)
        FROM unnest(i.indkey::smallint[]) WITH ORDINALITY AS k(attnum, ordinality)
        WHERE k.ordinality <= cardinality(con.conkey)
      ) = con.conkey
  )
ORDER BY remediation_scope, table_name, constraint_name;

-- Duplicate permissive RLS policies.
SELECT schemaname, tablename, cmd, roles, count(*) AS policy_count,
       string_agg(policyname, ' | ' ORDER BY policyname) AS policy_names
FROM pg_policies
WHERE permissive = 'PERMISSIVE'
GROUP BY schemaname, tablename, cmd, roles
HAVING count(*) > 1
ORDER BY policy_count DESC, schemaname, tablename;

-- Top application statements only; exclude Supabase catalog/realtime internals.
SELECT
  queryid,
  calls,
  round(mean_exec_time::numeric, 2) AS mean_ms,
  round(total_exec_time::numeric, 1) AS total_ms,
  rows,
  left(query, 500) AS normalized_query
FROM pg_stat_statements
WHERE query ILIKE '%public.%'
  AND query NOT ILIKE '%pg_catalog%'
  AND query NOT ILIKE '%rim_e2e%'
  AND query NOT ILIKE '%rim_rin%'
  AND query NOT ILIKE '%bank%'
  AND query NOT ILIKE '%finance%'
ORDER BY total_exec_time DESC
LIMIT 50;

-- Table scan and dead-tuple observations.
SELECT
  relname,
  seq_scan,
  seq_tup_read,
  idx_scan,
  n_live_tup,
  n_dead_tup,
  pg_size_pretty(pg_total_relation_size(relid)) AS total_size
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY seq_tup_read DESC
LIMIT 50;
