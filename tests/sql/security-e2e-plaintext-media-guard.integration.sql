\set ON_ERROR_STOP on

create schema if not exists private;

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end
$roles$;

create schema if not exists auth;
create schema if not exists storage;
grant usage on schema private, auth, storage to authenticated;

create or replace function auth.uid()
returns uuid
language sql
stable
as $uid$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$uid$;
grant execute on function auth.uid() to authenticated;

create or replace function storage.foldername(p_name text)
returns text[]
language sql
immutable
as $folder$
  select case
    when coalesce(array_length(parts, 1), 0) > 1 then parts[1:array_length(parts, 1) - 1]
    else array[]::text[]
  end
  from (select string_to_array(coalesce(p_name, ''), '/') as parts) s;
$folder$;
grant execute on function storage.foldername(text) to authenticated;

create table storage.objects (
  id bigint generated always as identity primary key,
  bucket_id text not null,
  name text not null
);
alter table storage.objects enable row level security;
grant select, update on storage.objects to authenticated;
create policy test_chat_files_select_own_folder
on storage.objects for select to authenticated
using (bucket_id = 'chat-files' and (storage.foldername(name))[1] = (auth.uid())::text);
create policy chat_files_update_own_folder
on storage.objects for update to authenticated
using (bucket_id = 'chat-files' and (storage.foldername(name))[1] = (auth.uid())::text)
with check (bucket_id = 'chat-files' and (storage.foldername(name))[1] = (auth.uid())::text);

create table public.conversations (
  id uuid primary key,
  type text not null,
  is_private boolean not null default false,
  is_secret boolean not null default false,
  e2e_mode text default 'off'
);

create table public.channels (
  id uuid primary key,
  is_public boolean not null default false,
  e2e_mode text default 'off'
);

create table public.rim_imperial_conversation_controls (
  conversation_id uuid primary key references public.conversations(id) on delete cascade,
  images_enabled boolean,
  videos_enabled boolean
);

create table public.rim_imperial_channel_controls (
  channel_id uuid primary key references public.channels(id) on delete cascade,
  images_enabled boolean,
  videos_enabled boolean
);

create table public.chat_messages (
  id uuid primary key,
  conversation_id uuid not null references public.conversations(id),
  sender_id uuid not null,
  body text not null default '',
  image_path text,
  reply_to_message_id uuid,
  sticker_id text,
  topic_id uuid,
  forwarded_from_user_id uuid,
  forwarded_from_message_id uuid,
  forwarded_hide_sender boolean not null default false,
  encryption_version smallint,
  encrypted_payload jsonb
);

create table public.chat_message_attachments (
  id uuid primary key,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  storage_path text not null,
  file_name text,
  mime_type text
);

create table public.chat_voice_messages (
  id uuid primary key,
  conversation_id uuid not null references public.conversations(id),
  sender_id uuid not null,
  storage_path text not null,
  duration_seconds integer
);

\echo 'Apply staged E2E plaintext media guard'
\i supabase/archive/unapplied/20261207040000_rim_e2e_plaintext_media_guard.sql

insert into public.conversations(id,type,is_private,is_secret,e2e_mode) values
('10000000-0000-4000-8000-000000000001','direct',true,false,'off'),
('10000000-0000-4000-8000-000000000002','group',true,false,'required'),
('10000000-0000-4000-8000-000000000003','group',true,false,'pending'),
('10000000-0000-4000-8000-000000000004','direct',true,true,'required'),
('10000000-0000-4000-8000-000000000005','direct',true,true,'off'),
('10000000-0000-4000-8000-000000000006','direct',true,false,'broken');

insert into public.channels(id,is_public,e2e_mode) values
('20000000-0000-4000-8000-000000000001',false,'required'),
('20000000-0000-4000-8000-000000000002',false,'off');

insert into public.rim_imperial_conversation_controls(conversation_id,images_enabled,videos_enabled)
values ('10000000-0000-4000-8000-000000000001',true,true);

insert into public.rim_imperial_channel_controls(channel_id,images_enabled,videos_enabled)
values ('20000000-0000-4000-8000-000000000002',false,true);

