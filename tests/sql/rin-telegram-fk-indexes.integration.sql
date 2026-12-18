\set ON_ERROR_STOP on

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE public.conversations (id uuid PRIMARY KEY);
CREATE TABLE public.chat_messages (id uuid PRIMARY KEY);
CREATE TABLE public.channels (id uuid PRIMARY KEY);
CREATE TABLE public.rim_rin_conversations (id uuid PRIMARY KEY);

CREATE TABLE public.rim_rin_bot_registry (
  id uuid PRIMARY KEY, bot_user_id uuid REFERENCES auth.users(id), owner_id uuid REFERENCES auth.users(id), username text
);
CREATE TABLE public.rim_rin_chat_audit (
  id uuid PRIMARY KEY, actor_user_id uuid REFERENCES auth.users(id),
  conversation_id uuid REFERENCES public.conversations(id), created_at timestamptz
);
CREATE TABLE public.rim_rin_installs (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  conversation_id uuid REFERENCES public.conversations(id)
);
CREATE TABLE public.rim_rin_messages (
  id uuid PRIMARY KEY, conversation_id uuid REFERENCES public.rim_rin_conversations(id),
  user_id uuid REFERENCES auth.users(id), created_at timestamptz
);
CREATE TABLE public.rim_rin_policy (
  id uuid PRIMARY KEY, updated_by uuid REFERENCES auth.users(id)
);
CREATE TABLE public.rim_rin_shared_context (
  id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users(id),
  conversation_id uuid REFERENCES public.conversations(id),
  message_id uuid REFERENCES public.chat_messages(id), message_created_at timestamptz
);
CREATE TABLE public.rim_rin_trigger_jobs (
  message_id uuid PRIMARY KEY REFERENCES public.chat_messages(id),
  actor_user_id uuid REFERENCES auth.users(id),
  conversation_id uuid REFERENCES public.conversations(id),
  status text, lease_expires_at timestamptz
);
CREATE TABLE public.rim_rin_worker_tokens (
  token_hash text PRIMARY KEY, user_id uuid REFERENCES auth.users(id), expires_at timestamptz
);
CREATE TABLE public.rim_telegram_channel_bridges (
  id uuid PRIMARY KEY, owner_id uuid REFERENCES auth.users(id),
  rim_channel_id uuid REFERENCES public.channels(id), telegram_chat_id text,
  is_active boolean, created_at timestamptz
);
CREATE TABLE public.rim_telegram_notification_outbox (
  id uuid PRIMARY KEY, message_id uuid REFERENCES public.chat_messages(id),
  user_id uuid REFERENCES auth.users(id), status text,
  next_attempt_at timestamptz, created_at timestamptz, claimed_at timestamptz
);
CREATE TABLE public.rim_telegram_user_links (
  telegram_user_id text PRIMARY KEY, user_id uuid UNIQUE REFERENCES auth.users(id),
  selected_conversation_id uuid REFERENCES public.conversations(id), is_active boolean
);

\ir ../../supabase/archive/unapplied/20261218103000_rim_rin_telegram_fk_indexes.sql
\ir ../../supabase/archive/unapplied/20261218103000_rim_rin_telegram_fk_indexes.sql

DO $indexes$
DECLARE v_missing text[];
BEGIN
  SELECT array_agg(expected.name ORDER BY expected.name)
  INTO v_missing
  FROM (VALUES
    ('rim_rin_bot_registry_owner_idx'),
    ('rim_rin_chat_audit_actor_idx'),
    ('rim_rin_installs_conversation_idx'),
    ('rim_rin_messages_user_idx'),
    ('rim_rin_policy_updated_by_idx'),
    ('rim_rin_shared_context_conversation_idx'),
    ('rim_rin_shared_context_message_idx'),
    ('rim_rin_trigger_jobs_actor_idx'),
    ('rim_rin_trigger_jobs_conversation_idx'),
    ('rim_rin_worker_tokens_user_idx'),
    ('rim_telegram_channel_bridges_channel_idx'),
    ('rim_telegram_notification_outbox_user_idx'),
    ('rim_telegram_user_links_selected_conversation_idx')
  ) AS expected(name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_class i JOIN pg_index x ON x.indexrelid = i.oid
    WHERE i.relname = expected.name AND x.indisvalid AND x.indisready
  );
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'missing or invalid RIN/Telegram indexes: %', v_missing; END IF;
END
$indexes$;
