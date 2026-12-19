-- Separate read-only security posture audits from generic diagnostics and E2E telemetry.
alter table public.rim_e2e_diagnostics drop constraint if exists rim_e2e_diagnostics_event_check;
alter table public.rim_e2e_diagnostics add constraint rim_e2e_diagnostics_event_check
check (event = any (array[
 'runtime_start','runtime_ready','runtime_error','message_send','message_received',
 'message_decrypt_error','device_register','relay_state','device_link','device_sync',
 'lab_test_started','lab_test_sent','lab_test_received','lab_test_failed'
]::text[]));

create table public.rim_security_audit_runs (
 id uuid primary key default gen_random_uuid(),
 initiated_by uuid references auth.users(id) on delete set null,
 status text not null check (status in ('ok','warning','error')),
 summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary)='object'),
 checks jsonb not null default '[]'::jsonb check (jsonb_typeof(checks)='array'),
 duration_ms integer not null default 0 check (duration_ms between 0 and 600000),
 audit_version text not null default 'security-posture-v1',
 created_at timestamptz not null default now()
);
create index rim_security_audit_runs_created_at_idx on public.rim_security_audit_runs(created_at desc);
alter table public.rim_security_audit_runs enable row level security;
revoke all on table public.rim_security_audit_runs from anon, authenticated;
grant select on table public.rim_security_audit_runs to authenticated;
grant select,insert on table public.rim_security_audit_runs to service_role;
create policy rim_security_audit_runs_read_superadmin on public.rim_security_audit_runs
for select to authenticated using (
 exists(select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='superadmin')
);

create or replace function public.rim_security_lab_snapshot()
returns jsonb language plpgsql security definer set search_path=pg_catalog
as $$
declare
 v_definer_total integer:=0;
 v_definer_anon integer:=0;
 v_definer_authenticated integer:=0;
 v_unpinned_search_path integer:=0;
 v_tables_without_rls integer:=0;
 v_rls_without_policy integer:=0;
 v_public_extensions integer:=0;
 v_sequence_grants integer:=0;
 v_rls_tables integer:=0;
