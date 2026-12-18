\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $uid$ SELECT '00000000-0000-0000-0000-000000000003'::uuid $uid$;

CREATE OR REPLACE FUNCTION private.rim_zladen_is_command(p_body text)
RETURNS boolean LANGUAGE sql IMMUTABLE
AS $fn$ SELECT true $fn$;

CREATE OR REPLACE FUNCTION private.rim_zladen_command_token(p_body text)
RETURNS text LANGUAGE sql IMMUTABLE
AS $fn$ SELECT '/menu'::text $fn$;

CREATE OR REPLACE FUNCTION private.rim_zladen_command_rest(p_body text)
RETURNS text LANGUAGE sql IMMUTABLE
AS $fn$ SELECT ''::text $fn$;

CREATE TABLE public.rim_system_bot_registry (
  bot_key text PRIMARY KEY, bot_user_id uuid, owner_id uuid, username text NOT NULL,
  display_name text NOT NULL, avatar_path text, is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.conversations (
  id uuid PRIMARY KEY, type text NOT NULL, title text, direct_key text,
  created_at timestamptz NOT NULL DEFAULT now(), avatar_path text, last_message_at timestamptz,
  created_by uuid, description text NOT NULL DEFAULT '', is_private boolean NOT NULL DEFAULT false,
  invite_code text, e2e_mode text NOT NULL DEFAULT 'off', e2e_epoch bigint NOT NULL DEFAULT 0,
  e2e_protocol text, is_secret boolean NOT NULL DEFAULT false
);

CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id,user_id)
);

CREATE TABLE public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL, sender_id uuid NOT NULL,
  body text NOT NULL DEFAULT '', client_message_id text, reply_to_message_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(sender_id,client_message_id)
);

CREATE TABLE public.rim_system_bot_installs (
  user_id uuid NOT NULL, bot_key text NOT NULL, state text NOT NULL DEFAULT 'active',
  PRIMARY KEY(user_id,bot_key)
);

CREATE TABLE public.rim_zladen_chat_member_stats (
  conversation_id uuid NOT NULL, user_id uuid NOT NULL, message_count bigint NOT NULL DEFAULT 0,
  first_message_at timestamptz NOT NULL DEFAULT now(), last_message_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(conversation_id,user_id)
);

