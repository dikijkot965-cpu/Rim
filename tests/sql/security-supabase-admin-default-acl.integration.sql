\set ON_ERROR_STOP on

-- Isolated PostgreSQL 17 fixture. Reproduce the current broad supabase_admin
-- defaults, apply the exact privileged remediation script, then create fresh
-- objects as supabase_admin and verify the resulting effective privileges.

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_admin') then create role supabase_admin nologin; end if;
end
$roles$;

create schema if not exists graphql_public;
grant usage on schema public, graphql_public to anon, authenticated, service_role;
grant create on schema public, graphql_public to supabase_admin;

-- Simulate the production owner-specific grants observed in pg_default_acl.
alter default privileges for role supabase_admin in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public
  grant execute on functions to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema graphql_public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema graphql_public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema graphql_public
  grant execute on functions to anon, authenticated, service_role;

set role supabase_admin;
\i supabase/diagnostics/rim_supabase_admin_default_acl_remediation.sql

create table public.rim_default_acl_probe (id bigint);
create sequence public.rim_default_acl_probe_seq;
create function public.rim_default_acl_probe_fn()
returns integer language sql immutable as 'select 1';

create table graphql_public.rim_default_acl_probe (id bigint);
create sequence graphql_public.rim_default_acl_probe_seq;
create function graphql_public.rim_default_acl_probe_fn()
returns integer language sql immutable as 'select 1';

reset role;

do $assertions$
declare
  v_all_table_privileges text := 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN';
begin
  if has_table_privilege('anon','public.rim_default_acl_probe',v_all_table_privileges)
     or has_table_privilege('authenticated','public.rim_default_acl_probe',v_all_table_privileges)
     or has_sequence_privilege('anon','public.rim_default_acl_probe_seq','USAGE,SELECT,UPDATE')
     or has_sequence_privilege('authenticated','public.rim_default_acl_probe_seq','USAGE,SELECT,UPDATE')
     or has_function_privilege('anon','public.rim_default_acl_probe_fn()','EXECUTE')
     or has_function_privilege('authenticated','public.rim_default_acl_probe_fn()','EXECUTE') then
    raise exception 'public defaults still expose a new object to anon/authenticated';
  end if;

  if has_table_privilege('anon','graphql_public.rim_default_acl_probe',v_all_table_privileges)
     or has_table_privilege('authenticated','graphql_public.rim_default_acl_probe',v_all_table_privileges)
     or has_sequence_privilege('anon','graphql_public.rim_default_acl_probe_seq','USAGE,SELECT,UPDATE')
     or has_sequence_privilege('authenticated','graphql_public.rim_default_acl_probe_seq','USAGE,SELECT,UPDATE')
     or has_function_privilege('anon','graphql_public.rim_default_acl_probe_fn()','EXECUTE')
     or has_function_privilege('authenticated','graphql_public.rim_default_acl_probe_fn()','EXECUTE') then
    raise exception 'graphql_public defaults still expose a new object to anon/authenticated';
  end if;

  if not has_table_privilege('service_role','public.rim_default_acl_probe',v_all_table_privileges)
     or not has_sequence_privilege('service_role','public.rim_default_acl_probe_seq','USAGE,SELECT,UPDATE')
     or not has_function_privilege('service_role','public.rim_default_acl_probe_fn()','EXECUTE')
     or not has_table_privilege('service_role','graphql_public.rim_default_acl_probe',v_all_table_privileges)
     or not has_sequence_privilege('service_role','graphql_public.rim_default_acl_probe_seq','USAGE,SELECT,UPDATE')
     or not has_function_privilege('service_role','graphql_public.rim_default_acl_probe_fn()','EXECUTE') then
    raise exception 'service_role default privileges were not preserved';
  end if;
end
$assertions$;

select 'supabase_admin default ACL integration passed' as result;