begin
 select count(*)::integer into v_definer_total from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef;
 select count(*)::integer into v_definer_anon from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE');
 select count(*)::integer into v_definer_authenticated from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE');
 select count(*)::integer into v_unpinned_search_path from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prosecdef and not exists(
   select 1 from pg_catalog.unnest(coalesce(p.proconfig,array[]::text[])) as cfg(setting) where cfg.setting like 'search_path=%'
 );
 select count(*)::integer into v_tables_without_rls from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity and (
   pg_catalog.has_table_privilege('anon',c.oid,'INSERT') or pg_catalog.has_table_privilege('anon',c.oid,'UPDATE') or pg_catalog.has_table_privilege('anon',c.oid,'DELETE')
   or pg_catalog.has_table_privilege('authenticated',c.oid,'INSERT') or pg_catalog.has_table_privilege('authenticated',c.oid,'UPDATE') or pg_catalog.has_table_privilege('authenticated',c.oid,'DELETE')
 );
 select count(*)::integer into v_rls_without_policy from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('r','p') and c.relrowsecurity
 and not exists(select 1 from pg_catalog.pg_policy p where p.polrelid=c.oid)
 and (
   pg_catalog.has_table_privilege('anon',c.oid,'SELECT') or pg_catalog.has_table_privilege('anon',c.oid,'INSERT') or pg_catalog.has_table_privilege('anon',c.oid,'UPDATE') or pg_catalog.has_table_privilege('anon',c.oid,'DELETE')
   or pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT') or pg_catalog.has_table_privilege('authenticated',c.oid,'INSERT') or pg_catalog.has_table_privilege('authenticated',c.oid,'UPDATE') or pg_catalog.has_table_privilege('authenticated',c.oid,'DELETE')
 );
 select count(*)::integer into v_public_extensions from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid=e.extnamespace where n.nspname='public';
 select count(*)::integer into v_sequence_grants from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='S' and (
  pg_catalog.has_sequence_privilege('anon',c.oid,'USAGE') or pg_catalog.has_sequence_privilege('anon',c.oid,'UPDATE')
  or pg_catalog.has_sequence_privilege('authenticated',c.oid,'USAGE') or pg_catalog.has_sequence_privilege('authenticated',c.oid,'UPDATE')
 );
 select count(*)::integer into v_rls_tables from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and c.relrowsecurity;
 return jsonb_build_object('version','security-posture-v1','checks',jsonb_build_array(
  jsonb_build_object('key','security_definer_anon','label','SECURITY DEFINER доступен anon','status',case when v_definer_anon>0 then 'error' else 'ok' end,'count',v_definer_anon,'detail',case when v_definer_anon>0 then 'Найдены SECURITY DEFINER функции, доступные неавторизованной роли.' else 'anon не имеет EXECUTE на проверенные SECURITY DEFINER функции.' end),
  jsonb_build_object('key','security_definer_search_path','label','SECURITY DEFINER без закреплённого search_path','status',case when v_unpinned_search_path>0 then 'error' else 'ok' end,'count',v_unpinned_search_path,'detail',case when v_unpinned_search_path>0 then 'Функции требуют проверки и закрепления search_path.' else 'У проверенных SECURITY DEFINER функций закреплён search_path.' end),
  jsonb_build_object('key','tables_without_rls_api_dml','label','Таблицы без RLS с API DML-доступом','status',case when v_tables_without_rls>0 then 'error' else 'ok' end,'count',v_tables_without_rls,'detail',case when v_tables_without_rls>0 then 'Есть таблицы с API-доступом на запись без RLS.' else 'Таких таблиц не обнаружено.' end),
  jsonb_build_object('key','rls_without_policy_api_grants','label','RLS включён, но нет политик при API grants','status',case when v_rls_without_policy>0 then 'warning' else 'ok' end,'count',v_rls_without_policy,'detail',case when v_rls_without_policy>0 then 'Вероятна блокировка доступа по умолчанию; проверьте намеренность конфигурации.' else 'Таких таблиц не обнаружено.' end),
  jsonb_build_object('key','security_definer_authenticated','label','SECURITY DEFINER доступен authenticated','status',case when v_definer_authenticated>0 then 'warning' else 'ok' end,'count',v_definer_authenticated,'detail',case when v_definer_authenticated>0 then 'Инвентаризация для индивидуальной проверки авторизации; это не число подтверждённых уязвимостей.' else 'Нет таких функций.' end),
  jsonb_build_object('key','extensions_in_public','label','Расширения в public','status',case when v_public_extensions>0 then 'warning' else 'ok' end,'count',v_public_extensions,'detail',case when v_public_extensions>0 then 'Проверьте необходимость размещения расширений в public.' else 'Расширений в public не обнаружено.' end),
  jsonb_build_object('key','public_sequence_api_grants','label','Последовательности с API USAGE/UPDATE','status',case when v_sequence_grants>0 then 'warning' else 'ok' end,'count',v_sequence_grants,'detail',case when v_sequence_grants>0 then 'Проверьте необходимость прямых прав на последовательности.' else 'Таких прав не обнаружено.' end),
  jsonb_build_object('key','security_definer_total','label','Всего SECURITY DEFINER в public','status','ok','count',v_definer_total,'detail','Инвентаризация; количество само по себе не означает уязвимость.'),
  jsonb_build_object('key','rls_enabled_tables','label','Таблицы с включённым RLS','status','ok','count',v_rls_tables,'detail','Количество таблиц public с активной защитой RLS.')
 ));
end;
$$;
revoke all on function public.rim_security_lab_snapshot() from public,anon,authenticated;
grant execute on function public.rim_security_lab_snapshot() to service_role;
