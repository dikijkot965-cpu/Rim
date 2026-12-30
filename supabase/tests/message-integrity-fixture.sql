CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION auth.role()
RETURNS text LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION auth.role() TO authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;

CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  name text NOT NULL
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Chat members can view images" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'chat-files');

CREATE TABLE public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  edited_at timestamptz,
  image_path text,
  sticker_id text,
  client_message_id text,
  forwarded_from_message_id uuid,
  forwarded_from_user_id uuid,
  forwarded_hide_sender boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX chat_messages_sender_client_message_id_uq
  ON public.chat_messages(sender_id, client_message_id) WHERE client_message_id IS NOT NULL;

CREATE TABLE public.chat_message_attachments (
  message_id uuid NOT NULL,
  storage_path text NOT NULL
);
CREATE TABLE public.conversations (
  id uuid PRIMARY KEY,
  created_by uuid NOT NULL,
  type text NOT NULL,
  is_private boolean NOT NULL,
  e2e_mode text NOT NULL DEFAULT 'off',
  e2e_epoch bigint NOT NULL DEFAULT 0,
  e2e_protocol text,
  is_secret boolean NOT NULL DEFAULT false
);
CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE public.channels (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  is_public boolean NOT NULL,
  e2e_mode text NOT NULL DEFAULT 'off',
  e2e_epoch bigint NOT NULL DEFAULT 0,
  e2e_protocol text
);
CREATE TABLE public.channel_members (
  channel_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);
CREATE TABLE public.rim_e2e_relay_devices (
  user_id uuid NOT NULL,
  status text NOT NULL,
  registered boolean NOT NULL,
  enabled boolean NOT NULL,
  protocol_profile text NOT NULL
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_message_attachments TO authenticated;
