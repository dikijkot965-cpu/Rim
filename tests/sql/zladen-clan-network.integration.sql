\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE public.rim_system_bot_registry (
  bot_key text PRIMARY KEY, bot_user_id uuid NOT NULL, username text NOT NULL, is_active boolean NOT NULL
);
CREATE TABLE public.rim_system_bot_installs (user_id uuid NOT NULL, bot_key text NOT NULL, state text NOT NULL);
CREATE TABLE public.conversations (
  id uuid PRIMARY KEY, type text NOT NULL, created_by uuid, title text,
  is_private boolean NOT NULL DEFAULT false, e2e_mode text NOT NULL DEFAULT 'off',
  is_secret boolean NOT NULL DEFAULT false, last_message_at timestamptz
);
CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL,
  PRIMARY KEY(conversation_id,user_id)
);
CREATE TABLE public.rim_zladen_clans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES auth.users(id),
  slug text NOT NULL UNIQUE, name text NOT NULL, description text NOT NULL DEFAULT '',
  emblem text NOT NULL DEFAULT '🏛️', is_public boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.rim_zladen_clan_members (
  clan_id uuid NOT NULL REFERENCES public.rim_zladen_clans(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  clan_role text NOT NULL DEFAULT 'member', joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(clan_id,user_id)
);
CREATE TABLE public.rim_zladen_clan_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id uuid NOT NULL REFERENCES public.rim_zladen_clans(id) ON DELETE CASCADE,
  code_hash text NOT NULL, created_by uuid NOT NULL REFERENCES auth.users(id),
  uses integer NOT NULL DEFAULT 0, max_uses integer NOT NULL DEFAULT 20,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL,
  sender_id uuid NOT NULL, body text NOT NULL, client_message_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(sender_id,client_message_id)
);

