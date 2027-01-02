-- Minimal production-shaped fixture for SECURITY DEFINER NULL-input regressions.
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $uid$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;

CREATE TABLE public.friend_requests (
  id uuid PRIMARY KEY, sender_id uuid NOT NULL, receiver_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.user_friends (
  user_id uuid NOT NULL, friend_id uuid NOT NULL, PRIMARY KEY(user_id, friend_id)
);
CREATE TABLE public.channels (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, e2e_mode text NOT NULL DEFAULT 'off'
);
CREATE TABLE public.channel_members (
  channel_id uuid NOT NULL REFERENCES public.channels(id), user_id uuid NOT NULL,
  role text NOT NULL, PRIMARY KEY(channel_id, user_id)
);
CREATE TABLE public.channel_member_moderation (
  channel_id uuid NOT NULL, user_id uuid NOT NULL, action text NOT NULL,
  reason text NOT NULL DEFAULT '', expires_at timestamptz, created_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(channel_id, user_id)
);
CREATE TABLE public.channel_invite_links (
  id uuid PRIMARY KEY, channel_id uuid NOT NULL REFERENCES public.channels(id),
  invite_code text NOT NULL UNIQUE, revoked boolean NOT NULL DEFAULT false,
  expires_at timestamptz, max_uses integer, uses_count integer NOT NULL DEFAULT 0
);
CREATE TABLE public.app_user_roles (
  user_id uuid PRIMARY KEY, role text NOT NULL, permissions jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE public.rim_bots (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.rim_bot_runtime_state (
  bot_id uuid PRIMARY KEY, owner_id uuid NOT NULL, desired_state text NOT NULL,
  actual_state text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);

-- Existing signatures and ACLs are seeded before the migration. CREATE OR REPLACE
-- must preserve the authenticated grant and must not expose these RPCs to anon.
CREATE FUNCTION public.app_respond_friend_request(p_request_id uuid, p_action text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $$ BEGIN RETURN false; END $$;
CREATE FUNCTION public.rim_channel_moderate_member(p_channel_id uuid, p_user_id uuid, p_action text, p_reason text DEFAULT NULL, p_duration_hours integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.rim_admin_update_user_role(p_user_id uuid, p_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION public.rim_channel_set_member_role(p_channel_id uuid, p_user_id uuid, p_role text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$ BEGIN RETURN false; END $$;
CREATE FUNCTION public.rim_bot_request_runtime(p_bot_id uuid, p_desired_state text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'auth'
AS $$ BEGIN RETURN '{}'::jsonb; END $$;
CREATE FUNCTION public.rim_channel_join_invite(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$ BEGIN RETURN NULL; END $$;

REVOKE ALL ON FUNCTION public.app_respond_friend_request(uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rim_channel_moderate_member(uuid,uuid,text,text,integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rim_admin_update_user_role(uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rim_channel_set_member_role(uuid,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rim_bot_request_runtime(uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rim_channel_join_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_respond_friend_request(uuid,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rim_channel_moderate_member(uuid,uuid,text,text,integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rim_admin_update_user_role(uuid,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rim_channel_set_member_role(uuid,uuid,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rim_bot_request_runtime(uuid,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rim_channel_join_invite(text) TO authenticated, service_role;
