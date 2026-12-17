\set ON_ERROR_STOP on

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end;
$roles$;

create schema if not exists auth;
create table auth.users (id uuid primary key);
create table public.rim_rin_messages (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  content text not null,
  created_at timestamptz not null default now()
);
create table public.rim_rin_message_versions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.rim_rin_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  version_no integer not null check (version_no > 0),
  content text not null,
  created_at timestamptz not null default now(),
  constraint rim_rin_message_versions_message_version_key unique (message_id, version_no)
);

\ir ../../supabase/archive/unapplied/20261217090000_rim_rin_message_versions_atomic_rpc.sql

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001');
insert into public.rim_rin_messages(id, user_id, role, content)
values ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', 'assistant', 'original');

select public.rim_rin_mutate_message_version(
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000101',
  'edit',
  'edited',
  null
);

do $assert_edit$
begin
  if (select content from public.rim_rin_messages where id = '00000000-0000-0000-0000-000000000101') <> 'edited' then
    raise exception 'rin_atomic_edit_did_not_update_message';
  end if;
  if (select count(*) from public.rim_rin_message_versions where message_id = '00000000-0000-0000-0000-000000000101') <> 2 then
    raise exception 'rin_atomic_edit_did_not_write_both_revisions';
  end if;
  if (select content from public.rim_rin_message_versions where message_id = '00000000-0000-0000-0000-000000000101' and version_no = 1) <> 'original' then
    raise exception 'rin_atomic_edit_lost_original_snapshot';
  end if;
end;
$assert_edit$;

select public.rim_rin_mutate_message_version(
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000101',
  'restore',
  null,
  1
);

do $assert_restore$
begin
  if (select content from public.rim_rin_messages where id = '00000000-0000-0000-0000-000000000101') <> 'original' then
    raise exception 'rin_atomic_restore_did_not_restore_target';
  end if;
  if (select content from public.rim_rin_message_versions where message_id = '00000000-0000-0000-0000-000000000101' and version_no = 2) <> 'edited' then
    raise exception 'rin_atomic_restore_did_not_snapshot_current_content';
  end if;
end;
$assert_restore$;

create function public.test_fail_rin_message_update()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $trigger$
begin
  if new.content = 'FORCE_ROLLBACK' then
    raise exception 'forced_message_update_failure';
  end if;
  return new;
end;
$trigger$;
create trigger test_fail_rin_message_update
before update on public.rim_rin_messages
for each row execute function public.test_fail_rin_message_update();

do $assert_rollback$
declare
  v_failed boolean := false;
begin
  begin
    perform public.rim_rin_mutate_message_version(
      '00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000101',
      'edit',
      'FORCE_ROLLBACK',
      null
    );
  exception when others then
    v_failed := true;
  end;
  if not v_failed then raise exception 'rin_atomic_update_failure_was_not_propagated'; end if;
  if (select content from public.rim_rin_messages where id = '00000000-0000-0000-0000-000000000101') <> 'original' then
    raise exception 'rin_atomic_rollback_changed_message';
  end if;
  if (select count(*) from public.rim_rin_message_versions where message_id = '00000000-0000-0000-0000-000000000101') <> 2 then
    raise exception 'rin_atomic_rollback_left_partial_revision';
  end if;
end;
$assert_rollback$;

do $assert_grants$
begin
  if has_function_privilege('anon', 'public.rim_rin_mutate_message_version(uuid,uuid,text,text,integer)', 'EXECUTE') then
    raise exception 'rin_atomic_rpc_anon_execute_must_be_revoked';
  end if;
  if has_function_privilege('authenticated', 'public.rim_rin_mutate_message_version(uuid,uuid,text,text,integer)', 'EXECUTE') then
    raise exception 'rin_atomic_rpc_authenticated_execute_must_be_revoked';
  end if;
  if not has_function_privilege('service_role', 'public.rim_rin_mutate_message_version(uuid,uuid,text,text,integer)', 'EXECUTE') then
    raise exception 'rin_atomic_rpc_service_role_execute_missing';
  end if;
end;
$assert_grants$;

drop trigger test_fail_rin_message_update on public.rim_rin_messages;
drop function public.test_fail_rin_message_update();
