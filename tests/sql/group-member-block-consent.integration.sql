\set ON_ERROR_STOP on
create schema auth;
create schema private;
do $roles$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then execute 'create role anon nologin'; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then execute 'create role authenticated nologin'; end if;
end
$roles$;
create or replace function auth.uid() returns uuid language sql stable as $uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;
create table public.conversations(id uuid primary key, type text not null);
create table public.conversation_members(
  conversation_id uuid not null references public.conversations(id),
  user_id uuid not null,
  role text not null default 'member',
  primary key(conversation_id,user_id)
);
create table public.user_blocks(
  blocker_id uuid not null,
  blocked_id uuid not null,
  primary key(blocker_id,blocked_id)
);
insert into public.conversations(id,type) values
 ('72000000-0000-4000-8000-000000000001','group'),
 ('72000000-0000-4000-8000-000000000002','direct'),
 ('72000000-0000-4000-8000-000000000003','group');
insert into public.user_blocks(blocker_id,blocked_id) values
 ('72000000-0000-4000-8000-000000000011','72000000-0000-4000-8000-000000000012');
-- A pre-existing membership must remain idempotent even if the pair is blocked later.
insert into public.conversation_members(conversation_id,user_id)
values ('72000000-0000-4000-8000-000000000003','72000000-0000-4000-8000-000000000012');
grant usage on schema auth,public to authenticated;
grant execute on function auth.uid() to authenticated;
grant select,insert on public.conversation_members to authenticated;
grant select on public.conversations,public.user_blocks to authenticated;

\i supabase/migrations/20270101130000_rim_group_member_block_consent.sql

do $function_security$
begin
 if has_function_privilege('anon','private.rim_guard_group_member_block_consent()','EXECUTE') then
  raise exception 'anon can execute private group block guard';
 end if;
 if has_function_privilege('authenticated','private.rim_guard_group_member_block_consent()','EXECUTE') then
  raise exception 'authenticated can execute private group block guard';
 end if;
end
$function_security$;
set role authenticated;
select set_config('request.jwt.claim.sub','72000000-0000-4000-8000-000000000011',false);
-- Existing member retry remains a no-op despite a block relationship.
insert into public.conversation_members(conversation_id,user_id)
values ('72000000-0000-4000-8000-000000000003','72000000-0000-4000-8000-000000000012')
on conflict(conversation_id,user_id) do nothing;
do $actor_block$
begin
 begin
  insert into public.conversation_members(conversation_id,user_id)
  values ('72000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000012');
  raise exception 'actor added a user they blocked' using errcode='Z0001';
 exception when insufficient_privilege then
  if sqlerrm <> 'GROUP_MEMBER_BLOCKED' then raise; end if;
 end;
end
$actor_block$;
select set_config('request.jwt.claim.sub','72000000-0000-4000-8000-000000000012',false);
do $target_block$
begin
 begin
  insert into public.conversation_members(conversation_id,user_id)
  values ('72000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000011');
  raise exception 'actor added a user who blocked them' using errcode='Z0001';
 exception when insufficient_privilege then
  if sqlerrm <> 'GROUP_MEMBER_BLOCKED' then raise; end if;
 end;
end
$target_block$;
select set_config('request.jwt.claim.sub','72000000-0000-4000-8000-000000000013',false);
insert into public.conversation_members(conversation_id,user_id)
values ('72000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000014');
-- The blocked user may still join voluntarily rather than be added by another party.
select set_config('request.jwt.claim.sub','72000000-0000-4000-8000-000000000012',false);
insert into public.conversation_members(conversation_id,user_id)
values ('72000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000012');
-- This guard is group-only; direct-chat creation has its own policy.
select set_config('request.jwt.claim.sub','72000000-0000-4000-8000-000000000011',false);
insert into public.conversation_members(conversation_id,user_id)
values ('72000000-0000-4000-8000-000000000002','72000000-0000-4000-8000-000000000012');
reset role;
\echo 'Group member block-consent integration assertions passed'
