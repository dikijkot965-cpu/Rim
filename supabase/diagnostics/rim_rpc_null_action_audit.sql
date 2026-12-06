-- RIM NULL-sensitive action validation audit
-- READ ONLY. Reports the live definitions and basic guard markers for two
-- SECURITY DEFINER RPCs reviewed on 2026-12-06. Lexical flags require manual review.

with targets(proname) as (
  values
    ('app_respond_friend_request'),
    ('rim_channel_moderate_member')
),
functions as (
  select
    p.oid,
    p.proname,
    p.oid::regprocedure::text as function_signature,
    p.prosecdef as security_definer,
    p.proconfig as function_settings,
    has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
    lower(pg_catalog.pg_get_functiondef(p.oid)) as definition
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  join targets t on t.proname = p.proname
  where n.nspname = 'public'
)
select
  function_signature,
  security_definer,
  function_settings,
  anon_can_execute,
  authenticated_can_execute,
  definition like '%p_action not in (%' as has_null_sensitive_not_in,
  definition like '%p_action is null%' as has_explicit_action_null_guard,
  definition like '%auth.uid() is null%' as has_explicit_caller_null_guard,
  pg_catalog.pg_get_functiondef(oid) as function_definition
from functions
order by function_signature;