CREATE OR REPLACE FUNCTION private.rim_zladen_command_token(p_body text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE v_token text;
BEGIN
  v_token:=lower(split_part(btrim(coalesce(p_body,'')),' ',1));
  IF v_token ~ '^[/!.]' THEN RETURN v_token; END IF;
  RETURN CASE v_token WHEN 'клан' THEN '/clan' WHEN 'кланы' THEN '/clan' ELSE v_token END;
END $$;

CREATE OR REPLACE FUNCTION private.rim_zladen_command_rest(p_body text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,private AS $$
DECLARE v_rest text; v_sub text; v_tail text;
BEGIN
  v_rest:=btrim(substr(btrim(coalesce(p_body,'')),length(split_part(btrim(coalesce(p_body,'')),' ',1))+1));
  v_sub:=lower(split_part(v_rest,' ',1));
  v_tail:=btrim(substr(v_rest,length(split_part(v_rest,' ',1))+1));
  IF v_sub='создать' THEN v_sub:='create';
  ELSIF v_sub='вступить' THEN v_sub:='join';
  ELSIF v_sub='пригласить' THEN v_sub:='invite';
  ELSIF v_sub='выйти' THEN v_sub:='leave';
  ELSIF v_sub='информация' THEN v_sub:='info';
  ELSIF v_sub='доступ' THEN v_sub:='visibility';
  ELSIF v_sub='кик' THEN v_sub:='kick';
  ELSIF v_sub='назначить' THEN v_sub:='promote';
  ELSIF v_sub='удалить' THEN v_sub:='delete';
  END IF;
  RETURN v_sub || CASE WHEN v_tail<>'' THEN ' '||v_tail ELSE '' END;
END $$;

CREATE OR REPLACE FUNCTION private.rim_zladen_is_command(p_body text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,private AS $$
  SELECT private.rim_zladen_command_token(p_body) LIKE '/%'
$$;

\ir ../../supabase/archive/unapplied/20261218_zladen_group_networks.sql

INSERT INTO auth.users(id) VALUES
  ('20000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002'),
  ('20000000-0000-0000-0000-000000000003'),
  ('20000000-0000-0000-0000-000000000009');
INSERT INTO public.rim_system_bot_registry(bot_key,bot_user_id,username,is_active)
VALUES ('zladen','20000000-0000-0000-0000-000000000009','zladen_bot',true);
INSERT INTO public.conversations(id,type,created_by,title,is_private,e2e_mode,is_secret) VALUES
  ('30000000-0000-0000-0000-000000000001','group','20000000-0000-0000-0000-000000000001','Открытая группа',false,'off',false),
  ('30000000-0000-0000-0000-000000000002','group','20000000-0000-0000-0000-000000000001','Закрытая группа',true,'off',false),
  ('30000000-0000-0000-0000-000000000003','group','20000000-0000-0000-0000-000000000001','E2E группа',false,'required',false),
  ('30000000-0000-0000-0000-000000000004','group','20000000-0000-0000-0000-000000000001','Секретная группа',true,'required',true),
  ('30000000-0000-0000-0000-000000000005','group','20000000-0000-0000-0000-000000000001','Группа участника',false,'off',false);
INSERT INTO public.conversation_members(conversation_id,user_id,role) VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','owner'),
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000009','member'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','owner'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000009','member'),
  ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','owner'),
  ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000009','member'),
  ('30000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','owner'),
  ('30000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000009','member'),
  ('30000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000002','member'),
  ('30000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000009','member');

INSERT INTO public.rim_zladen_clans(id,owner_id,slug,name,description,is_public) VALUES
  ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','publicnet','Открытое сообщество','Публичная сеть',true),
  ('40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','privatenet','Закрытое сообщество','Частная сеть',false),
  ('40000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002','membernet','Сообщество участника','Проверка прав',true);
INSERT INTO public.rim_zladen_clan_members(clan_id,user_id,clan_role) VALUES
  ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','leader'),
  ('40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','leader'),
  ('40000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002','leader');

CREATE TRIGGER zladen_clan_network_test
AFTER INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION private.rim_zladen_handle_clan_commands();

INSERT INTO public.chat_messages(conversation_id,sender_id,body,client_message_id) VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','клан группа связать publicnet','u-link-public'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','клан группа связать publicnet','u-reject-private-public'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','клан группа связать privatenet','u-link-private'),
  ('30000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000002','клан группа связать membernet','u-reject-member'),
  ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','клан группа связать publicnet','u-e2e-reject'),
  ('30000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000001','клан группа связать privatenet','u-secret-reject');

DO $links$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.rim_zladen_clan_groups WHERE clan_id='40000000-0000-0000-0000-000000000001' AND conversation_id='30000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'public group was not linked to the public community';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rim_zladen_clan_groups WHERE clan_id='40000000-0000-0000-0000-000000000002' AND conversation_id='30000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'private group was not linked to the private community';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rim_zladen_clan_groups WHERE conversation_id IN ('30000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000005')) THEN
    RAISE EXCEPTION 'E2E, secret or non-admin group was linked';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rim_zladen_clan_groups WHERE clan_id='40000000-0000-0000-0000-000000000001' AND conversation_id='30000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'private group was linked into a public community';
  END IF;
END
$links$;

INSERT INTO public.chat_messages(conversation_id,sender_id,body,client_message_id) VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','клан каталог','u-catalog'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','клан группы privatenet','u-private-list-denied'),
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','клан группы publicnet','u-public-list');

DO $catalog$
DECLARE v_catalog text; v_public_list text; v_private_list text;
BEGIN
  SELECT body INTO v_catalog FROM public.chat_messages WHERE client_message_id='zladen-clan:'||(SELECT id::text FROM public.chat_messages WHERE client_message_id='u-catalog');
  SELECT body INTO v_private_list FROM public.chat_messages WHERE client_message_id='zladen-clan:'||(SELECT id::text FROM public.chat_messages WHERE client_message_id='u-private-list-denied');
  SELECT body INTO v_public_list FROM public.chat_messages WHERE client_message_id='zladen-clan:'||(SELECT id::text FROM public.chat_messages WHERE client_message_id='u-public-list');
  IF v_catalog IS NULL OR position('@publicnet' in v_catalog)=0 OR position('1 групп' in v_catalog)=0 OR position('@privatenet' in v_catalog)>0 THEN
    RAISE EXCEPTION 'public catalog does not show only the public community and linked group count: %',v_catalog;
  END IF;
  IF v_private_list IS NULL OR position('закрыт' in lower(v_private_list))=0 THEN
    RAISE EXCEPTION 'private community listing leaked to a non-member: %',v_private_list;
  END IF;
  IF v_public_list IS NULL OR position('Открытая группа' in v_public_list)=0 OR position('Закрытая группа' in v_public_list)>0 THEN
    RAISE EXCEPTION 'public group list exposed a private group or omitted the public group: %',v_public_list;
  END IF;
END
$catalog$;

INSERT INTO public.chat_messages(conversation_id,sender_id,body,client_message_id) VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','клан группа отвязать publicnet','u-unlink-public');

DO $unlink$
BEGIN
  IF EXISTS (SELECT 1 FROM public.rim_zladen_clan_groups WHERE clan_id='40000000-0000-0000-0000-000000000001' AND conversation_id='30000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'group unlink command did not remove the network association';
  END IF;
  IF (SELECT count(*) FROM public.conversation_members WHERE conversation_id='30000000-0000-0000-0000-000000000001') <> 2 THEN
    RAISE EXCEPTION 'linking/unlinking changed underlying group membership';
  END IF;
END
$unlink$;

INSERT INTO public.chat_messages(conversation_id,sender_id,body,client_message_id) VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','клан топ','u-russian-top'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','/clan top','u-legacy-top');

DO $top$
DECLARE v_russian text; v_legacy text;
BEGIN
  SELECT body INTO v_russian FROM public.chat_messages
  WHERE client_message_id='zladen-clan:'||(SELECT id::text FROM public.chat_messages WHERE client_message_id='u-russian-top');
  SELECT body INTO v_legacy FROM public.chat_messages
  WHERE client_message_id='zladen-clan:'||(SELECT id::text FROM public.chat_messages WHERE client_message_id='u-legacy-top');
  IF v_russian IS NULL OR position('Открытое сообщество' in v_russian)=0 THEN
    RAISE EXCEPTION 'Russian top command did not return the public community list: %',v_russian;
  END IF;
  IF v_legacy IS NULL OR position('Открытое сообщество' in v_legacy)=0 THEN
    RAISE EXCEPTION 'Legacy slash command no longer works: %',v_legacy;
  END IF;
END
$top$;

DO $acl$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.rim_zladen_clan_groups'::regclass) THEN
    RAISE EXCEPTION 'clan group links must have RLS enabled';
  END IF;
  IF has_table_privilege('anon','public.rim_zladen_clan_groups','select')
     OR has_table_privilege('authenticated','public.rim_zladen_clan_groups','select')
     OR has_table_privilege('authenticated','public.rim_zladen_clan_groups','insert') THEN
    RAISE EXCEPTION 'client roles must not access the clan group link table directly';
  END IF;
END
$acl$;

SELECT 'Russian clan commands, opt-in group linking, public catalog, private-network visibility, E2E boundary and ACL checks passed.' AS result;
