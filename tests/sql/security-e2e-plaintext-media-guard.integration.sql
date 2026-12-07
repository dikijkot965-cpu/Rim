\set ON_ERROR_STOP on

create schema if not exists private;

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end
$roles$;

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

create table public.channel_posts (
  id uuid primary key,
  channel_id uuid not null references public.channels(id),
  body text not null default '',
  image_path text,
  encryption_version smallint,
  encrypted_payload jsonb
);

create table public.channel_wallpapers (
  channel_id uuid primary key references public.channels(id),
  wallpaper_path text not null,
  updated_by uuid,
  updated_at timestamptz not null default now()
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

drop trigger if exists rim_guard_e2e_channel_plaintext_posts on public.channel_posts;
create trigger rim_guard_e2e_channel_plaintext_posts
before insert or update on public.channel_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

insert into public.conversations(id,type,is_private,is_secret,e2e_mode) values
('10000000-0000-4000-8000-000000000001','direct',true,false,'off'),
('10000000-0000-4000-8000-000000000002','group',true,false,'required'),
('10000000-0000-4000-8000-000000000003','group',true,false,'pending'),
('10000000-0000-4000-8000-000000000004','direct',true,true,'required'),
('10000000-0000-4000-8000-000000000005','direct',true,true,'off'),
('10000000-0000-4000-8000-000000000006','direct',true,false,'broken');

insert into public.channels(id,is_public,e2e_mode) values
('20000000-0000-4000-8000-000000000001',false,'required'),
('20000000-0000-4000-8000-000000000002',false,'off'),
('20000000-0000-4000-8000-000000000003',false,'pending'),
('20000000-0000-4000-8000-000000000004',false,'broken'),
('20000000-0000-4000-8000-000000000005',true,'required');
('20000000-0000-4000-8000-000000000007',false,'off');

insert into public.rim_imperial_conversation_controls(conversation_id,images_enabled,videos_enabled)
values ('10000000-0000-4000-8000-000000000001',true,true);

insert into public.rim_imperial_channel_controls(channel_id,images_enabled,videos_enabled)
values ('20000000-0000-4000-8000-000000000002',false,true);
insert into public.rim_imperial_channel_controls(channel_id,images_enabled,videos_enabled)
values ('20000000-0000-4000-8000-000000000007',true,true);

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
  if private.rim_chat_plaintext_media_scope_allowed('channel','20000000-0000-4000-8000-000000000003') is distinct from false then
    raise exception 'pending channel must block plaintext media';
  end if;
  if private.rim_chat_plaintext_media_scope_allowed('channel','20000000-0000-4000-8000-000000000004') is distinct from false then
    raise exception 'unknown channel E2E mode must fail closed';
  end if;
  if private.rim_chat_plaintext_media_scope_allowed('channel','20000000-0000-4000-8000-000000000005') is distinct from false then
    raise exception 'public channel with invalid E2E mode must fail closed';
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
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id) is distinct from false then
    raise exception 'folder without a filename must fail closed';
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
  if private.rim_chat_media_upload_allowed('user-a/channels/' || e2e_channel || '/wallpaper.png') is distinct from false then
    raise exception 'E2E channel wallpaper upload bypassed Storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/channels/20000000-0000-4000-8000-000000000007/wallpaper.png') is distinct from true then
    raise exception 'ordinary channel wallpaper upload should remain available';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/channels/' || e2e_channel) is distinct from false then
    raise exception 'channel wallpaper folder without filename must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('channels/20000000-0000-4000-8000-000000000003/user-a/image.png') is distinct from false then
    raise exception 'pending E2E channel upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('channels/20000000-0000-4000-8000-000000000004/user-a/image.png') is distinct from false then
    raise exception 'unknown-mode channel upload bypassed storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('channels/20000000-0000-4000-8000-000000000005/user-a/image.png') is distinct from false then
    raise exception 'public channel with invalid E2E mode allowed media';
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
  if private.rim_chat_media_upload_allowed(null) is distinct from false then
    raise exception 'NULL Storage object name must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('') is distinct from false then
    raise exception 'empty Storage object name must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('user-a//'||e2e_id||'/file.png') is distinct from false then
    raise exception 'empty path segment must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/'||e2e_id||'/') is distinct from false then
    raise exception 'trailing empty filename must fail closed';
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
values ('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}');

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

insert into public.channel_posts(id,channel_id,body,image_path,encryption_version,encrypted_payload)
values
('80000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','ordinary post','user-a/personal/existing.png',null,null),
('80000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','',null,1,'{"ciphertext":"opaque"}');

do $channel_post_media$
declare
  rejected boolean := false;
begin
  begin
    insert into public.channel_posts(id,channel_id,body,image_path,encryption_version,encrypted_payload)
    values ('80000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','', 'user-a/personal/existing.png',1,'{"ciphertext":"opaque"}');
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'E2E channel post accepted a pre-existing plaintext media path';
  end if;

  rejected := false;
  begin
    update public.channel_posts
    set image_path='user-a/personal/existing.png'
    where id='80000000-0000-4000-8000-000000000002';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'E2E channel post image_path update was not rejected';
  end if;
  rejected := false;
  begin
    insert into public.channel_posts(id,channel_id,body,image_path,encryption_version,encrypted_payload)
    values ('80000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000003','pending plaintext',null,null,null);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'pending E2E channel accepted a plaintext post'; end if;
  rejected := false;
  begin
    insert into public.channel_posts(id,channel_id,body,image_path,encryption_version,encrypted_payload)
    values ('80000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000004','unknown mode',null,null,null);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'channel with unknown E2E mode accepted a plaintext post'; end if;
end
$channel_post_media$;

insert into public.channel_wallpapers(channel_id,wallpaper_path,updated_by)
values ('20000000-0000-4000-8000-000000000007','user-a/channels/20000000-0000-4000-8000-000000000007/wallpaper.png','50000000-0000-4000-8000-000000000001');

do $channel_wallpaper_media$
declare
  rejected boolean := false;
begin
  begin
    insert into public.channel_wallpapers(channel_id,wallpaper_path,updated_by)
    values ('20000000-0000-4000-8000-000000000001','user-a/channels/20000000-0000-4000-8000-000000000001/wallpaper.png','50000000-0000-4000-8000-000000000001');
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'E2E channel accepted plaintext wallpaper metadata';
  end if;

  rejected := false;
  begin
    update public.channel_wallpapers
    set channel_id='20000000-0000-4000-8000-000000000001',
        wallpaper_path='user-a/channels/20000000-0000-4000-8000-000000000001/wallpaper.png'
    where channel_id='20000000-0000-4000-8000-000000000007';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'channel wallpaper could be moved into E2E scope';
  end if;
end
$channel_wallpaper_media$;



\echo 'E2E plaintext media guard integration assertions passed'
