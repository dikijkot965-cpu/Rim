-- RIM production security catalog audit
-- Captured against Supabase project xxvcsaomkyknudoaixbs (PostgreSQL 17.11), 2026-12-05.
-- READ ONLY: this file contains SELECT statements only. It does not change grants,
-- policies, functions, tables, roles, or migration history.
--
-- Run with a privileged database inspection role. Review output before proposing
-- any ALTER DEFAULT PRIVILEGES, REVOKE, RLS, or SECURITY DEFINER changes.

-- 1. Explicit default ACLs for future objects in exposed application schema.
--    These are owner-specific; a REVOKE for one owner does not affect another.
select
  owner.rolname as object_owner,
  coalesce(n.nspname, '<global>') as schema_name,
  case d.defaclobjtype
    when 'r' then 'table'
    when 'S' then 'sequence'
    when 'f' then 'function'
    when 'T' then 'type'
    when 'n' then 'schema'
    else d.defaclobjtype::text
  end as object_type,
  case when x.grantee = 0 then 'PUBLIC' else grantee.rolname end as grantee,
  x.privilege_type,
  x.is_grantable
from pg_catalog.pg_default_acl d
join pg_catalog.pg_roles owner on owner.oid = d.defaclrole
left join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
cross join lateral pg_catalog.aclexplode(d.defaclacl) x
left join pg_catalog.pg_roles grantee on grantee.oid = x.grantee
where n.nspname in ('public', 'graphql_public') or d.defaclnamespace = 0
order by owner.rolname, object_type, grantee, x.privilege_type;

-- 2. SECURITY DEFINER functions exposed to the Supabase API roles.
--    EXECUTE alone is not proof of a vulnerability: inspect each function's
--    authorization predicate, returned data, mutation scope, and grants.
select
  p.oid::regprocedure::text as function_signature,
  pg_catalog.pg_get_userbyid(p.proowner) as function_owner,
  p.proconfig as function_settings,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  p.provolatile as volatility
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where p.prosecdef
  and n.nspname = 'public'
order by p.proname, p.oid;

-- 3. RLS-enabled tables without policies, with effective API-role table grants.
--    No policy means default-deny for ordinary roles; grants do not create a policy.
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relforcerowsecurity as force_row_level_security,
  has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as anon_has_table_privilege,
  has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as authenticated_has_table_privilege
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r'
  and c.relrowsecurity
  and n.nspname in ('public', 'private')
  and not exists (
    select 1 from pg_catalog.pg_policy pol where pol.polrelid = c.oid
  )
order by n.nspname, c.relname;

-- 4. Schema CREATE privileges relevant to search_path safety.
select
  n.nspname as schema_name,
  has_schema_privilege('anon', n.oid, 'USAGE') as anon_usage,
  has_schema_privilege('anon', n.oid, 'CREATE') as anon_create,
  has_schema_privilege('authenticated', n.oid, 'USAGE') as authenticated_usage,
  has_schema_privilege('authenticated', n.oid, 'CREATE') as authenticated_create
from pg_catalog.pg_namespace n
where n.nspname in ('public', 'private')
order by n.nspname;

-- 5. Sensitive group invitation bearer-code exposure.
--    Members may be able to read their conversation row under RLS; check the
--    column privilege separately because row policies do not hide individual
--    columns. After the hardening migration, invite_code should be false for
--    authenticated while the manager-checked RPC remains executable.
select
  has_table_privilege('authenticated', 'public.conversations', 'SELECT') as authenticated_table_select,
  has_column_privilege('authenticated', 'public.conversations', 'invite_code', 'SELECT') as authenticated_invite_code_select,
  has_table_privilege('anon', 'public.conversations', 'SELECT') as anon_table_select,
  has_function_privilege('anon', 'public.rim_group_get_invite_code(uuid)', 'EXECUTE') as anon_can_call_invite_rpc,
  has_function_privilege('authenticated', 'public.rim_group_get_invite_code(uuid)', 'EXECUTE') as authenticated_can_call_invite_rpc;

-- 6. Row policies that allow members to read conversation rows.
--    This shows the row-level predicate, not column-level visibility.
select schemaname, tablename, policyname, cmd, roles, qual
from pg_catalog.pg_policies
where schemaname = 'public'
  and tablename in ('conversations', 'conversation_members')
order by tablename, policyname;


