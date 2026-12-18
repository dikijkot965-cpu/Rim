\set ON_ERROR_STOP on

CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE public.conversations (id uuid PRIMARY KEY);
CREATE TABLE public.rim_e2e_devices (id uuid PRIMARY KEY);

CREATE TABLE public.rim_e2e_diagnostics (
  id uuid PRIMARY KEY,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rim_e2e_diagnostics_recent_idx ON public.rim_e2e_diagnostics (created_at DESC);
CREATE INDEX rim_e2e_diagnostics_user_recent_idx ON public.rim_e2e_diagnostics (user_id, created_at DESC);

CREATE TABLE public.rim_e2e_key_change_events (
  id uuid PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES public.rim_e2e_devices(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE public.rim_e2e_relay_prekey_fetch_limits (
  requester_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_device_id smallint NOT NULL,
  bucket_started_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (requester_user_id, target_user_id, target_device_id, bucket_started_at)
);

CREATE TABLE public.rim_e2e_scope_key_packages (
  id uuid PRIMARY KEY,
  scope_type text NOT NULL,
  scope_id uuid NOT NULL,
  epoch bigint NOT NULL,
  sender_device_id uuid NOT NULL REFERENCES public.rim_e2e_devices(id) ON DELETE CASCADE,
  recipient_device_id uuid NOT NULL REFERENCES public.rim_e2e_devices(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX rim_e2e_scope_key_packages_scope_type_scope_id_epoch_sender_key
  ON public.rim_e2e_scope_key_packages (scope_type, scope_id, epoch, sender_device_id, recipient_device_id);
CREATE INDEX rim_e2e_scope_packages_recipient_idx
  ON public.rim_e2e_scope_key_packages (recipient_device_id, scope_type, scope_id, epoch DESC);

\ir ../../supabase/archive/unapplied/20261218101500_rim_e2e_fk_hot_path_indexes.sql
\ir ../../supabase/archive/unapplied/20261218101500_rim_e2e_fk_hot_path_indexes.sql

DO $indexes$
DECLARE v_missing text[];
BEGIN
  SELECT array_agg(expected.name ORDER BY expected.name)
  INTO v_missing
  FROM (VALUES
    ('rim_e2e_diagnostics_conversation_idx'),
    ('rim_e2e_key_change_events_device_idx'),
    ('rim_e2e_key_change_events_user_idx'),
    ('rim_e2e_relay_prekey_fetch_limits_target_user_idx'),
    ('rim_e2e_scope_packages_sender_idx')
  ) AS expected(name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_class i
    JOIN pg_index x ON x.indexrelid = i.oid
    WHERE i.relname = expected.name AND x.indisvalid AND x.indisready
  );
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'missing or invalid E2E indexes: %', v_missing; END IF;
END
$indexes$;
