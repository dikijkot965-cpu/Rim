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

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null,
  primary key (conversation_id, user_id)
);
grant select on public.conversation_members to authenticated;

create table public.channels (
  id uuid primary key,
  is_public boolean not null default false,
  e2e_mode text default 'off'
);

create table public.channel_posts (
  id uuid primary key,
  channel_id uuid not null references public.channels(id),
  author_id uuid,
  body text not null default '',
  image_path text,
  encryption_version smallint,
  encrypted_payload jsonb
);

create table public.channel_polls (
  id uuid primary key,
  channel_id uuid not null references public.channels(id),
  question text not null,
  options text[] not null,
  created_by uuid
);

create table public.channel_poll_votes (
  poll_id uuid not null references public.channel_polls(id),
  user_id uuid not null,
  option_index integer not null,
  primary key (poll_id,user_id)
);

create table public.channel_reactions (
  post_id uuid not null references public.channel_posts(id),
  user_id uuid not null,
  emoji text not null,
  primary key (post_id,user_id,emoji)
);

create table public.channel_post_comments (
  id uuid primary key,
  post_id uuid not null references public.channel_posts(id),
  channel_id uuid not null references public.channels(id),
  author_id uuid not null,
  body text not null
);

create table public.channel_scheduled_posts (
  id uuid primary key,
  channel_id uuid not null references public.channels(id),
  author_id uuid not null,
  body text not null default '',
  media_paths jsonb not null default '[]'::jsonb,
  scheduled_at timestamptz not null,
  status text not null default 'scheduled'
);

