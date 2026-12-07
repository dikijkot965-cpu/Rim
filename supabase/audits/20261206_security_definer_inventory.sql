-- RIM SECURITY DEFINER / ACL inventory
-- READ ONLY. Safe to run in Supabase SQL Editor; no DDL or DML.

-- 1. Function totals and effective EXECUTE privileges.
select
  count(*) filter (where p.prosecdef) as public_security_definer_total,
  count(*) filter (where p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE')) as authenticated_execute,
  count(*) filter (where p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')) as anon_execute,
  count(*) filter (where p.prosecdef and p.proconfig is not null) as with_function_settings,
  count(*) filter (where p.prosecdef and p.proconfig::text like '%row_security=off%') as row_security_off
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public';

-- 2. Every SECURITY DEFINER function callable by authenticated, with ACL and settings.
select
  p.oid::regprocedure::text as signature,
  pg_get_userbyid(p.proowner) as owner,
  p.proconfig as function_settings,
  coalesce(array_to_string(p.proacl, '; '), '[default ACL]') as explicit_acl,
  pg_get_functiondef(p.oid) ~* 'auth\.uid\s*\(' as references_auth_uid,
  pg_get_functiondef(p.oid) ~* '\mexecute\M' as contains_dynamic_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and has_function_privilege('authenticated', p.oid, 'EXECUTE')
order by p.proname, p.oid::regprocedure::text;

-- 3. SECURITY DEFINER functions with no explicit function-level search_path.
select p.oid::regprocedure::text as signature, pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and not exists (
    select 1 from unnest(coalesce(p.proconfig, array[]::text[])) setting
    where setting like 'search_path=%'
  )
order by p.proname;

-- 4. Functions that explicitly disable row security.
select p.oid::regprocedure::text as signature, p.proconfig, pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and p.proconfig::text like '%row_security=off%'
order by p.proname;

-- 5. Platform-owned default ACLs in public. Do not attempt to alter supabase_admin.
select
  d.defaclrole::regrole::text as owner,
  d.defaclnamespace::regnamespace::text as schema,
  d.defaclobjtype as object_type,
  x.grantee::regrole::text as grantee,
  x.privilege_type,
  x.is_grantable
from pg_default_acl d
cross join lateral aclexplode(d.defaclacl) x
where d.defaclrole = 'supabase_admin'::regrole
  and d.defaclnamespace = 'public'::regnamespace
order by d.defaclobjtype, x.grantee::regrole::text, x.privilege_type;

-- 6. Verify application API roles cannot create objects in public.
select
  has_schema_privilege('anon', 'public', 'CREATE') as anon_create,
  has_schema_privilege('authenticated', 'public', 'CREATE') as authenticated_create,
  has_schema_privilege('service_role', 'public', 'CREATE') as service_role_create;

-- 7. Check for existing supabase_admin-owned objects in public.
select
  (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relowner='supabase_admin'::regrole) as owned_relations,
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proowner='supabase_admin'::regrole) as owned_functions;

-- 8. Membership security triggers: event columns matter as much as trigger body.
select
  t.tgname,
  pg_get_triggerdef(t.oid) as trigger_definition,
  pg_get_functiondef(t.tgfoid) as function_definition
from pg_trigger t
where t.tgrelid = 'public.channel_members'::regclass
  and not t.tgisinternal
  and t.tgname in (
    'rim_guard_e2e_channel_member_add',
    'rim_guard_e2e_private_channel_member_removal'
  )
order by t.tgname;

-- 9. Channel membership API grants and RLS policy predicates.
select
  g.grantee,
  g.privilege_type
from information_schema.role_table_grants g
where g.table_schema = 'public'
  and g.table_name = 'channel_members'
  and g.grantee in ('anon', 'authenticated', 'service_role')
order by g.grantee, g.privilege_type;

select
  p.policyname,
  p.cmd,
  p.roles,
  p.qual,
  p.with_check
from pg_policies p
where p.schemaname = 'public'
  and p.tablename = 'channel_members'
order by p.policyname;

-- 10. E2E group privacy invariants on conversations.
select
  t.tgname,
  pg_get_triggerdef(t.oid) as trigger_definition,
  pg_get_functiondef(t.tgfoid) as function_definition
from pg_trigger t
where t.tgrelid = 'public.conversations'::regclass
  and not t.tgisinternal
  and (
    t.tgname like '%e2e%'
    or t.tgname = 'rim_guard_e2e_group_privacy'
  )
order by t.tgname;
