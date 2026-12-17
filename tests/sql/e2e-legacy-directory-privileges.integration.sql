\\set ON_ERROR_STOP on

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'create role authenticated'; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then execute 'create role anon'; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then execute 'create role service_role'; end if;
end $$;

create table public.rim_e2e_devices (id integer primary key);
create table public.rim_e2e_signed_prekeys (id integer primary key);
create table public.rim_e2e_one_time_prekeys (id integer primary key);
create table public.rim_e2e_key_change_events (id integer primary key);

grant select, insert, update, delete on public.rim_e2e_devices,
  public.rim_e2e_signed_prekeys, public.rim_e2e_one_time_prekeys,
  public.rim_e2e_key_change_events to authenticated, anon, service_role;

\\ir ../../supabase/migrations/20261217200146_rim_e2e_legacy_device_directory_dml_revoke.sql

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'rim_e2e_devices',
    'rim_e2e_signed_prekeys',
    'rim_e2e_one_time_prekeys',
    'rim_e2e_key_change_events'
  ] loop
    if not has_table_privilege('authenticated', format('public.%I', table_name), 'SELECT') then
      raise exception 'authenticated SELECT was unexpectedly revoked on %', table_name;
    end if;
    if has_table_privilege('authenticated', format('public.%I', table_name), 'INSERT')
       or has_table_privilege('authenticated', format('public.%I', table_name), 'UPDATE')
       or has_table_privilege('authenticated', format('public.%I', table_name), 'DELETE') then
      raise exception 'authenticated DML remains on %', table_name;
    end if;
    if has_table_privilege('anon', format('public.%I', table_name), 'INSERT')
       or has_table_privilege('anon', format('public.%I', table_name), 'UPDATE')
       or has_table_privilege('anon', format('public.%I', table_name), 'DELETE') then
      raise exception 'anon DML remains on %', table_name;
    end if;
    if not has_table_privilege('service_role', format('public.%I', table_name), 'INSERT')
       or not has_table_privilege('service_role', format('public.%I', table_name), 'UPDATE')
       or not has_table_privilege('service_role', format('public.%I', table_name), 'DELETE') then
      raise exception 'service_role DML was unexpectedly revoked on %', table_name;
    end if;
  end loop;
end
$$;

\\echo 'E2E legacy device directory privilege integration test passed'