create table public.channel_wallpapers (
  channel_id uuid primary key references public.channels(id),
  wallpaper_path text not null,
  updated_by uuid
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

create table public.message_reactions (
  id uuid primary key,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null,
  emoji text not null,
  created_at timestamptz not null default now()
);

create table public.chat_polls (
  id uuid primary key,
  conversation_id uuid not null references public.conversations(id),
  creator_id uuid not null,
  question text not null,
  multiple_choice boolean not null default false,
  anonymous boolean not null default false,
  closes_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.chat_poll_options (
  id uuid primary key,
  poll_id uuid not null references public.chat_polls(id) on delete cascade,
  option_text text not null,
  sort_order integer not null
);

create table public.chat_poll_votes (
  poll_id uuid not null references public.chat_polls(id) on delete cascade,
  option_id uuid not null references public.chat_poll_options(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

-- Legacy pending history is deliberately present before guard installation.
-- The migration must retain it, quarantine future writes, and refuse activation.
insert into public.conversations(id,type,is_private,is_secret,e2e_mode)
values ('10000000-0000-4000-8000-000000000009','group',true,false,'pending');
insert into public.chat_messages(
  id,conversation_id,sender_id,body,sticker_id,
  forwarded_from_user_id,forwarded_from_message_id
) values (
  '40000000-0000-4000-8000-000000000099',
  '10000000-0000-4000-8000-000000000009',
  '50000000-0000-4000-8000-000000000001',
  'legacy pending history',
  'legacy-sticker',
  '50000000-0000-4000-8000-000000000002',
  '40000000-0000-4000-8000-000000000098'
);
insert into public.message_reactions(id,message_id,user_id,emoji)
values (
  '70000000-0000-4000-8000-000000000099',
  '40000000-0000-4000-8000-000000000099',
  '50000000-0000-4000-8000-000000000001',
  '🔥'
);

\echo 'Apply staged E2E plaintext media guard with historical pending rows present'
\i supabase/archive/unapplied/20261207040000_rim_e2e_plaintext_media_guard.sql

insert into public.conversations(id,type,is_private,is_secret,e2e_mode) values
('10000000-0000-4000-8000-000000000001','direct',true,false,'off'),
('10000000-0000-4000-8000-000000000002','group',true,false,'required'),
('10000000-0000-4000-8000-000000000003','group',true,false,'pending'),
('10000000-0000-4000-8000-000000000004','direct',true,true,'required'),
('10000000-0000-4000-8000-000000000005','direct',true,true,'off'),
('10000000-0000-4000-8000-000000000006','direct',true,false,'broken'),
('10000000-0000-4000-8000-000000000007','group',true,false,'off'),
('10000000-0000-4000-8000-000000000008','group',true,false,'off');
insert into public.conversation_members(conversation_id,user_id)
values ('10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002');

do $pending_history_quarantine$
declare
  rejected boolean := false;
begin
  if not exists (
    select 1 from public.chat_messages
    where id='40000000-0000-4000-8000-000000000099'
      and conversation_id='10000000-0000-4000-8000-000000000009'
      and body='legacy pending history'
      and sticker_id='legacy-sticker'
      and forwarded_from_user_id='50000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'legacy pending message was not retained unchanged';
  end if;

  if not exists (
    select 1 from public.message_reactions
    where id='70000000-0000-4000-8000-000000000099'
      and message_id='40000000-0000-4000-8000-000000000099'
      and emoji='🔥'
  ) then
    raise exception 'legacy pending reaction was not retained unchanged';
  end if;

  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values (
      '40000000-0000-4000-8000-000000000097',
      '10000000-0000-4000-8000-000000000009',
      '50000000-0000-4000-8000-000000000001',
      'new pending plaintext'
    );
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'pending scope accepted a new plaintext message after guard install';
  end if;

  rejected := false;
  begin
    insert into public.message_reactions(id,message_id,user_id,emoji)
    values (
      '70000000-0000-4000-8000-000000000097',
      '40000000-0000-4000-8000-000000000099',
      '50000000-0000-4000-8000-000000000001',
      '👍'
    );
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'pending scope accepted a new plaintext reaction after guard install';
  end if;

  rejected := false;
  begin
    update public.conversations set e2e_mode='required'
    where id='10000000-0000-4000-8000-000000000009';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'pending scope with legacy history was promoted to required E2E';
  end if;
end
$pending_history_quarantine$;

insert into public.channels(id,is_public,e2e_mode) values
('20000000-0000-4000-8000-000000000001',false,'required'),
('20000000-0000-4000-8000-000000000002',false,'off'),
('20000000-0000-4000-8000-000000000003',false,'pending'),
('20000000-0000-4000-8000-000000000004',false,'broken'),
('20000000-0000-4000-8000-000000000005',true,'required'),
('20000000-0000-4000-8000-000000000007',false,'off'),
('20000000-0000-4000-8000-000000000008',false,'off');

insert into public.rim_imperial_conversation_controls(conversation_id,images_enabled,videos_enabled)
values ('10000000-0000-4000-8000-000000000001',true,true);

insert into public.rim_imperial_channel_controls(channel_id,images_enabled,videos_enabled)
values ('20000000-0000-4000-8000-000000000002',false,true);

-- Ordinary channel content remains compatible; E2E channels accept only encrypted
-- text posts and reject polls, votes, reactions, comments, scheduled posts and wallpapers.
insert into public.channel_posts(id,channel_id,author_id,body)
values ('80000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','ordinary post');

insert into public.channel_posts(id,channel_id,author_id,body,encryption_version,encrypted_payload)
values ('80000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"channel-opaque"}');
insert into public.channel_posts(id,channel_id,author_id,body,encryption_version,encrypted_payload)
values ('80000000-0000-4000-8000-000000000008','20000000-0000-4000-8000-000000000008','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"channel-opaque-reaction-test"}');

insert into public.channel_polls(id,channel_id,question,options,created_by)
values ('81000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','ordinary poll',array['a','b'],'50000000-0000-4000-8000-000000000001');

insert into public.channel_poll_votes(poll_id,user_id,option_index)
values ('81000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001',0);

insert into public.channel_reactions(post_id,user_id,emoji)
values ('80000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','👍');

insert into public.channel_post_comments(id,post_id,channel_id,author_id,body)
values ('82000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','ordinary comment');

insert into public.channel_scheduled_posts(id,channel_id,author_id,body,scheduled_at)
values ('83000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','ordinary scheduled post',now()+interval '1 hour');

insert into public.channel_wallpapers(channel_id,wallpaper_path,updated_by)
values ('20000000-0000-4000-8000-000000000002','user-a/personal/wallpaper.png','50000000-0000-4000-8000-000000000001');
insert into public.channel_wallpapers(channel_id,wallpaper_path,updated_by)
values ('20000000-0000-4000-8000-000000000007','user-a/channels/20000000-0000-4000-8000-000000000007/wallpaper.png','50000000-0000-4000-8000-000000000001');
alter table public.channel_reactions disable trigger rim_guard_e2e_channel_plaintext_reactions;
insert into public.channel_reactions(post_id,user_id,emoji)
values ('80000000-0000-4000-8000-000000000008','50000000-0000-4000-8000-000000000001','👍');
alter table public.channel_reactions enable trigger rim_guard_e2e_channel_plaintext_reactions;


do $channel_writes$
declare
  rejected boolean;
begin
  rejected := false;
  begin
    insert into public.channel_posts(id,channel_id,author_id,body)
    values ('80000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','plaintext E2E post');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel accepted a plaintext post'; end if;

  rejected := false;
  begin
    insert into public.channel_posts(id,channel_id,author_id,body,image_path,encryption_version,encrypted_payload)
    values ('80000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','', 'user-a/personal/existing.png',1,'{"ciphertext":"opaque"}');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel post accepted a pre-existing plaintext media path'; end if;

  rejected := false;
  begin
    update public.channel_posts set image_path='user-a/personal/existing.png'
    where id='80000000-0000-4000-8000-000000000002';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel post image_path update was not rejected'; end if;

  rejected := false;
  begin
    update public.channel_posts set channel_id='20000000-0000-4000-8000-000000000002'
    where id='80000000-0000-4000-8000-000000000002';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'moving an E2E post to a plaintext channel was not rejected'; end if;

  rejected := false;
  begin
    insert into public.channel_posts(id,channel_id,author_id,body)
    values ('80000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000001','pending post');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'pending E2E channel accepted a plaintext post'; end if;

  rejected := false;
  begin
    insert into public.channel_posts(id,channel_id,author_id,body)
    values ('80000000-0000-4000-8000-000000000006','20000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000001','unknown mode post');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'unknown channel E2E mode accepted a plaintext post'; end if;

  rejected := false;
  begin
    insert into public.channel_posts(id,channel_id,author_id,body)
    values ('80000000-0000-4000-8000-000000000007','20000000-0000-4000-8000-000000000005','50000000-0000-4000-8000-000000000001','public E2E post');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'public channel accepted E2E plaintext content'; end if;

  rejected := false;
  begin
    insert into public.channel_polls(id,channel_id,question,options,created_by)
    values ('81000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','E2E poll',array['a','b'],'50000000-0000-4000-8000-000000000001');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel accepted a plaintext poll'; end if;

  -- Seed a legacy E2E poll as the table owner to verify the vote trigger itself.
  alter table public.channel_polls disable trigger rim_guard_e2e_channel_plaintext_polls;
  insert into public.channel_polls(id,channel_id,question,options,created_by)
  values ('81000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','legacy poll',array['a','b'],'50000000-0000-4000-8000-000000000001');
  alter table public.channel_polls enable trigger rim_guard_e2e_channel_plaintext_polls;

  rejected := false;
  begin
    insert into public.channel_poll_votes(poll_id,user_id,option_index)
    values ('81000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000002',0);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel accepted a plaintext poll vote'; end if;

  rejected := false;
  begin
    insert into public.channel_reactions(post_id,user_id,emoji)
    values ('80000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','👍');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel accepted a plaintext reaction'; end if;

  rejected := false;
  begin
    insert into public.channel_post_comments(id,post_id,channel_id,author_id,body)
    values ('82000000-0000-4000-8000-000000000002','80000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','plaintext comment');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel accepted a plaintext comment'; end if;

  rejected := false;
  begin
    insert into public.channel_scheduled_posts(id,channel_id,author_id,body,scheduled_at)
    values ('83000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','plaintext scheduled post',now()+interval '1 hour');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel accepted a plaintext scheduled post'; end if;

  rejected := false;
  begin
    insert into public.channel_wallpapers(channel_id,wallpaper_path,updated_by)
    values ('20000000-0000-4000-8000-000000000001','user-a/personal/wallpaper.png','50000000-0000-4000-8000-000000000002');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E channel accepted a plaintext wallpaper'; end if;
end
$channel_writes$;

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
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'rim_e2e_chat_files_conversation_member_read'
      and cmd = 'SELECT'
      and coalesce(qual, '') like '%conversation_members%'
      and coalesce(qual, '') like '%auth.uid%'
      and coalesce(qual, '') like '%e2e%'
  ) then
    raise exception 'E2E encrypted media member-read policy is missing or incomplete';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id || '/e2e/media-1.bin') is distinct from true then
    raise exception 'encrypted E2E blob upload should be allowed in the dedicated namespace';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id || '/e2e/media-1.png') is distinct from false then
    raise exception 'plaintext image extension bypassed the encrypted E2E namespace';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || pending_id || '/e2e/media-2.bin') is distinct from false then
    raise exception 'pending E2E scope must not accept encrypted media uploads';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/' || e2e_id || '/e2e/nested/media-1.bin') is distinct from false then
    raise exception 'nested E2E media path must fail closed';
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
    raise exception 'E2E channel wallpaper path bypassed Storage guard';
  end if;
  if private.rim_chat_media_upload_allowed(null) is distinct from false
     or private.rim_chat_media_upload_allowed('') is distinct from false then
    raise exception 'NULL Storage object name must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('user-a//image.png') is distinct from false then
    raise exception 'empty Storage path segment must fail closed';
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
  if private.rim_chat_media_upload_allowed('user-a/channels/' || e2e_channel || '/wallpaper.png') is distinct from false then
    raise exception 'E2E channel wallpaper path bypassed Storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/channels/20000000-0000-4000-8000-000000000007/wallpaper.png') is distinct from true then
    raise exception 'ordinary channel wallpaper path should remain available';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/channels/' || e2e_channel) is distinct from false then
    raise exception 'channel wallpaper folder without a filename must fail closed';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/channels/' || e2e_channel || '/wallpaper.png') is distinct from false then
    raise exception 'E2E channel wallpaper path bypassed Storage guard';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/channels/20000000-0000-4000-8000-000000000007/wallpaper.png') is distinct from true then
    raise exception 'ordinary channel wallpaper path should remain available';
  end if;
  if private.rim_chat_media_upload_allowed('user-a/channels/' || e2e_channel) is distinct from false then
    raise exception 'channel wallpaper folder without a filename must fail closed';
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
('40000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"secret-opaque"}'),
('40000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000007','50000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"activation-reaction-test"}');
insert into public.message_reactions(id,message_id,user_id,emoji)
values ('70000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','👍');
insert into public.message_reactions(id,message_id,user_id,emoji)
values ('70000000-0000-4000-8000-000000000007','40000000-0000-4000-8000-000000000007','50000000-0000-4000-8000-000000000001','🔥');

