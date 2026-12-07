\set ON_ERROR_STOP on

create table public.conversations (
  id uuid primary key,
  e2e_mode text
);
create table public.channels (
  id uuid primary key,
  e2e_mode text
);
create table public.chat_messages (
  id uuid primary key,
  conversation_id uuid not null,
  body text not null default '',
  encryption_version smallint,
  encrypted_payload jsonb,
  image_path text,
  sticker_id text,
  topic_id uuid,
  reply_to_message_id uuid,
  forwarded_from_user_id uuid,
  forwarded_from_message_id uuid,
  forwarded_hide_sender boolean not null default false
);
create table public.chat_message_attachments (
  id uuid primary key,
  message_id uuid not null
);
create table public.chat_voice_messages (
  id uuid primary key,
  conversation_id uuid not null
);
create table public.channel_posts (
  id uuid primary key,
  channel_id uuid not null,
  body text not null default '',
  encryption_version smallint,
  encrypted_payload jsonb,
  image_path text
);
create table public.channel_wallpapers (
  channel_id uuid primary key,
  wallpaper_path text not null
);

insert into public.conversations(id,e2e_mode)
values ('91000000-0000-4000-8000-000000000001','pending');
insert into public.chat_messages(id,conversation_id,body,sticker_id)
values (
  '92000000-0000-4000-8000-000000000001',
  '91000000-0000-4000-8000-000000000001',
  'legacy pending plaintext',
  'legacy-sticker'
);

\echo 'The next migration include must fail with e2e_plaintext_media_preflight_failed'
\i supabase/archive/unapplied/20261207040000_rim_e2e_plaintext_media_guard.sql
\echo 'ERROR: migration preflight unexpectedly allowed legacy pending E2E data'
\quit 1