-- 7. Table maintenance and DDL-adjacent privileges for API roles.
--    Expected: zero rows for anon/authenticated after migration 20261205082200.
--    TRUNCATE is not filtered by RLS; MAINTAIN is available on PostgreSQL 17.
select
  c.relname as table_name,
  has_table_privilege('anon', c.oid, 'TRUNCATE') as anon_truncate,
  has_table_privilege('authenticated', c.oid, 'TRUNCATE') as authenticated_truncate,
  has_table_privilege('anon', c.oid, 'TRIGGER') as anon_trigger,
  has_table_privilege('authenticated', c.oid, 'TRIGGER') as authenticated_trigger,
  has_table_privilege('anon', c.oid, 'REFERENCES') as anon_references,
  has_table_privilege('authenticated', c.oid, 'REFERENCES') as authenticated_references,
  has_table_privilege('anon', c.oid, 'MAINTAIN') as anon_maintain,
  has_table_privilege('authenticated', c.oid, 'MAINTAIN') as authenticated_maintain,
  has_table_privilege('service_role', c.oid, 'TRUNCATE') as service_role_truncate
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and (has_table_privilege('anon', c.oid, 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
    or has_table_privilege('authenticated', c.oid, 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN'))
order by c.relname;

-- 8. Sequence setval privilege; USAGE remains for nextval-backed inserts.
select
  c.relname as sequence_name,
  has_sequence_privilege('anon', c.oid, 'USAGE') as anon_usage,
  has_sequence_privilege('authenticated', c.oid, 'USAGE') as authenticated_usage,
  has_sequence_privilege('anon', c.oid, 'UPDATE') as anon_update,
  has_sequence_privilege('authenticated', c.oid, 'UPDATE') as authenticated_update,
  has_sequence_privilege('service_role', c.oid, 'UPDATE') as service_role_update
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'S'
  and (has_sequence_privilege('anon', c.oid, 'UPDATE')
    or has_sequence_privilege('authenticated', c.oid, 'UPDATE'))
order by c.relname;


-- 9. Direct-chat block guard: expected authenticated EXECUTE only, empty search_path,
--    and a server-side user_blocks check before conversation creation.
select
  p.oid::regprocedure::text as function_signature,
  p.prosecdef as security_definer,
  p.proconfig as function_config,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
  position('public.user_blocks' in pg_get_functiondef(p.oid)) > 0 as checks_user_blocks,
  position('DIRECT_MESSAGE_BLOCKED' in pg_get_functiondef(p.oid)) > 0 as has_stable_block_error
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'start_direct_chat';

-- 10. Seed-only session policy invariant: every installed gate must be restrictive.
-- A permissive policy here would OR with normal policies and could bypass them.
select
  count(*) as total_seed_gate_count,
  count(*) filter (where permissive = 'RESTRICTIVE') as restrictive_seed_gate_count,
  count(*) filter (where permissive <> 'RESTRICTIVE') as non_restrictive_seed_gate_count
from pg_catalog.pg_policies
where policyname = 'rim_seed_only_session_gate';

-- 11. app_user_roles has direct API table grants; RLS must remain enabled and
--     the seed-only session gate must remain restrictive.
select
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls,
  has_table_privilege('authenticated', 'public.app_user_roles', 'INSERT') as authenticated_insert_grant,
  has_table_privilege('authenticated', 'public.app_user_roles', 'UPDATE') as authenticated_update_grant,
  has_table_privilege('authenticated', 'public.app_user_roles', 'DELETE') as authenticated_delete_grant,
  exists (
    select 1 from pg_catalog.pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'app_user_roles'
      and p.policyname = 'rim_seed_only_session_gate'
      and p.permissive = 'RESTRICTIVE'
      and p.cmd = 'ALL'
      and p.roles @> array['authenticated']::name[]
  ) as restrictive_seed_gate_present
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'app_user_roles';

-- 12. Remaining multiple permissive policies. Review predicates before merging or dropping.
select schemaname, tablename, cmd, roles, count(*) as permissive_policy_count,
       string_agg(policyname, ' | ' order by policyname) as policy_names
from pg_catalog.pg_policies
where permissive = 'PERMISSIVE'
group by schemaname, tablename, cmd, roles
having count(*) > 1
order by count(*) desc, schemaname, tablename, cmd;

-- 13. SECURITY DEFINER functions that disable row security.
-- These helpers intentionally bypass table RLS to avoid recursive policy evaluation.
-- Review their identity checks and complete definitions; row_security=off is not
-- itself proof of a vulnerability. Expected authenticated helpers must bind access
-- to auth.uid() or delegate to a separately audited permission check.
select
  p.oid::regprocedure::text as function_signature,
  pg_catalog.pg_get_userbyid(p.proowner) as function_owner,
  coalesce(array_to_string(p.proconfig, ','), '') as function_settings,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  position('auth.uid()' in pg_catalog.pg_get_functiondef(p.oid)) > 0 as references_auth_uid,
  pg_catalog.pg_get_functiondef(p.oid) as function_definition
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  and position('row_security=off' in coalesce(array_to_string(p.proconfig, ','), '')) > 0
order by p.proname, p.oid;

-- 14. E2E activation capability and membership-guard catalog.
-- This is read-only. It verifies the intended capability boundary and shared
-- parent-row locks; it does not prove a real Signal handshake.
select
  p.oid::regprocedure::text as function_signature,
  pg_catalog.pg_get_userbyid(p.proowner) as function_owner,
  coalesce(array_to_string(p.proconfig, ','), '') as function_settings,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  pg_catalog.pg_get_functiondef(p.oid) as function_definition
from pg_catalog.pg_proc p
where p.oid in (
  'private.rim_guard_e2e_activation()'::regprocedure,
  'private.rim_guard_e2e_group_member_add()'::regprocedure,
  'private.rim_guard_e2e_channel_member_add()'::regprocedure,
  'private.rim_guard_e2e_group_member_removal()'::regprocedure,
  'private.rim_guard_e2e_private_channel_member_removal()'::regprocedure,
  'public.rim_e2e_request_scope_enable(text,uuid)'::regprocedure,
  'public.rim_e2e_activate_scope(text,uuid)'::regprocedure,
  'public.rim_create_group_chat_v2(text,uuid[],boolean,text,boolean)'::regprocedure
)
order by p.proname, p.oid;

select
  has_table_privilege('anon', 'private.rim_e2e_activation_context', 'SELECT') as anon_context_select,
  has_table_privilege('authenticated', 'private.rim_e2e_activation_context', 'SELECT') as authenticated_context_select,
  has_table_privilege('authenticated', 'private.rim_e2e_activation_context', 'INSERT') as authenticated_context_insert,
  has_table_privilege('authenticated', 'private.rim_e2e_activation_context', 'DELETE') as authenticated_context_delete,
  (select count(*) from private.rim_e2e_activation_context) as outstanding_context_rows;

select
  t.tgrelid::regclass::text as table_name,
  t.tgname as trigger_name,
  t.tgfoid::regprocedure::text as trigger_function,
  pg_catalog.pg_get_triggerdef(t.oid) as trigger_definition
from pg_catalog.pg_trigger t
where not t.tgisinternal
  and t.tgrelid in (
    'public.conversations'::regclass,
    'public.channels'::regclass,
    'public.conversation_members'::regclass,
    'public.channel_members'::regclass
  )
  and t.tgname like 'rim_guard_e2e%'
order by table_name, trigger_name;


-- 15. supabase_admin default-ACL ownership and API-role reachability.
-- Run as a privileged inspection role. The ordinary postgres migration executor
-- may not be a member of supabase_admin; inspect before attempting remediation.
select
  current_user as inspection_role,
  pg_catalog.pg_has_role(current_user, 'supabase_admin', 'MEMBER') as can_alter_supabase_admin_defaults,
  (select rolsuper from pg_catalog.pg_roles where rolname = current_user) as inspection_role_is_superuser,
  n.nspname as schema_name,
  pg_catalog.has_schema_privilege('anon', n.oid, 'USAGE') as anon_schema_usage,
  pg_catalog.has_schema_privilege('authenticated', n.oid, 'USAGE') as authenticated_schema_usage
from pg_catalog.pg_namespace n
where n.nspname in ('public', 'graphql_public')
order by n.nspname;

select
  d.defaclobjtype as object_type,
  n.nspname as schema_name,
  case when a.grantee = 0 then 'PUBLIC' else pg_catalog.pg_get_userbyid(a.grantee) end as grantee,
  a.privilege_type
from pg_catalog.pg_default_acl d
left join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
cross join lateral pg_catalog.aclexplode(d.defaclacl) a
where d.defaclrole = (select oid from pg_catalog.pg_roles where rolname = 'supabase_admin')
  and (n.nspname in ('public', 'graphql_public') or d.defaclnamespace = 0)
order by schema_name, object_type, grantee, a.privilege_type;
