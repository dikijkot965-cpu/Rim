\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $uid$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$uid$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;

CREATE TABLE public.conversations (
  id uuid PRIMARY KEY,
  type text NOT NULL,
  title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  is_private boolean NOT NULL DEFAULT true,
  is_secret boolean NOT NULL DEFAULT false,
  e2e_mode text NOT NULL DEFAULT 'off',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'member',
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE public.rim_zladen_bans (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE OR REPLACE FUNCTION public.is_conversation_member(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $member$
  SELECT EXISTS (
    SELECT 1
      FROM public.conversation_members AS member
     WHERE member.conversation_id = p_conversation_id
       AND member.user_id = auth.uid()
  )
$member$;
REVOKE ALL ON FUNCTION public.is_conversation_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_conversation_member(uuid) TO authenticated;

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.conversations TO authenticated;

INSERT INTO public.conversations(id,type,title,is_private,is_secret,e2e_mode,created_by) VALUES
  ('b1000000-0000-4000-8000-000000000001','group','Public group',false,false,'off','b2000000-0000-4000-8000-000000000099'),
  ('b1000000-0000-4000-8000-000000000002','group','Secret public-flagged',false,true,'off','b2000000-0000-4000-8000-000000000099'),
  ('b1000000-0000-4000-8000-000000000003','group','Pending E2E',false,false,'pending','b2000000-0000-4000-8000-000000000099'),
  ('b1000000-0000-4000-8000-000000000004','group','Required E2E',false,false,'required','b2000000-0000-4000-8000-000000000099'),
  ('b1000000-0000-4000-8000-000000000005','group','Private group',true,false,'off','b2000000-0000-4000-8000-000000000099'),
  ('b1000000-0000-4000-8000-000000000006','group','Secret group with existing member',true,true,'off','b2000000-0000-4000-8000-000000000099'),
  ('b1000000-0000-4000-8000-000000000007','group','Creator-owned secret group',true,true,'off','b2000000-0000-4000-8000-000000000001');
INSERT INTO public.conversation_members(conversation_id,user_id,role)
VALUES ('b1000000-0000-4000-8000-000000000006','b2000000-0000-4000-8000-000000000001','member');

\echo 'Apply production public group privacy migration'
\i ../../supabase/migrations/20261218193024_rim_public_group_secret_scope_guard.sql
\i ../../supabase/migrations/20261218194317_rim_public_group_directory_read_rpc.sql

DO $grants$
BEGIN
  IF has_function_privilege('anon','public.rim_group_join_public(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute public group join RPC';
  END IF;
  IF NOT has_function_privilege('authenticated','public.rim_group_join_public(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must execute public group join RPC';
  END IF;
  IF has_function_privilege('anon','public.rim_group_directory_list(text,integer,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute public group directory RPC';
  END IF;
  IF NOT has_function_privilege('authenticated','public.rim_group_directory_list(text,integer,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must execute public group directory RPC';
  END IF;
END
$grants$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b2000000-0000-4000-8000-000000000001',false);

DO $visibility$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id='b1000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'ordinary public group must be discoverable';
  END IF;
  IF EXISTS (SELECT 1 FROM public.conversations WHERE id='b1000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'secret group must not be publicly discoverable';
  END IF;
  IF EXISTS (SELECT 1 FROM public.conversations WHERE id IN (
    'b1000000-0000-4000-8000-000000000003',
    'b1000000-0000-4000-8000-000000000004'
  )) THEN
    RAISE EXCEPTION 'pending/required E2E groups must not be publicly discoverable';
  END IF;
  IF EXISTS (SELECT 1 FROM public.conversations WHERE id='b1000000-0000-4000-8000-000000000005') THEN
    RAISE EXCEPTION 'private group must not be publicly discoverable';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id='b1000000-0000-4000-8000-000000000006') THEN
    RAISE EXCEPTION 'existing member must retain access to their secret group';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id='b1000000-0000-4000-8000-000000000007') THEN
    RAISE EXCEPTION 'creator must retain access to their own secret group';
  END IF;
END
$visibility$;

RESET ROLE;
REVOKE SELECT ON public.conversations FROM authenticated;
SET ROLE authenticated;

DO $joins$
DECLARE
  rejected boolean := false;
BEGIN
  IF has_table_privilege(current_user, 'public.conversations', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated must not receive direct SELECT on conversations for the catalogue';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.rim_group_directory_list(NULL, 100, 0)
     WHERE id='b1000000-0000-4000-8000-000000000001' AND is_member=false
  ) THEN
    RAISE EXCEPTION 'least-privilege directory RPC must return the public group projection';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.rim_group_directory_list(NULL, 100, 0)
     WHERE id IN ('b1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000003','b1000000-0000-4000-8000-000000000004')
  ) THEN
    RAISE EXCEPTION 'directory RPC must exclude secret and E2E-protected groups';
  END IF;

  PERFORM public.rim_group_join_public('b1000000-0000-4000-8000-000000000001');
  IF NOT EXISTS (
    SELECT 1 FROM public.rim_group_directory_list(NULL, 100, 0)
     WHERE id='b1000000-0000-4000-8000-000000000001' AND is_member=true
  ) THEN
    RAISE EXCEPTION 'directory RPC must reflect the caller membership bit after join';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.conversation_members
     WHERE conversation_id='b1000000-0000-4000-8000-000000000001'
       AND user_id='b2000000-0000-4000-8000-000000000001'
  ) THEN
    RAISE EXCEPTION 'authenticated user must be added to ordinary public group';
  END IF;

  BEGIN
    PERFORM public.rim_group_join_public('b1000000-0000-4000-8000-000000000002');
  EXCEPTION WHEN raise_exception THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'secret group join must be rejected'; END IF;

  rejected := false;
  BEGIN
    PERFORM public.rim_group_join_public('b1000000-0000-4000-8000-000000000003');
  EXCEPTION WHEN raise_exception THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'pending E2E group join must be rejected'; END IF;

  rejected := false;
  BEGIN
    PERFORM public.rim_group_join_public('b1000000-0000-4000-8000-000000000004');
  EXCEPTION WHEN raise_exception THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'required E2E group join must be rejected'; END IF;
END
$joins$;

RESET ROLE;
\echo 'Public group privacy and join integration assertions passed'