do $storage$
declare
  normal_id uuid := '10000000-0000-4000-8000-000000000001';
  e2e_id uuid := '10000000-0000-4000-8000-000000000002';
  pending_id uuid := '10000000-0000-4000-8000-000000000003';
  secret_off_id uuid := '10000000-0000-4000-8000-000000000005';
  broken_id uuid := '10000000-0000-4000-8000-000000000006';
  e2e_channel uuid := '20000000-0000-4000-8000-000000000001';
  off_channel uuid := '20000000-0000-4000-8000-000000000002';
begin
  if private.rim_chat_plaintext_media_scope_allowed('conversation', normal_id) is distinct from true then
    raise exception 'ordinary conversation should permit legacy media';
  end if;
  if private.rim_chat_plaintext_media_scope_allowed('conversation', e2e_id) is distinct from false then
    raise exception 'E2E-required conversation must block plaintext media';
  end if;
  if private.rim_chat_plaintext_media_scope_allowed('conversation', pending_id) is distinct from false then
    raise exception 'pending E2E conversation must block plaintext media';
  end if;
  if private.rim_chat_plaintext_media_scope_allowed('conversation', secret_off_id) is distinct from false then
    raise exception 'secret conversation with E2E off must fail closed';
  end if;
  if private.rim_chat_plaintext_media_scope_allowed('conversation', broken_id) is distinct from false then
    raise exception 'unknown E2E mode must fail closed';
  end if;
  if private.rim_chat_plaintext_media_scope_allowed('channel', e2e_channel) is distinct from false then
    raise exception 'E2E private channel must block plaintext media';
  end if;

  if private.rim_chat_media_upload_allowed('user-a/' || normal_id || '/image.png') is distinct from true then
    raise exception 'ordinary conversation image upload should remain available';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || normal_id || '/voice.ogg') is distinct from true then
    raise exception 'ordinary conversation audio upload should remain available';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id || '/image.png') is distinct from false then
    raise exception 'E2E image upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id || '/voice.ogg') is distinct from false then
    raise exception 'E2E audio upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id || '/voice.webm') is distinct from false then
    raise exception 'E2E WebM upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || pending_id || '/document.pdf') is distinct from false then
    raise exception 'pending-scope document upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || secret_off_id || '/image.png') is distinct from false then
    raise exception 'misconfigured secret-chat upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || broken_id || '/image.png') is distinct from false then
    raise exception 'unknown-mode upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('channels/' || e2e_channel || '/image.png') is distinct from false then
    raise exception 'E2E channel upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('channels/' || off_channel || '/image.png') is distinct from false then
    raise exception 'channel image moderation toggle was not preserved';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/personal/image.png') is distinct from true then
    raise exception 'personal media namespace was unexpectedly blocked';
  end if;
  if private.rim_chat_media_upload_allowed('channels/not-a-uuid/image.png') is distinct from false then
    raise exception 'malformed channel path must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('channels/' || e2e_channel) is distinct from false then
    raise exception 'channel folder without a filename must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id) is distinct from false then
    raise exception 'conversation folder without a filename must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/30000000-0000-4000-8000-000000000099/image.png') is distinct from false then
    raise exception 'unknown conversation path must fail closed';
  end if;
end
$storage$;

-- Ordinary plaintext messages remain compatible; encrypted text-only messages
-- are accepted, but pending/corrupt scopes and plaintext metadata are rejected.
insert into public.chat_messages(id,conversation_id,sender_id,body)
values ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','ordinary message');

insert into public.chat_messages(id,conversation_id,sender_id,body,encryption_version,encrypted_payload)
values
('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}'),
('40000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"secret-opaque"}');

do $messages$
declare
  rejected boolean;
begin
  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values ('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','plaintext');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'plaintext E2E message was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values ('40000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000001','pending plaintext');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'pending-scope message was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values ('40000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000005','50000000-0000-4000-8000-000000000001','secret plaintext');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'misconfigured secret message was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body,encryption_version,encrypted_payload,image_path)
    values ('40000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}','user-a/file.png');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'encrypted message with plaintext image_path was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body,encryption_version,encrypted_payload,sticker_id)
    values ('40000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}','sticker-1');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'encrypted message with plaintext sticker metadata was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body,encryption_version,encrypted_payload,topic_id)
    values ('40000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}','80000000-0000-4000-8000-000000000001');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'encrypted message with plaintext topic metadata was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body,encryption_version,encrypted_payload,reply_to_message_id)
    values ('40000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}','80000000-0000-4000-8000-000000000002');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'encrypted message with plaintext reply metadata was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body,encryption_version,encrypted_payload,forwarded_from_user_id,forwarded_from_message_id)
    values ('40000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}','50000000-0000-4000-8000-000000000002','80000000-0000-4000-8000-000000000003');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'encrypted message with plaintext forward metadata was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body,encryption_version,encrypted_payload,forwarded_hide_sender)
    values ('40000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}',true);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'encrypted message with plaintext forward privacy flag was not rejected'; end if;

  rejected := false;
  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values ('40000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000001','unknown mode plaintext');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'unknown E2E mode message was not rejected'; end if;

  rejected := false;
  begin
    update public.chat_messages set image_path='user-a/file.png'
    where id='40000000-0000-4000-8000-000000000002';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E message media update was not rejected'; end if;