insert into public.chat_polls(id,conversation_id,creator_id,question,multiple_choice,anonymous)
values ('71000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','Ordinary poll?',false,false);
insert into public.chat_polls(id,conversation_id,creator_id,question,multiple_choice,anonymous)
values ('71000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000008','50000000-0000-4000-8000-000000000001','Activation poll?',false,false);
insert into public.chat_poll_options(id,poll_id,option_text,sort_order)
values ('72000000-0000-4000-8000-000000000001','71000000-0000-4000-8000-000000000001','Yes',1);
insert into public.chat_poll_votes(poll_id,option_id,user_id)
values ('71000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001');

alter table public.chat_polls disable trigger rim_guard_e2e_plaintext_chat_polls;
insert into public.chat_polls(id,conversation_id,creator_id,question,multiple_choice,anonymous)
values ('71000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','Legacy E2E poll?',false,false);
alter table public.chat_polls enable trigger rim_guard_e2e_plaintext_chat_polls;

alter table public.chat_poll_options disable trigger rim_guard_e2e_plaintext_chat_poll_options;
insert into public.chat_poll_options(id,poll_id,option_text,sort_order)
values ('72000000-0000-4000-8000-000000000002','71000000-0000-4000-8000-000000000002','Legacy option',1);
alter table public.chat_poll_options enable trigger rim_guard_e2e_plaintext_chat_poll_options;

