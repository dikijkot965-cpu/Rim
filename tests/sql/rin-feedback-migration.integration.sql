\set ON_ERROR_STOP on

-- Minimal Supabase-compatible auth schema for isolated PostgreSQL 17 verification.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$roles$;

\i supabase/migrations/20261209064722_rim_rin_personality_feedback.sql

do $contract$
declare
  table_oid regclass := 'public.rim_rin_feedback'::regclass;
begin
  if not (select relrowsecurity from pg_class where oid = table_oid) then
    raise exception 'RIN feedback table must have RLS enabled';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rim_rin_feedback') then
    raise exception 'RIN feedback must not expose direct client policies';
  end if;
  if has_table_privilege('anon', table_oid, 'SELECT')
     or has_table_privilege('anon', table_oid, 'INSERT')
     or has_table_privilege('authenticated', table_oid, 'SELECT')
     or has_table_privilege('authenticated', table_oid, 'INSERT') then
    raise exception 'RIN feedback must not grant direct API-role access';
  end if;
  if not has_table_privilege('service_role', table_oid, 'SELECT')
     or not has_table_privilege('service_role', table_oid, 'INSERT')
     or not has_table_privilege('service_role', table_oid, 'UPDATE')
     or not has_table_privilege('service_role', table_oid, 'DELETE') then
    raise exception 'RIN service_role requires the feedback CRUD contract';
  end if;
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'rim_rin_feedback'
      and indexname = 'rim_rin_feedback_created_idx'
  ) then
    raise exception 'RIN feedback created_at index is missing';
  end if;
end
$contract$;

insert into auth.users (id)
values ('00000000-0000-4000-8000-000000000001');

insert into public.rim_rin_feedback
  (user_id, message_id, rating, reason, response_excerpt)
values
  ('00000000-0000-4000-8000-000000000001',
   '00000000-0000-4000-8000-000000000002', -1, 'Needs improvement', 'initial excerpt');

insert into public.rim_rin_feedback
  (user_id, message_id, rating, reason, response_excerpt)
values
  ('00000000-0000-4000-8000-000000000001',
   '00000000-0000-4000-8000-000000000002', 1, null, 'updated excerpt')
on conflict (user_id, message_id) do update
set rating = excluded.rating,
    reason = excluded.reason,
    response_excerpt = excluded.response_excerpt,
    updated_at = now();

do $data_contract$
begin
  if (select count(*) from public.rim_rin_feedback) <> 1 then
    raise exception 'RIN feedback upsert must preserve one row per user/message';
  end if;
  if not exists (
    select 1 from public.rim_rin_feedback
    where user_id = '00000000-0000-4000-8000-000000000001'
      and message_id = '00000000-0000-4000-8000-000000000002'
      and rating = 1 and reason is null and response_excerpt = 'updated excerpt'
  ) then
    raise exception 'RIN feedback upsert did not update the expected fields';
  end if;

  begin
    insert into public.rim_rin_feedback (user_id, message_id, rating)
    values ('00000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-000000000003', 0);
    raise exception 'invalid feedback rating was accepted';
  exception when check_violation then
    null;
  end;

  begin
    insert into public.rim_rin_feedback (user_id, message_id, rating, reason)
    values ('00000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-000000000004', -1, repeat('x', 501));
    raise exception 'oversized feedback reason was accepted';
  exception when check_violation then
    null;
  end;

  begin
    insert into public.rim_rin_feedback (user_id, message_id, rating, response_excerpt)
    values ('00000000-0000-4000-8000-000000000001',
            '00000000-0000-4000-8000-000000000005', 1, repeat('x', 3001));
    raise exception 'oversized response excerpt was accepted';
  exception when check_violation then
    null;
  end;
end
$data_contract$;

delete from auth.users where id = '00000000-0000-4000-8000-000000000001';

do $cascade_contract$
begin
  if exists (select 1 from public.rim_rin_feedback) then
    raise exception 'deleting the owning auth user must cascade-delete feedback';
  end if;
end
$cascade_contract$;