end
$messages$;

insert into public.chat_message_attachments(id,message_id,storage_path)
values ('60000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','user-a/10000000-0000-4000-8000-000000000001/file.png');

do $attachments$
declare rejected boolean := false;
begin
  begin
    insert into public.chat_message_attachments(id,message_id,storage_path)
    values ('60000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002','user-a/10000000-0000-4000-8000-000000000002/file.png');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'attachment metadata was allowed in E2E scope'; end if;

  rejected := false;
  begin
    update public.chat_message_attachments
    set message_id='40000000-0000-4000-8000-000000000002'
    where id='60000000-0000-4000-8000-000000000001';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'attachment move into E2E scope was not rejected'; end if;
end
$attachments$;

insert into public.chat_voice_messages(id,conversation_id,sender_id,storage_path,duration_seconds)
values ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','user-a/10000000-0000-4000-8000-000000000001/voice.ogg',3);

do $voice$
declare rejected boolean := false;
begin
  begin
    insert into public.chat_voice_messages(id,conversation_id,sender_id,storage_path,duration_seconds)
    values ('70000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','user-a/10000000-0000-4000-8000-000000000002/voice.ogg',3);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'voice metadata was allowed in E2E scope'; end if;

  rejected := false;
  begin
    update public.chat_voice_messages
    set conversation_id='10000000-0000-4000-8000-000000000002'
    where id='70000000-0000-4000-8000-000000000001';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'voice metadata move into E2E scope was not rejected'; end if;
end
$voice$;

-- Simulate Supabase upsert's UPDATE path. Existing E2E objects must not be
-- overwritten, and a personal object must not be renamed into an E2E folder.
insert into storage.objects(bucket_id,name) values
('chat-files','50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/existing.png'),
('chat-files','50000000-0000-4000-8000-000000000001/personal/personal.png');

select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000001',false);
set role authenticated;
do $storage_update$
declare
  affected integer;
  rejected boolean := false;
begin
  update storage.objects
     set name = name || '.overwritten'
   where name = '50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/existing.png';
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'UPDATE policy allowed overwriting an existing E2E media object';
  end if;

  begin
    update storage.objects
       set name = '50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/moved.png'
     where name = '50000000-0000-4000-8000-000000000001/personal/personal.png';
    raise exception 'UPDATE policy allowed moving personal media into an E2E folder' using errcode='Z0001';
  exception when insufficient_privilege then
    rejected := true;
  end;
  if not rejected then
    raise exception 'UPDATE WITH CHECK did not reject a move into an E2E folder';
  end if;
end
$storage_update$;
reset role;

do $acl$
begin
  if not has_function_privilege('authenticated','private.rim_chat_media_upload_allowed(text)','EXECUTE') then
    raise exception 'authenticated lost Storage policy execution on media guard';
  end if;
  if has_function_privilege('anon','private.rim_chat_media_upload_allowed(text)','EXECUTE') then
    raise exception 'anon can execute the Storage media guard';
  end if;
  if has_function_privilege('authenticated','private.rim_chat_plaintext_media_scope_allowed(text,uuid)','EXECUTE') then
    raise exception 'internal plaintext media scope helper is exposed';
  end if;
  if has_function_privilege('authenticated','private.rim_guard_e2e_plaintext_attachment()','EXECUTE')
     or has_function_privilege('authenticated','private.rim_guard_e2e_plaintext_voice()','EXECUTE')
     or has_function_privilege('authenticated','private.rim_guard_encrypted_message_write()','EXECUTE') then
    raise exception 'internal E2E media trigger function is exposed';
  end if;
end
$acl$;

\echo 'E2E plaintext media guard integration assertions passed'