do $message_reaction_and_poll_guard$
declare
  rejected boolean := false;
begin
  begin
    insert into public.message_reactions(id,message_id,user_id,emoji)
    values ('70000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','🔥');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E message accepted plaintext reaction'; end if;

  rejected := false;
  begin
    insert into public.chat_polls(id,conversation_id,creator_id,question,multiple_choice,anonymous)
    values ('71000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','E2E poll?',false,false);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E conversation accepted plaintext poll'; end if;

  rejected := false;
  begin
    insert into public.chat_poll_options(id,poll_id,option_text,sort_order)
    values ('72000000-0000-4000-8000-000000000003','71000000-0000-4000-8000-000000000002','Injected option',2);
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E poll accepted plaintext option'; end if;

  rejected := false;
  begin
    insert into public.chat_poll_votes(poll_id,option_id,user_id)
    values ('71000000-0000-4000-8000-000000000002','72000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'E2E poll accepted plaintext vote'; end if;
end
$message_reaction_and_poll_guard$;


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

-- A conversation member other than the uploader must be able to fetch
-- the opaque ciphertext, while a non-member must not see the object.
insert into storage.objects(bucket_id,name)
values ('chat-files','50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/e2e/media-1.bin');
select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000002',false);
set role authenticated;
do $member_media_read$
declare visible_count integer;
begin
  select count(*) into visible_count from storage.objects
   where name = '50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/e2e/media-1.bin';
  if visible_count <> 1 then raise exception 'conversation member cannot read encrypted E2E media'; end if;
end
$member_media_read$;
reset role;
select set_config('request.jwt.claim.sub','50000000-0000-4000-8000-000000000003',false);
set role authenticated;
do $nonmember_media_read$
declare visible_count integer;
begin
  select count(*) into visible_count from storage.objects
   where name = '50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/e2e/media-1.bin';
  if visible_count <> 0 then raise exception 'non-member can read encrypted E2E media'; end if;
end
$nonmember_media_read$;
reset role;

-- Simulate Supabase upsert's UPDATE path. Existing E2E objects must not be
-- overwritten, and a personal object must not be renamed into an E2E folder.
insert into storage.objects(bucket_id,name) values
('chat-files','50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/existing.png'),
('chat-files','50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/e2e/existing.bin'),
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

  update storage.objects
     set name = name || '.overwritten'
   where name = '50000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000002/e2e/existing.bin';
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'UPDATE policy allowed overwriting immutable encrypted E2E media';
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
     or has_function_privilege('authenticated','private.rim_guard_encrypted_message_write()','EXECUTE')
     or has_function_privilege('authenticated','private.rim_guard_e2e_channel_plaintext_write()','EXECUTE') then
    raise exception 'internal E2E media trigger function is exposed';
  end if;
end
$acl$;

do $channel_wallpaper_guard$
declare
  rejected boolean := false;
begin
  begin
    insert into public.channel_wallpapers(channel_id,wallpaper_path,updated_by)
    values ('20000000-0000-4000-8000-000000000001','user-a/personal/existing.png','50000000-0000-4000-8000-000000000001');
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'E2E channel accepted plaintext wallpaper metadata';
  end if;

  rejected := false;
  begin
    update public.channel_wallpapers
    set channel_id='20000000-0000-4000-8000-000000000001',
        wallpaper_path='user-a/personal/existing.png'
    where channel_id='20000000-0000-4000-8000-000000000007';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'channel wallpaper could be moved into E2E scope';
  end if;

  rejected := false;
  begin
    update public.channels set e2e_mode='required'
    where id='20000000-0000-4000-8000-000000000007';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'channel with an existing plaintext wallpaper activated E2E';
  end if;

  rejected := false;
  begin
    update public.channels set e2e_mode='required'
    where id='20000000-0000-4000-8000-000000000008';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'channel with existing plaintext reactions activated E2E';
  end if;
end
$channel_wallpaper_guard$;

do $channel_wallpaper_guard$
declare
  rejected boolean := false;
begin
  begin
    insert into public.channel_wallpapers(channel_id,wallpaper_path,updated_by)
    values ('20000000-0000-4000-8000-000000000001','user-a/personal/existing.png','50000000-0000-4000-8000-000000000001');
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'E2E channel accepted plaintext wallpaper metadata';
  end if;

  rejected := false;
  begin
    update public.channel_wallpapers
    set channel_id='20000000-0000-4000-8000-000000000001',
        wallpaper_path='user-a/personal/existing.png'
    where channel_id='20000000-0000-4000-8000-000000000007';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'channel wallpaper could be moved into E2E scope';
  end if;

  rejected := false;
  begin
    update public.channels set e2e_mode='required'
    where id='20000000-0000-4000-8000-000000000007';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'channel with an existing plaintext wallpaper activated E2E';
  end if;
end
$channel_wallpaper_guard$;

do $conversation_activation_guard$
declare
  rejected boolean := false;
begin
  begin
    update public.conversations set e2e_mode='required'
    where id='10000000-0000-4000-8000-000000000007';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'conversation with plaintext reaction activated E2E';
  end if;

  rejected := false;
  begin
    update public.conversations set e2e_mode='required'
    where id='10000000-0000-4000-8000-000000000008';
  exception when check_violation then rejected := true;
  end;
  if not rejected then
    raise exception 'conversation with plaintext poll activated E2E';
  end if;
end
$conversation_activation_guard$;

\echo 'E2E plaintext media guard integration assertions passed'
