-- RIM authenticated SECURITY DEFINER function inventory
-- READ ONLY: returns full definitions and catalog metadata for every public
-- SECURITY DEFINER function executable by anon or authenticated.
-- Run with a privileged inspection role; do not infer safety from lexical flags.
--
-- The auth.uid()/auth.jwt() markers are triage hints only. Review the complete
-- function_definition for ownership, object scope, authorization predicates,
-- mutable user metadata, dynamic SQL, transaction/locking behavior, and return data.
-- has_explicit_search_path indicates a function-level setting, not proof that the
-- chosen path is safe. Prefer an empty path plus schema-qualified references.

select
  p.oid::regprocedure::text as function_signature,
  pg_catalog.pg_get_userbyid(p.proowner) as function_owner,
  p.prosecdef as security_definer,
  p.provolatile as volatility,
  p.proconfig as function_settings,
  exists (
    select 1
    from unnest(coalesce(p.proconfig, array[]::text[])) as settings(setting)
    where settings.setting like 'search_path=%'
  ) as has_explicit_search_path,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  position('auth.uid()' in pg_catalog.pg_get_functiondef(p.oid)) > 0 as references_auth_uid,
  position('auth.jwt()' in pg_catalog.pg_get_functiondef(p.oid)) > 0 as references_auth_jwt,
  position('current_user' in lower(pg_catalog.pg_get_functiondef(p.oid))) > 0 as references_current_user,
  pg_catalog.pg_get_functiondef(p.oid) as function_definition
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and (
    has_function_privilege('anon', p.oid, 'EXECUTE')
    or has_function_privilege('authenticated', p.oid, 'EXECUTE')
  )
order by p.proname, p.oid;
