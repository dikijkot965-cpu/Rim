\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then execute 'create role anon'; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'create role authenticated'; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then execute 'create role service_role'; end if;
end
$$;

create schema if not exists storage;
create table public.rim_telegram_user_links (
  telegram_user_id bigint primary key, telegram_chat_id bigint, user_id uuid not null,
  selected_conversation_id uuid, is_active boolean not null default true,
  notifications_enabled boolean not null default false
);
create table public.conversations (id uuid primary key, title text, e2e_mode text not null, is_secret boolean not null default false);
create table public.conversation_members (conversation_id uuid not null, user_id uuid not null, primary key(conversation_id,user_id));
create table public.profiles (id uuid primary key, display_name text);
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null, sender_id uuid not null,
  body text not null default '', image_path text, client_message_id text, sticker_id text,
  encryption_version integer, encrypted_payload text, created_at timestamptz not null default now(),
  unique(sender_id,client_message_id)
);
create table public.chat_message_attachments (message_id uuid primary key);
create table public.rim_telegram_notification_outbox (
  id uuid primary key, user_id uuid not null, message_id uuid not null, status text not null default 'pending',
  attempts integer not null default 0, claimed_at timestamptz, last_error text,
  next_attempt_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create table storage.objects (bucket_id text not null, name text not null, primary key(bucket_id,name));

insert into public.conversations(id,title,e2e_mode,is_secret) values
 ('22222222-2222-4222-8222-222222222222','ordinary','off',false),
 ('33333333-3333-4333-8333-333333333333','secret','off',true),
 ('44444444-4444-4444-8444-444444444444','encrypted','required',false);
insert into public.conversation_members(conversation_id,user_id) values
 ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111'),
 ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111'),
 ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111');
insert into public.profiles(id,display_name) values ('11111111-1111-4111-8111-111111111111','RIM test sender');
insert into public.rim_telegram_user_links(telegram_user_id,telegram_chat_id,user_id,selected_conversation_id,is_active,notifications_enabled)
values (123456,123456,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',true,true);

\ir ../../supabase/migrations/20261217123559_rim_telegram_private_image_bridge.sql
\ir ../../supabase/migrations/20261217124904_rim_telegram_bot_read_history_media.sql
\ir ../../supabase/migrations/20261217125005_rim_telegram_bot_read_history_attachment_semantics.sql

do $$
begin
  if has_function_privilege('anon','public.rim_telegram_bot_send_photo(bigint,bigint,text,text)','EXECUTE')
     or has_function_privilege('authenticated','public.rim_telegram_bot_send_photo(bigint,bigint,text,text)','EXECUTE') then
    raise exception 'private photo RPC must not be executable by client roles';
  end if;
  if not has_function_privilege('service_role','public.rim_telegram_bot_send_photo(bigint,bigint,text,text)','EXECUTE') then
    raise exception 'service_role must be able to execute private photo RPC';
  end if;
  if has_function_privilege('anon','public.rim_telegram_bot_read_messages_with_media(bigint,integer)','EXECUTE')
     or has_function_privilege('authenticated','public.rim_telegram_bot_read_messages_with_media(bigint,integer)','EXECUTE') then
    raise exception 'private history RPC must not be executable by client roles';
  end if;
  if not has_function_privilege('service_role','public.rim_telegram_bot_read_messages_with_media(bigint,integer)','EXECUTE') then
    raise exception 'service_role must be able to execute private history RPC';
  end if;
end
$$;

insert into storage.objects(bucket_id,name) values (
 'chat-files','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/telegram/456.jpg'
);
set role service_role;
do $$
declare first_id uuid; duplicate_id uuid;
begin
  first_id := public.rim_telegram_bot_send_photo(123456,456,'caption','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/telegram/456.jpg');
  duplicate_id := public.rim_telegram_bot_send_photo(123456,456,'caption','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/telegram/456.jpg');
  if first_id is null or duplicate_id is distinct from first_id then raise exception 'telegram photo retry was not idempotent'; end if;
  begin
    perform public.rim_telegram_bot_send_photo(123456,457,'bad extension','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/telegram/457.svg');
    raise exception 'expected invalid photo path rejection';
  exception when sqlstate '22023' then if sqlerrm <> 'telegram_photo_path_invalid' then raise; end if;
  end;
end
$$;
reset role;

do $$
begin
  if (select count(*) from public.chat_messages where sender_id='11111111-1111-4111-8111-111111111111' and client_message_id='telegram:123456:456') <> 1 then
    raise exception 'telegram photo retry created duplicate canonical messages';
  end if;
end
$$;

update public.rim_telegram_user_links
set selected_conversation_id='44444444-4444-4444-8444-444444444444'
where telegram_user_id=123456;
set role service_role;
do $$
begin
  begin
    perform public.rim_telegram_bot_send_photo(123456,458,'encrypted target','11111111-1111-4111-8111-111111111111/44444444-4444-4444-8444-444444444444/telegram/458.jpg');
    raise exception 'expected E2E conversation rejection';
  exception when sqlstate '42501' then if sqlerrm <> 'e2e_conversation_not_supported' then raise; end if;
  end;
end
$$;
reset role;
update public.rim_telegram_user_links
set selected_conversation_id='22222222-2222-4222-8222-222222222222'
where telegram_user_id=123456;

insert into public.chat_messages(id,conversation_id,sender_id,body,image_path,client_message_id,encryption_version,encrypted_payload) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','caption','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/telegram/456.jpg','plain-photo',null,null),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','encrypted',null,'encrypted-row',1,'ciphertext'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','secret',null,'secret-row',null,null),
 ('12121212-1212-4121-8121-121212121212','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','',null,'attachment-row',null,null);
insert into public.chat_message_attachments(message_id) values ('12121212-1212-4121-8121-121212121212');
insert into public.rim_telegram_notification_outbox(id,user_id,message_id,status,attempts,next_attempt_at,created_at) values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','pending',0,now(),now()),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','11111111-1111-4111-8111-111111111111','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','pending',0,now(),now()),
 ('ffffffff-ffff-4fff-8fff-ffffffffffff','11111111-1111-4111-8111-111111111111','cccccccc-cccc-4ccc-8ccc-cccccccccccc','pending',0,now(),now());

set role service_role;
do $$
declare claimed_count integer; claimed_path text;
begin
  select count(*),max(image_path) into claimed_count,claimed_path from public.rim_telegram_claim_notifications_with_media(10);
  if claimed_count <> 1 then raise exception 'notification worker claimed encrypted/secret or lost eligible media rows: %',claimed_count; end if;
  if claimed_path is distinct from '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/telegram/456.jpg' then raise exception 'notification worker did not preserve canonical image path'; end if;
end
$$;
reset role;

set role service_role;
do $$
declare history_count integer; image_count integer; attachment_count integer;
begin
  select count(*),
         count(*) filter (where image_path is not null),
         count(*) filter (where body = '[Вложение]' and has_attachment)
    into history_count, image_count, attachment_count
  from public.rim_telegram_bot_read_messages_with_media(123456, 20);
  if history_count <> 3 or image_count <> 2 or attachment_count <> 1 then
    raise exception 'history media filter or attachment placeholder mismatch: total %, images %, attachments %',
      history_count, image_count, attachment_count;
  end if;
end
$$;
reset role;

do $$
begin
  if (select status from public.rim_telegram_notification_outbox where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') <> 'failed' then raise exception 'encrypted notification was not retired'; end if;
  if (select status from public.rim_telegram_notification_outbox where id='ffffffff-ffff-4fff-8fff-ffffffffffff') <> 'failed' then raise exception 'secret notification was not retired'; end if;
end
$$;

\echo 'Telegram private image bridge integration test passed'
