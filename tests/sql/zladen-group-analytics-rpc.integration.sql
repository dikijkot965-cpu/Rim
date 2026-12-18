\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;

CREATE TABLE public.conversations (id uuid PRIMARY KEY, type text NOT NULL, created_by uuid, e2e_mode text NOT NULL);
CREATE TABLE public.conversation_members (conversation_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL);
CREATE TABLE public.rim_system_bot_registry (bot_key text NOT NULL, bot_user_id uuid, is_active boolean NOT NULL);
CREATE TABLE public.rim_zladen_chat_member_stats (conversation_id uuid NOT NULL, user_id uuid NOT NULL, message_count bigint NOT NULL, last_message_at timestamptz NOT NULL);
CREATE TABLE public.profiles (id uuid PRIMARY KEY, username text NOT NULL, display_name text NOT NULL);
CREATE TABLE public.rim_zladen_warnings (conversation_id uuid NOT NULL, active boolean NOT NULL);
CREATE TABLE public.rim_zladen_mutes (conversation_id uuid NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE public.rim_zladen_bans (conversation_id uuid NOT NULL);
CREATE TABLE public.rim_zladen_audit (conversation_id uuid NOT NULL, action text NOT NULL, actor_id uuid, target_user_id uuid, created_at timestamptz NOT NULL);

\ir ../../supabase/migrations/20261218085334_rim_zladen_group_analytics_rpc.sql

INSERT INTO public.conversations (id, type, created_by, e2e_mode) VALUES
  ('10000000-0000-0000-0000-000000000001', 'group', '20000000-0000-0000-0000-000000000001', 'off'),
  ('10000000-0000-0000-0000-000000000002', 'group', '20000000-0000-0000-0000-000000000001', 'pending'),
  ('10000000-0000-0000-0000-000000000003', 'group', '20000000-0000-0000-0000-000000000001', 'required');
INSERT INTO public.conversation_members (conversation_id, user_id, role) VALUES
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'owner'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'admin'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'member'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000009', 'bot'),
  ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'owner'),
  ('10000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 'owner');
INSERT INTO public.rim_system_bot_registry (bot_key, bot_user_id, is_active) VALUES ('zladen', '20000000-0000-0000-0000-000000000009', true);
INSERT INTO public.profiles (id, username, display_name) VALUES
  ('20000000-0000-0000-0000-000000000001', 'owner', 'Group Owner'),
  ('20000000-0000-0000-0000-000000000002', 'admin', 'Group Admin'),
  ('20000000-0000-0000-0000-000000000003', 'member', 'Group Member'),
  ('20000000-0000-0000-0000-000000000009', 'zladen_bot', 'Zlydya');
INSERT INTO public.rim_zladen_chat_member_stats (conversation_id, user_id, message_count, last_message_at) VALUES
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 10, now() - interval '1 day'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 7, now() - interval '8 days'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 4, now() - interval '2 days'),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000009', 100, now() - interval '1 day');
INSERT INTO public.rim_zladen_warnings (conversation_id, active) VALUES
  ('10000000-0000-0000-0000-000000000001', true),
  ('10000000-0000-0000-0000-000000000001', true),
  ('10000000-0000-0000-0000-000000000001', false);
INSERT INTO public.rim_zladen_mutes (conversation_id, expires_at) VALUES
  ('10000000-0000-0000-0000-000000000001', now() + interval '1 day'),
  ('10000000-0000-0000-0000-000000000001', now() - interval '1 day');
INSERT INTO public.rim_zladen_bans (conversation_id) VALUES ('10000000-0000-0000-0000-000000000001');
INSERT INTO public.rim_zladen_audit (conversation_id, action, actor_id, target_user_id, created_at) VALUES
  ('10000000-0000-0000-0000-000000000001', 'ban', '20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', now() - interval '1 hour'),
  ('10000000-0000-0000-0000-000000000001', 'mute', '20000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000003', now());

DO $acl$
DECLARE v_definer boolean; v_config text;
BEGIN
  IF has_function_privilege('anon', 'public.rim_zladen_get_group_analytics(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'anon must not execute group analytics'; END IF;
  IF NOT has_function_privilege('authenticated', 'public.rim_zladen_get_group_analytics(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'authenticated must execute guarded analytics RPC'; END IF;
  SELECT prosecdef, coalesce(array_to_string(proconfig, ','), '') INTO v_definer, v_config
  FROM pg_proc WHERE oid = 'public.rim_zladen_get_group_analytics(uuid)'::regprocedure;
  IF NOT v_definer OR v_config NOT LIKE '%search_path=pg_catalog, public, private, auth%' THEN RAISE EXCEPTION 'analytics RPC must be SECURITY DEFINER with fixed search_path'; END IF;
END
$acl$;

SET ROLE authenticated;
DO $access$
DECLARE v_stats jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000001', false);
  v_stats := public.rim_zladen_get_group_analytics('10000000-0000-0000-0000-000000000001');
  IF v_stats->>'member_count' <> '3' THEN RAISE EXCEPTION 'bot must be excluded from member_count'; END IF;
  IF (v_stats->>'message_count')::bigint <> 21 THEN RAISE EXCEPTION 'bot messages must be excluded'; END IF;
  IF v_stats->>'active_members_7d' <> '2' THEN RAISE EXCEPTION 'active member window is incorrect'; END IF;
  IF v_stats->>'active_warnings' <> '2' THEN RAISE EXCEPTION 'inactive warnings must not be counted'; END IF;
  IF v_stats->>'active_mutes' <> '1' THEN RAISE EXCEPTION 'expired mutes must not be counted'; END IF;
  IF v_stats->>'active_bans' <> '1' THEN RAISE EXCEPTION 'ban count is incorrect'; END IF;
  IF v_stats->>'moderation_actions' <> '2' THEN RAISE EXCEPTION 'moderation action count is incorrect'; END IF;
  IF jsonb_array_length(v_stats->'top_members') <> 3 THEN RAISE EXCEPTION 'bot must not appear in top members'; END IF;
  IF v_stats->'top_members'->0->>'username' <> 'owner' THEN RAISE EXCEPTION 'top member ordering is incorrect'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000002', false);
  PERFORM public.rim_zladen_get_group_analytics('10000000-0000-0000-0000-000000000001');

  PERFORM set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000003', false);
  BEGIN
    PERFORM public.rim_zladen_get_group_analytics('10000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'ordinary group members must not read analytics';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000004', false);
  BEGIN
    PERFORM public.rim_zladen_get_group_analytics('10000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'non-members must not read analytics';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000001', false);
  BEGIN
    PERFORM public.rim_zladen_get_group_analytics('10000000-0000-0000-0000-000000000002');
    RAISE EXCEPTION 'pending E2E groups must not expose analytics';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.rim_zladen_get_group_analytics('10000000-0000-0000-0000-000000000003');
    RAISE EXCEPTION 'required E2E groups must not expose analytics';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', '', false);
  BEGIN
    PERFORM public.rim_zladen_get_group_analytics('10000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'anonymous context must not read analytics';
  EXCEPTION WHEN sqlstate '28000' THEN NULL;
  END;
END
$access$;
