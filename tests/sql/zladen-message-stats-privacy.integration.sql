\set ON_ERROR_STOP on

CREATE SCHEMA IF NOT EXISTS private;
DO $roles$
BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END
$roles$;

DO $roles$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END
$roles$;

CREATE TABLE public.conversations (
  id uuid PRIMARY KEY,
  type text NOT NULL,
  e2e_mode text NOT NULL DEFAULT 'off',
  is_secret boolean NOT NULL DEFAULT false
);

CREATE TABLE public.rim_system_bot_registry (
  bot_key text PRIMARY KEY,
  bot_user_id uuid,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE public.chat_messages (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL,
  sender_id uuid,
  body text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rim_zladen_chat_member_stats (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  message_count bigint NOT NULL DEFAULT 0,
  first_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE OR REPLACE FUNCTION private.rim_zladen_scope_is_excluded(p_e2e_mode text, p_is_secret boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(p_e2e_mode, 'off') IN ('pending', 'required')
      OR coalesce(p_is_secret, false);
$$;

\echo 'Apply staged Zlydia message-statistics privacy fix'
\i supabase/archive/unapplied/20261218170000_rim_zladen_message_stats_install_scope.sql

-- Recreate the real production trigger binding from Iteration 138.
CREATE TRIGGER rim_zladen_track_message_stats
AFTER INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION private.rim_zladen_track_message_stats();

INSERT INTO public.rim_system_bot_registry(bot_key, bot_user_id, is_active)
VALUES ('zladen', '90000000-0000-4000-8000-000000000001', true);

INSERT INTO public.conversations(id, type, e2e_mode, is_secret) VALUES
  ('90000000-0000-4000-8000-000000000010', 'group', 'off', false),
  ('90000000-0000-4000-8000-000000000011', 'group', 'required', false),
  ('90000000-0000-4000-8000-000000000012', 'group', 'pending', false),
  ('90000000-0000-4000-8000-000000000013', 'group', 'off', true),
  ('90000000-0000-4000-8000-000000000014', 'direct', 'off', false),
  ('90000000-0000-4000-8000-000000000015', 'group', 'off', false);

-- Zlydia is installed only in the first five test scopes, not in group 015.
INSERT INTO public.conversation_members(conversation_id, user_id) VALUES
  ('90000000-0000-4000-8000-000000000010', '90000000-0000-4000-8000-000000000001'),
  ('90000000-0000-4000-8000-000000000011', '90000000-0000-4000-8000-000000000001'),
  ('90000000-0000-4000-8000-000000000012', '90000000-0000-4000-8000-000000000001'),
  ('90000000-0000-4000-8000-000000000013', '90000000-0000-4000-8000-000000000001'),
  ('90000000-0000-4000-8000-000000000014', '90000000-0000-4000-8000-000000000001');

-- Simulate legacy counters written before the installation/privacy boundary.
INSERT INTO public.rim_zladen_chat_member_stats(conversation_id,user_id,message_count) VALUES
  ('90000000-0000-4000-8000-000000000010', '90000000-0000-4000-8000-000000000001', 99),
  ('90000000-0000-4000-8000-000000000011', '92000000-0000-4000-8000-000000000001', 5),
  ('90000000-0000-4000-8000-000000000012', '92000000-0000-4000-8000-000000000001', 5),
  ('90000000-0000-4000-8000-000000000013', '92000000-0000-4000-8000-000000000001', 5),
  ('90000000-0000-4000-8000-000000000014', '92000000-0000-4000-8000-000000000001', 5),
  ('90000000-0000-4000-8000-000000000015', '92000000-0000-4000-8000-000000000001', 5);

\echo 'Apply staged Zlydia message-statistics privacy fix'
\i supabase/archive/unapplied/20261218170000_rim_zladen_message_stats_install_scope.sql

-- Recreate the real production trigger binding from Iteration 138.
CREATE TRIGGER rim_zladen_track_message_stats
AFTER INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION private.rim_zladen_track_message_stats();

-- Ordinary installed group: count metadata, but never store message content.
INSERT INTO public.chat_messages(id, conversation_id, sender_id, body, created_at) VALUES
  ('91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000010',
   '92000000-0000-4000-8000-000000000001', 'ordinary text', '2026-12-18 10:00:00+00'),
  ('91000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-000000000010',
   '92000000-0000-4000-8000-000000000001', 'second text', '2026-12-18 10:01:00+00'),
  ('91000000-0000-4000-8000-000000000003', '90000000-0000-4000-8000-000000000010',
   '92000000-0000-4000-8000-000000000002', 'another member', '2026-12-18 09:00:00+00');

-- E2E, pending, secret, direct and non-installed group messages must not count.
INSERT INTO public.chat_messages(id, conversation_id, sender_id, body) VALUES
  ('91000000-0000-4000-8000-000000000004', '90000000-0000-4000-8000-000000000011', '92000000-0000-4000-8000-000000000001', 'secret'),
  ('91000000-0000-4000-8000-000000000005', '90000000-0000-4000-8000-000000000012', '92000000-0000-4000-8000-000000000001', 'pending'),
  ('91000000-0000-4000-8000-000000000006', '90000000-0000-4000-8000-000000000013', '92000000-0000-4000-8000-000000000001', 'secret flag'),
  ('91000000-0000-4000-8000-000000000007', '90000000-0000-4000-8000-000000000014', '92000000-0000-4000-8000-000000000001', 'direct'),
  ('91000000-0000-4000-8000-000000000008', '90000000-0000-4000-8000-000000000015', '92000000-0000-4000-8000-000000000001', 'bot not installed'),
  ('91000000-0000-4000-8000-000000000009', '90000000-0000-4000-8000-000000000010', '90000000-0000-4000-8000-000000000001', 'bot own reply');

DO $assert_stats$
DECLARE
  v_count bigint;
  v_first timestamptz;
  v_last timestamptz;
BEGIN
  SELECT message_count, first_message_at, last_message_at
    INTO v_count, v_first, v_last
    FROM public.rim_zladen_chat_member_stats
   WHERE conversation_id = '90000000-0000-4000-8000-000000000010'
     AND user_id = '92000000-0000-4000-8000-000000000001';

  IF NOT FOUND OR v_count <> 2
     OR v_first <> '2026-12-18 10:00:00+00'::timestamptz
     OR v_last <> '2026-12-18 10:01:00+00'::timestamptz THEN
    RAISE EXCEPTION 'ordinary installed group counters are incorrect: %, %, %', v_count, v_first, v_last;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.rim_zladen_chat_member_stats
     WHERE conversation_id = '90000000-0000-4000-8000-000000000010'
       AND user_id = '92000000-0000-4000-8000-000000000002'
       AND message_count = 1
  ) THEN
    RAISE EXCEPTION 'second member statistics were not recorded';
  END IF;

  IF (SELECT count(*) FROM public.rim_zladen_chat_member_stats) <> 2 THEN
    RAISE EXCEPTION 'statistics were recorded for an E2E, secret, direct, non-installed scope or bot account';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.rim_zladen_chat_member_stats
     WHERE user_id = '90000000-0000-4000-8000-000000000001'
  ) THEN
    RAISE EXCEPTION 'bot-generated messages must not be included in member statistics';
  END IF;
END
$assert_stats$;

\echo 'Zlydia message-statistics privacy integration assertions passed'
