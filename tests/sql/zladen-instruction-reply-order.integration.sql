\set ON_ERROR_STOP on

create schema if not exists private;

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end;
$roles$;

create table public.conversations (
  id uuid primary key,
  type text not null,
  e2e_mode text not null default 'off',
  is_secret boolean not null default false
);
create table public.rim_system_bot_registry (
  bot_key text primary key,
  bot_user_id uuid not null,
  is_active boolean not null default true,
  username text
);
create table public.conversation_members (
  conversation_id uuid not null,
  user_id uuid not null,
  primary key (conversation_id, user_id)
);
create table public.rim_system_bot_installs (
  user_id uuid not null,
  bot_key text not null,
  state text not null
);
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id),
  sender_id uuid not null,
  body text not null default '',
  client_message_id text,
  reply_to_message_id uuid references public.chat_messages(id),
  created_at timestamptz not null default clock_timestamp(),
  unique (sender_id, client_message_id)
);

-- These two deployed objects exist before the migration. The parent trigger
-- is replaced by the migration; the command-token function is patched in place.
create or replace function private.rim_zladen_attach_reply_parent()
returns trigger language plpgsql as $function$
begin
  return new;
end;
$function$;
create trigger rim_zladen_attach_reply_parent
before insert on public.chat_messages
for each row execute function private.rim_zladen_attach_reply_parent();

create or replace function private.rim_zladen_command_token(p_body text)
returns text language plpgsql immutable set search_path=pg_catalog as $function$
declare
  v_match text[];
  v_token text;
begin
  v_match:=regexp_match(btrim(coalesce(p_body,'')),'^([^[:space:]]+)');
  if v_match is null then return ''; end if;
  v_token:=lower(v_match[1]);
  return v_token;
end;
$function$;

insert into public.rim_system_bot_registry(bot_key,bot_user_id,is_active,username)
values ('zladen','90000000-0000-4000-8000-000000000001',true,'zladen_bot');

insert into public.conversations(id,type,e2e_mode,is_secret) values
 ('10000000-0000-4000-8000-000000000001','group','off',false),
 ('10000000-0000-4000-8000-000000000002','direct','off',false),
 ('10000000-0000-4000-8000-000000000003','group','required',false),
 ('10000000-0000-4000-8000-000000000004','direct','off',true);

insert into public.conversation_members(conversation_id,user_id) values
 ('10000000-0000-4000-8000-000000000001','90000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','90000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000003','90000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000004','90000000-0000-4000-8000-000000000001');

\ir ../../supabase/migrations/20261220120000_rim_zladen_instruction_and_reply_order.sql

do $assert_instruction$
declare
  v_source_id uuid := '20000000-0000-4000-8000-000000000001';
  v_source_time timestamptz := '2026-12-20T12:00:00Z';
  v_reply record;
begin
  if private.rim_zladen_command_token('Злыдя инструкция') <> '/instruction' then
    raise exception 'exact Russian instruction phrase was not normalized to its reserved token';
  end if;

  insert into public.chat_messages(id,conversation_id,sender_id,body,client_message_id,created_at)
  values(v_source_id,'10000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000001','Злыдя инструкция','user-instruction-1',v_source_time);

  select id,body,reply_to_message_id,created_at into v_reply
  from public.chat_messages
  where sender_id='90000000-0000-4000-8000-000000000001'
    and client_message_id='zladen-instruction:'||v_source_id::text;

  if not found then raise exception 'instruction reply was not created'; end if;
  if v_reply.reply_to_message_id <> v_source_id then
    raise exception 'instruction reply is not threaded under its source message';
  end if;
  if v_reply.created_at <= v_source_time then
    raise exception 'instruction reply is not chronologically after its source message';
  end if;
  if position('МОДЕРАЦИЯ' in v_reply.body)=0 or position('КЛАНЫ' in v_reply.body)=0 then
    raise exception 'instruction reply is missing expected command sections';
  end if;
end;
$assert_instruction$;

do $assert_parent_order$
declare
  v_source_id uuid := '20000000-0000-4000-8000-000000000002';
  v_source_time timestamptz := '2026-12-20T12:10:00Z';
  v_reply record;
begin
  insert into public.chat_messages(id,conversation_id,sender_id,body,client_message_id,created_at)
  values(v_source_id,'10000000-0000-4000-8000-000000000001',
    '80000000-0000-4000-8000-000000000001','Исходное сообщение','user-source-2',v_source_time);

  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id,created_at)
  values('10000000-0000-4000-8000-000000000001',
    '90000000-0000-4000-8000-000000000001','Ответ Злыди',
    'zladen-command:'||v_source_id::text,v_source_time);

  select reply_to_message_id,created_at into v_reply
  from public.chat_messages
  where sender_id='90000000-0000-4000-8000-000000000001'
    and client_message_id='zladen-command:'||v_source_id::text;

  if v_reply.reply_to_message_id <> v_source_id then
    raise exception 'generated bot reply has no source-message parent';
  end if;
  if v_reply.created_at <= v_source_time then
    raise exception 'generated bot reply timestamp is not later than source';
  end if;
end;
$assert_parent_order$;

do $assert_e2e_boundaries$
declare
  v_id uuid;
begin
  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
  values('10000000-0000-4000-8000-000000000003',
    '80000000-0000-4000-8000-000000000002','Злыдя инструкция','user-e2e-instruction')
  returning id into v_id;

  if exists(select 1 from public.chat_messages
    where sender_id='90000000-0000-4000-8000-000000000001'
      and client_message_id='zladen-instruction:'||v_id::text) then
    raise exception 'instruction trigger responded in E2E-required conversation';
  end if;

  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
  values('10000000-0000-4000-8000-000000000004',
    '80000000-0000-4000-8000-000000000003','Злыдя инструкция','user-secret-instruction')
  returning id into v_id;

  if exists(select 1 from public.chat_messages
    where sender_id='90000000-0000-4000-8000-000000000001'
      and client_message_id='zladen-instruction:'||v_id::text) then
    raise exception 'instruction trigger responded in secret conversation';
  end if;
end;
$assert_e2e_boundaries$;
