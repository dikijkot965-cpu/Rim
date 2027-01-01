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
GRANT USAGE ON SCHEMA storage TO authenticated;
GRANT SELECT ON storage.objects TO authenticated;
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
  forwarded_hide_sender boolean NOT NULL DEFAULT false,
  encrypted_payload bytea,
  encryption_version integer,
  CONSTRAINT message_not_empty CHECK (
    NULLIF(BTRIM(body), '') IS NOT NULL
    OR image_path IS NOT NULL
    OR sticker_id IS NOT NULL
  )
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
  is_secret boolean NOT NULL DEFAULT false,
  e2e_mode text NOT NULL DEFAULT 'off',
  e2e_epoch bigint NOT NULL DEFAULT 0,
  e2e_protocol text
);
CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE OR REPLACE FUNCTION public.app_is_conversation_member(p_conversation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $app_is_conversation_member$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_members
    WHERE conversation_id = p_conversation_id AND user_id = auth.uid()
  )
$app_is_conversation_member$;
REVOKE ALL ON FUNCTION public.app_is_conversation_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_conversation_member(uuid) TO authenticated;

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

-- Seed E2E states before migration so recovery of impossible pending groups is tested.
INSERT INTO public.conversations (id, created_by, type, is_private, e2e_mode, e2e_epoch)
VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'group', true, 'pending', 1),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'group', true, 'off', 0),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'group', true, 'pending', 1),
  ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'group', true, 'pending', 1),
  ('10000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'group', true, 'pending', 1),
  ('10000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', 'group', true, 'pending', 1);
INSERT INTO public.conversation_members (conversation_id, user_id, role)
VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'member'),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'member'),
  ('10000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'owner'),
  ('10000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', 'owner');

INSERT INTO public.chat_messages (
  id, conversation_id, sender_id, body, client_message_id,
  encrypted_payload, encryption_version
) VALUES (
  '30000000-0000-4000-8000-000000000102',
  '10000000-0000-4000-8000-000000000006',
  '20000000-0000-4000-8000-000000000001',
  'encrypted payload', 'preserve-encrypted-group', decode('01', 'hex'), 1
);

INSERT INTO public.rim_e2e_relay_devices (user_id, status, registered, enabled, protocol_profile)
VALUES
  ('20000000-0000-4000-8000-000000000001', 'active', true, true, 'OPEN-E2EE-SP1'),
  ('20000000-0000-4000-8000-000000000002', 'active', true, true, 'OPEN-E2EE-SP1');

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_message_attachments TO authenticated;
