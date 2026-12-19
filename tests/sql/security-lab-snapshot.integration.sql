-- PostgreSQL 17 integration fixture for the read-only RIM security lab.
\set ON_ERROR_STOP on
do $roles$
begin
 if not exists(select 1 from pg_roles where rolname='anon') then execute 'create role anon nologin'; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then execute 'create role authenticated nologin'; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then execute 'create role service_role nologin bypassrls'; end if;
end
$roles$;
alter role service_role bypassrls;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create table auth.users(id uuid primary key);
create table public.app_user_roles(user_id uuid not null,role text not null);
grant select on public.app_user_roles to authenticated;
create table public.rim_e2e_diagnostics(
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 conversation_id uuid,device_id smallint not null default 1,
 event text not null constraint rim_e2e_diagnostics_event_check check(event=any(array['runtime_start','runtime_ready','runtime_error','message_send','message_received','message_decrypt_error','device_register','relay_state','device_link','device_sync']::text[])),
 status text not null,code text,latency_ms integer,protocol text not null default 'OPEN-E2EE-SP1',
 metadata jsonb not null default '{}'::jsonb,created_at timestamptz not null default now()
);
insert into auth.users(id) values('50000000-0000-4000-8000-000000000001');
\ir ../../supabase/migrations/20261219191823_rim_security_audit_lab_and_e2e_lab_events.sql

insert into public.rim_e2e_diagnostics(user_id,event,status,metadata) values
('50000000-0000-4000-8000-000000000001','lab_test_started','ok','{"runId":"12345678-1234-4234-8234-123456789abc","scopeType":"direct"}'),
('50000000-0000-4000-8000-000000000001','lab_test_sent','ok','{"runId":"12345678-1234-4234-8234-123456789abc","scopeType":"direct"}'),
('50000000-0000-4000-8000-000000000001','lab_test_received','ok','{"runId":"12345678-1234-4234-8234-123456789abc","scopeType":"direct"}'),
('50000000-0000-4000-8000-000000000001','lab_test_failed','error','{"runId":"12345678-1234-4234-8234-123456789abc","scopeType":"direct"}');

set role anon;
do $anon_denied$ begin
 begin perform public.rim_security_lab_snapshot(); raise exception 'anon unexpectedly executed security snapshot';
 exception when insufficient_privilege then null; end;
end $anon_denied$;
reset role;
set role authenticated;
do $authenticated_denied$ begin
 begin perform public.rim_security_lab_snapshot(); raise exception 'authenticated unexpectedly executed security snapshot';
 exception when insufficient_privilege then null; end;
end $authenticated_denied$;
reset role;

create or replace function public.security_lab_fixture_anon_definer() returns integer language sql security definer as $$ select 1 $$;
grant execute on function public.security_lab_fixture_anon_definer() to anon;
create table public.security_lab_fixture_unprotected(id integer);
grant insert on public.security_lab_fixture_unprotected to anon;
create table public.security_lab_fixture_rls_no_policy(id integer);
alter table public.security_lab_fixture_rls_no_policy enable row level security;
grant select on public.security_lab_fixture_rls_no_policy to authenticated;

do $snapshot_checks$
declare v_snapshot jsonb:=public.rim_security_lab_snapshot();
begin
 if not exists(select 1 from jsonb_array_elements(v_snapshot->'checks') c where c->>'key'='security_definer_anon' and (c->>'count')::integer>=1 and c->>'status'='error') then raise exception 'missed anon SECURITY DEFINER'; end if;
 if not exists(select 1 from jsonb_array_elements(v_snapshot->'checks') c where c->>'key'='security_definer_search_path' and (c->>'count')::integer>=1 and c->>'status'='error') then raise exception 'missed unpinned search_path'; end if;
 if not exists(select 1 from jsonb_array_elements(v_snapshot->'checks') c where c->>'key'='tables_without_rls_api_dml' and (c->>'count')::integer>=1 and c->>'status'='error') then raise exception 'missed table without RLS'; end if;
 if not exists(select 1 from jsonb_array_elements(v_snapshot->'checks') c where c->>'key'='rls_without_policy_api_grants' and (c->>'count')::integer>=1 and c->>'status'='warning') then raise exception 'missed RLS table without policies'; end if;
end
$snapshot_checks$;

insert into public.rim_security_audit_runs(status,summary,checks) values('warning','{"total":1,"warnings":1}','[{"key":"fixture","status":"warning"}]');
set role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',false);
do $ordinary_hidden$ begin
 if (select count(*) from public.rim_security_audit_runs)<>0 then raise exception 'ordinary user can read security history'; end if;
end $ordinary_hidden$;
reset role;
insert into public.app_user_roles(user_id,role) values('50000000-0000-4000-8000-000000000001','superadmin');
set role authenticated;
select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',false);
do $superadmin_visible$ begin
 if (select count(*) from public.rim_security_audit_runs)<>1 then raise exception 'superadmin cannot read security history'; end if;
end $superadmin_visible$;
reset role;
set role service_role;
insert into public.rim_security_audit_runs(status,summary,checks) values('ok','{"total":1,"passed":1}','[{"key":"fixture","status":"ok"}]');
reset role;
select 'security lab snapshot integration passed' as result;
