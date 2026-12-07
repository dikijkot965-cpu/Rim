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

create table public.message_reactions (
  id uuid primary key,
  message_id uuid not null,
  user_id uuid not null,
  emoji text not null
);
create table public.chat_polls (
  id uuid primary key,
  conversation_id uuid not null
);
create table public.chat_poll_options (
  id uuid primary key,
  poll_id uuid not null
);
create table public.chat_poll_votes (
  poll_id uuid not null,
  option_id uuid not null,
  user_id uuid not null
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
create table public.channel_polls (
  id uuid primary key,
  channel_id uuid not null,
  question text not null
);
create table public.channel_poll_votes (
  poll_id uuid not null,
  user_id uuid not null
);
create table public.channel_reactions (
  post_id uuid not null,
  user_id uuid not null
);
create table public.channel_post_comments (
  id uuid primary key,
  post_id uuid not null,
  channel_id uuid not null,
  body text not null
);
create table public.channel_scheduled_posts (
  id uuid primary key,
  channel_id uuid not null,
  body text not null
);

insert into public.conversations(id,e2e_mode)
values ('91000000-0000-4000-8000-000000000001','required');
insert into public.chat_messages(id,conversation_id,body,sticker_id)
values (
  '92000000-0000-4000-8000-000000000001',
  '91000000-0000-4000-8000-000000000001',
  'legacy required plaintext',
  'legacy-sticker'
);

insert into public.message_reactions(id,message_id,user_id,emoji)
values ('92500000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','95000000-0000-4000-8000-000000000001','🔥');
insert into public.chat_polls(id,conversation_id)
values ('92600000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001');
insert into public.chat_poll_options(id,poll_id)
values ('92700000-0000-4000-8000-000000000001','92600000-0000-4000-8000-000000000001');
insert into public.chat_poll_votes(poll_id,option_id,user_id)
values ('92600000-0000-4000-8000-000000000001','92700000-0000-4000-8000-000000000001','95000000-0000-4000-8000-000000000001');

insert into public.channels(id,e2e_mode)
values ('93000000-0000-4000-8000-000000000001','required');
insert into public.channel_posts(id,channel_id,body,encryption_version,encrypted_payload,image_path)
values ('94000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','',1,'{"ciphertext":"opaque"}',null);
insert into public.channel_polls(id,channel_id,question)
values ('95000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','legacy poll');
insert into public.channel_poll_votes(poll_id,user_id)
values ('95000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-000000000001');
insert into public.channel_reactions(post_id,user_id)
values ('94000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-000000000001');
insert into public.channel_post_comments(id,post_id,channel_id,body)
values ('97000000-0000-4000-8000-000000000001','94000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','legacy comment');
insert into public.channel_scheduled_posts(id,channel_id,body)
values ('98000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','legacy scheduled post');

\echo 'The next migration include must fail with invalid_required_messages=1'
\i supabase/archive/unapplied/20261207040000_rim_e2e_plaintext_media_guard.sql
\echo 'ERROR: migration preflight unexpectedly allowed invalid required-scope plaintext'
\quit 1
