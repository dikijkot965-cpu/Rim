-- RIM production default-ACL remediation for objects created by supabase_admin.
-- MANUAL / PRIVILEGED: run only as supabase_admin, a member of that role,
-- or a PostgreSQL superuser. The ordinary production migration executor
-- (postgres) is not a member of supabase_admin in the current project.
--
-- This changes defaults for FUTURE objects only. It does not alter grants on
-- existing tables, sequences, or functions. service_role defaults are retained.
-- The PUBLIC function revoke is global for this owner because PostgreSQL
-- schema-specific default ACLs are additive and cannot cancel the implicit
-- global PUBLIC EXECUTE default.

begin;

do $preflight$
declare
  v_is_superuser boolean;
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'supabase_admin') then
    raise exception 'supabase_admin role is missing; refusing default-ACL remediation';
  end if;

  select rolsuper into v_is_superuser
  from pg_catalog.pg_roles
  where rolname = current_user;

  if current_user <> 'supabase_admin'
     and not pg_catalog.pg_has_role(current_user, 'supabase_admin', 'MEMBER')
     and not coalesce(v_is_superuser, false) then
    raise exception 'must run as supabase_admin, a member of supabase_admin, or a PostgreSQL superuser; current_user=%', current_user;
  end if;

  if not exists (select 1 from pg_catalog.pg_namespace where nspname = 'graphql_public') then
    raise exception 'graphql_public schema is missing; review exposed schemas before applying this script';
  end if;
end
$preflight$;

-- PostgreSQL grants EXECUTE on new functions to PUBLIC unless the global
-- default is revoked. This is owner-wide by design; explicit platform grants
-- to postgres/service_role and other roles remain intact.
alter default privileges for role supabase_admin
  revoke execute on functions from public;

-- Public REST/Data API schema.
alter default privileges for role supabase_admin in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role supabase_admin in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role supabase_admin in schema public
  revoke execute on functions from anon, authenticated;

-- Public GraphQL schema is also reachable by API roles. Keep it opt-in too.
alter default privileges for role supabase_admin in schema graphql_public
  revoke all on tables from anon, authenticated;
alter default privileges for role supabase_admin in schema graphql_public
  revoke all on sequences from anon, authenticated;
alter default privileges for role supabase_admin in schema graphql_public
  revoke execute on functions from anon, authenticated;

do $verify$
declare
  v_owner oid := (select oid from pg_catalog.pg_roles where rolname = 'supabase_admin');
  v_anon oid := (select oid from pg_catalog.pg_roles where rolname = 'anon');
  v_authenticated oid := (select oid from pg_catalog.pg_roles where rolname = 'authenticated');
  v_service_role oid := (select oid from pg_catalog.pg_roles where rolname = 'service_role');
begin
  if not exists (
    select 1
    from pg_catalog.pg_default_acl d
    where d.defaclrole = v_owner
      and d.defaclnamespace = 0
      and d.defaclobjtype = 'f'
      and not exists (
        select 1
        from pg_catalog.aclexplode(d.defaclacl) a
        where a.grantee = 0 and a.privilege_type = 'EXECUTE'
      )
  ) then
    raise exception 'global PUBLIC EXECUTE default is not revoked for supabase_admin';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_default_acl d
    join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    where d.defaclrole = v_owner
      and n.nspname in ('public', 'graphql_public')
      and a.grantee in (v_anon, v_authenticated)
      and (
        (d.defaclobjtype = 'r' and a.privilege_type in ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'))
        or (d.defaclobjtype = 'S' and a.privilege_type in ('USAGE','SELECT','UPDATE'))
        or (d.defaclobjtype = 'f' and a.privilege_type = 'EXECUTE')
      )
  ) then
    raise exception 'anon/authenticated default privileges remain in public or graphql_public';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_default_acl d
    join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    where d.defaclrole = v_owner and n.nspname = 'public'
      and d.defaclobjtype = 'f' and a.grantee = v_service_role
      and a.privilege_type = 'EXECUTE'
  ) then
    raise exception 'service_role function default was unexpectedly removed from public';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_default_acl d
    join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
    cross join lateral pg_catalog.aclexplode(d.defaclacl) a
    where d.defaclrole = v_owner and n.nspname = 'graphql_public'
      and d.defaclobjtype = 'f' and a.grantee = v_service_role
      and a.privilege_type = 'EXECUTE'
  ) then
    raise exception 'service_role function default was unexpectedly removed from graphql_public';
  end if;
end
$verify$;

commit;