CREATE TABLE public.rim_zladen_filter_settings (
  conversation_id uuid PRIMARY KEY, links_enabled boolean NOT NULL DEFAULT false,
  blocked_terms text[] NOT NULL DEFAULT '{}', updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rim_zladen_clans (
  id uuid PRIMARY KEY, slug text NOT NULL, name text NOT NULL, description text NOT NULL DEFAULT '',
  owner_id uuid NOT NULL, emblem text NOT NULL DEFAULT '', is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rim_zladen_clan_invites (
  id uuid PRIMARY KEY, clan_id uuid NOT NULL, code_hash text NOT NULL, created_by uuid NOT NULL,
  uses integer NOT NULL DEFAULT 0, max_uses integer NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rim_zladen_polls (
  id uuid PRIMARY KEY, conversation_id uuid NOT NULL, creator_id uuid NOT NULL,
  question text NOT NULL, options jsonb NOT NULL DEFAULT '[]', is_anonymous boolean NOT NULL DEFAULT false,
  is_closed boolean NOT NULL DEFAULT false, closes_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rim_zladen_market_listings (
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, item_key text NOT NULL, quantity integer NOT NULL DEFAULT 1,
  unit_price bigint NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rim_zladen_quiz_questions (
  id bigint PRIMARY KEY, question text NOT NULL, options jsonb NOT NULL DEFAULT '[]',
  correct_option smallint NOT NULL DEFAULT 0, explanation text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true
);

\ir ../../supabase/migrations/20261218153228_rim_zladen_e2e_scope_hardening.sql
\ir ../../supabase/migrations/20261218154535_rim_zladen_member_stats_install_scope.sql
\ir ../../supabase/archive/unapplied/20261218170000_rim_zladen_activity_stats_legacy_cleanup.sql

CREATE TRIGGER z01_zladen_before_controls
BEFORE INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_before_message_controls();
CREATE TRIGGER z02_zladen_filter_commands
BEFORE INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_filter_commands();
CREATE TRIGGER z03_zladen_filter_content
BEFORE INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_filter_content();

CREATE TRIGGER z11_zladen_clan_commands
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_clan_commands();
CREATE TRIGGER z12_zladen_command_controls
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_command_controls();
CREATE TRIGGER z13_zladen_extended_message
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_extended_message();
CREATE TRIGGER z14_zladen_games_economy
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_games_economy_triggers();
CREATE TRIGGER z15_zladen_menu
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_menu_message();
CREATE TRIGGER z16_zladen_message
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_message();
CREATE TRIGGER z17_zladen_social_games
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_social_games();
CREATE TRIGGER z18_zladen_track_stats
AFTER INSERT ON public.chat_messages FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_track_member_message();

CREATE TRIGGER z21_zladen_bot_arrival
AFTER INSERT ON public.conversation_members FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_group_bot_arrival();
CREATE TRIGGER z22_zladen_group_welcome
AFTER INSERT ON public.conversation_members FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_group_welcome();
CREATE TRIGGER z23_zladen_member_join
AFTER INSERT ON public.conversation_members FOR EACH ROW
EXECUTE FUNCTION private.rim_zladen_handle_member_join_triggers();

INSERT INTO public.rim_system_bot_registry(bot_key,bot_user_id,username,display_name,is_active)
VALUES ('zladen','00000000-0000-0000-0000-000000000002','zladen_bot','Злыдя',true);

INSERT INTO public.conversations(id,type,created_by,description,is_private,e2e_mode,is_secret)
VALUES
 ('00000000-0000-0000-0000-000000000101','group','00000000-0000-0000-0000-000000000003','pending scope',false,'pending',false),
 ('00000000-0000-0000-0000-000000000102','group','00000000-0000-0000-0000-000000000003','required scope',false,'required',false),
 ('00000000-0000-0000-0000-000000000103','group','00000000-0000-0000-0000-000000000003','secret scope',false,'off',true);

INSERT INTO public.conversation_members(conversation_id,user_id,role)
SELECT c.id,'00000000-0000-0000-0000-000000000002','member'
FROM public.conversations c;
INSERT INTO public.conversation_members(conversation_id,user_id,role)
SELECT c.id,'00000000-0000-0000-0000-000000000003','owner'
FROM public.conversations c;

INSERT INTO public.chat_messages(conversation_id,sender_id,body,client_message_id)
SELECT id,'00000000-0000-0000-0000-000000000003','меню','privacy-check-'||id::text
FROM public.conversations;

DO $assert_no_bot_processing$
DECLARE
  v_bot uuid := '00000000-0000-0000-0000-000000000002';
  v_count integer;
  v_conversation uuid;
BEGIN
  SELECT count(*) INTO v_count FROM public.chat_messages WHERE sender_id=v_bot;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Zlydia emitted messages inside a protected scope'; END IF;

  SELECT count(*) INTO v_count FROM public.rim_zladen_chat_member_stats;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Zlydia tracked activity inside a protected scope'; END IF;

  FOR v_conversation IN SELECT id FROM public.conversations LOOP
    BEGIN
      PERFORM public.rim_zladen_get_group_analytics(v_conversation);
      RAISE EXCEPTION 'Zlydia analytics unexpectedly accepted a protected scope';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END LOOP;
END
$assert_no_bot_processing$;

DO $scope_predicate$
BEGIN
  IF private.rim_zladen_scope_is_excluded('off',false) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'ordinary non-secret scope must remain available';
  END IF;
  IF private.rim_zladen_scope_is_excluded('pending',false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'pending E2E scope must be excluded';
  END IF;
  IF private.rim_zladen_scope_is_excluded('required',false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'required E2E scope must be excluded';
  END IF;
  IF private.rim_zladen_scope_is_excluded('off',true) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'secret scope must be excluded';
  END IF;
  IF private.rim_zladen_scope_is_excluded(NULL,NULL) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'legacy null values must preserve compatibility';
  END IF;
END
$scope_predicate$;

DO $acl$
BEGIN
  IF has_function_privilege('anon','private.rim_zladen_scope_is_excluded(text,boolean)','execute')
     OR has_function_privilege('authenticated','private.rim_zladen_scope_is_excluded(text,boolean)','execute') THEN
    RAISE EXCEPTION 'API roles must not invoke the private guard directly';
  END IF;
  IF NOT has_function_privilege('postgres','private.rim_zladen_scope_is_excluded(text,boolean)','execute') THEN
    RAISE EXCEPTION 'trigger owner must retain execute permission';
  END IF;
END
$acl$;

SELECT 'Zlydia full E2E scope migration replay passed.' AS result;

DO $dispatcher_contract$
DECLARE
  v_name text;
  v_definition text;
  v_dispatchers text[] := ARRAY[
    'rim_zladen_before_message_controls',
    'rim_zladen_filter_commands',
    'rim_zladen_filter_content',
    'rim_zladen_group_bot_arrival',
    'rim_zladen_group_welcome',
    'rim_zladen_handle_clan_commands',
    'rim_zladen_handle_command_controls',
    'rim_zladen_handle_extended_message',
    'rim_zladen_handle_games_economy_triggers',
    'rim_zladen_handle_member_join_triggers',
    'rim_zladen_handle_menu_message',
    'rim_zladen_handle_message',
    'rim_zladen_handle_social_games',
    'rim_zladen_track_member_message'
  ];
BEGIN
  FOREACH v_name IN ARRAY v_dispatchers LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_definition
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='private' AND p.proname=v_name
      AND p.prorettype='pg_catalog.trigger'::regtype;
    IF v_definition IS NULL OR position('rim_zladen_scope_is_excluded' in v_definition)=0 THEN
      RAISE EXCEPTION 'dispatcher % does not use the shared privacy guard', v_name;
    END IF;
  END LOOP;

  SELECT pg_get_functiondef('public.rim_zladen_get_group_analytics(uuid)'::regprocedure)
    INTO v_definition;
  IF position('rim_zladen_scope_is_excluded' in v_definition)=0 THEN
    RAISE EXCEPTION 'group analytics RPC does not use the shared privacy guard';
  END IF;
END
$dispatcher_contract$;

-- Positive/negative installation-scope regression. Only groups that contain the
-- active Zlydia system bot may accumulate its activity metadata.
INSERT INTO public.conversations(id,type,created_by,description,is_private,e2e_mode,is_secret)
VALUES
 ('00000000-0000-0000-0000-000000000104','group','00000000-0000-0000-0000-000000000003','ordinary group with Zlydia',false,'off',false),
 ('00000000-0000-0000-0000-000000000105','group','00000000-0000-0000-0000-000000000003','ordinary group without Zlydia',false,'off',false);

ALTER TABLE public.conversation_members DISABLE TRIGGER z21_zladen_bot_arrival;
ALTER TABLE public.conversation_members DISABLE TRIGGER z22_zladen_group_welcome;
ALTER TABLE public.conversation_members DISABLE TRIGGER z23_zladen_member_join;
INSERT INTO public.conversation_members(conversation_id,user_id,role)
VALUES
 ('00000000-0000-0000-0000-000000000104','00000000-0000-0000-0000-000000000002','member'),
 ('00000000-0000-0000-0000-000000000104','00000000-0000-0000-0000-000000000003','owner'),
 ('00000000-0000-0000-0000-000000000105','00000000-0000-0000-0000-000000000003','owner');
ALTER TABLE public.conversation_members ENABLE TRIGGER z21_zladen_bot_arrival;
ALTER TABLE public.conversation_members ENABLE TRIGGER z22_zladen_group_welcome;
ALTER TABLE public.conversation_members ENABLE TRIGGER z23_zladen_member_join;

-- Isolate the statistics trigger so this test does not execute unrelated bot commands.
ALTER TABLE public.chat_messages DISABLE TRIGGER z01_zladen_before_controls;
ALTER TABLE public.chat_messages DISABLE TRIGGER z02_zladen_filter_commands;
ALTER TABLE public.chat_messages DISABLE TRIGGER z03_zladen_filter_content;
ALTER TABLE public.chat_messages DISABLE TRIGGER z11_zladen_clan_commands;
ALTER TABLE public.chat_messages DISABLE TRIGGER z12_zladen_command_controls;
ALTER TABLE public.chat_messages DISABLE TRIGGER z13_zladen_extended_message;
ALTER TABLE public.chat_messages DISABLE TRIGGER z14_zladen_games_economy;
ALTER TABLE public.chat_messages DISABLE TRIGGER z15_zladen_menu;
ALTER TABLE public.chat_messages DISABLE TRIGGER z16_zladen_message;
ALTER TABLE public.chat_messages DISABLE TRIGGER z17_zladen_social_games;
INSERT INTO public.chat_messages(conversation_id,sender_id,body,client_message_id)
VALUES
 ('00000000-0000-0000-0000-000000000104','00000000-0000-0000-0000-000000000003','Обычное сообщение','ordinary-installed-scope-positive-path'),
 ('00000000-0000-0000-0000-000000000105','00000000-0000-0000-0000-000000000003','Обычное сообщение','ordinary-uninstalled-scope-negative-path');
ALTER TABLE public.chat_messages ENABLE TRIGGER z01_zladen_before_controls;
ALTER TABLE public.chat_messages ENABLE TRIGGER z02_zladen_filter_commands;
ALTER TABLE public.chat_messages ENABLE TRIGGER z03_zladen_filter_content;
ALTER TABLE public.chat_messages ENABLE TRIGGER z11_zladen_clan_commands;
ALTER TABLE public.chat_messages ENABLE TRIGGER z12_zladen_command_controls;
ALTER TABLE public.chat_messages ENABLE TRIGGER z13_zladen_extended_message;
ALTER TABLE public.chat_messages ENABLE TRIGGER z14_zladen_games_economy;
ALTER TABLE public.chat_messages ENABLE TRIGGER z15_zladen_menu;
ALTER TABLE public.chat_messages ENABLE TRIGGER z16_zladen_message;
ALTER TABLE public.chat_messages ENABLE TRIGGER z17_zladen_social_games;

DO $assert_ordinary_scope_installation$
DECLARE
  v_installed_count integer;
  v_installed_messages bigint;
  v_uninstalled_count integer;
BEGIN
  SELECT count(*), coalesce(max(message_count),0)
    INTO v_installed_count, v_installed_messages
    FROM public.rim_zladen_chat_member_stats
   WHERE conversation_id='00000000-0000-0000-0000-000000000104'
     AND user_id='00000000-0000-0000-0000-000000000003';

  SELECT count(*) INTO v_uninstalled_count
    FROM public.rim_zladen_chat_member_stats
   WHERE conversation_id='00000000-0000-0000-0000-000000000105';

  IF v_installed_count <> 1 OR v_installed_messages <> 1 THEN
    RAISE EXCEPTION 'installed ordinary group must retain activity counters (rows=%, messages=%)', v_installed_count, v_installed_messages;
  END IF;
  IF v_uninstalled_count <> 0 THEN
    RAISE EXCEPTION 'uninstalled group must not accumulate Zlydia activity metadata (rows=%)', v_uninstalled_count;
  END IF;
END
$assert_ordinary_scope_installation$;
