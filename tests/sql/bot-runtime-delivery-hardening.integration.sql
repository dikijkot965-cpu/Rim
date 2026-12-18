\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE public.rim_bots (
  id uuid PRIMARY KEY,
  bot_user_id uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.rim_bot_updates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bot_id uuid NOT NULL REFERENCES public.rim_bots(id),
  update_type text NOT NULL DEFAULT 'message',
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz
);
CREATE TABLE public.conversations (
  id uuid PRIMARY KEY,
  e2e_mode text NOT NULL DEFAULT 'off',
  is_secret boolean NOT NULL DEFAULT false,
  last_message_at timestamptz
);
CREATE TABLE public.conversation_members (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY(conversation_id,user_id)
);
CREATE TABLE public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL,
  client_message_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(sender_id,client_message_id)
);
GRANT ALL ON public.rim_bots, public.rim_bot_updates, public.conversations, public.conversation_members, public.chat_messages TO service_role;

\ir ../../supabase/migrations/20261218113046_rim_bot_runtime_delivery_hardening.sql

INSERT INTO public.rim_bots(id,bot_user_id,is_active) VALUES
  ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',true);
INSERT INTO public.conversations(id,e2e_mode,is_secret) VALUES
  ('30000000-0000-0000-0000-000000000001','off',false),
  ('30000000-0000-0000-0000-000000000002','required',false),
  ('30000000-0000-0000-0000-000000000003','off',true);
INSERT INTO public.conversation_members(conversation_id,user_id) VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001');

CREATE TRIGGER rim_capture_bot_message_test
AFTER INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION private.rim_capture_bot_message();

DO $acl$
BEGIN
  IF has_function_privilege('anon','public.rim_bot_claim_updates(uuid,text,integer)','EXECUTE') THEN RAISE EXCEPTION 'anon can claim bot updates'; END IF;
  IF has_function_privilege('authenticated','public.rim_bot_claim_updates(uuid,text,integer)','EXECUTE') THEN RAISE EXCEPTION 'authenticated can claim bot updates'; END IF;
  IF NOT has_function_privilege('service_role','public.rim_bot_claim_updates(uuid,text,integer)','EXECUTE') THEN RAISE EXCEPTION 'service_role cannot claim bot updates'; END IF;
  IF has_function_privilege('authenticated','public.rim_bot_finish_update(uuid,bigint,text,boolean,text)','EXECUTE') THEN RAISE EXCEPTION 'authenticated can finish bot updates'; END IF;
  IF has_function_privilege('anon','public.rim_bot_send_message(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'anon can send as a bot'; END IF;
  IF has_function_privilege('authenticated','public.rim_bot_send_message(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'authenticated can send as a bot'; END IF;
END
$acl$;

INSERT INTO public.rim_bot_updates(bot_id,payload) VALUES
  ('10000000-0000-0000-0000-000000000001','{"update_id":1,"message":{"text":"retry-me"}}'),
  ('10000000-0000-0000-0000-000000000001','{"update_id":2,"message":{"text":"success"}}');

SET ROLE service_role;
DO $queue$
DECLARE
  v_id bigint;
  v_attempt integer;
  v_count integer;
  v_result text;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.rim_bot_claim_updates('10000000-0000-0000-0000-000000000001','worker-a',10);
  IF v_count <> 2 THEN RAISE EXCEPTION 'expected two initial claims, got %',v_count; END IF;

  SELECT update_id,attempt_count INTO v_id,v_attempt
  FROM public.rim_bot_claim_updates('10000000-0000-0000-0000-000000000001','worker-a',10)
  LIMIT 1;
  IF v_id IS NOT NULL THEN RAISE EXCEPTION 'worker claimed already leased rows twice'; END IF;

  SELECT id INTO v_id FROM public.rim_bot_updates WHERE payload->>'update_id'='1';
  v_result := public.rim_bot_finish_update('10000000-0000-0000-0000-000000000001',v_id,'worker-a',false,'temporary failure');
  IF v_result <> 'retry_scheduled' THEN RAISE EXCEPTION 'expected retry_scheduled, got %',v_result; END IF;
  SELECT id INTO v_id FROM public.rim_bot_updates WHERE payload->>'update_id'='2';
  v_result := public.rim_bot_finish_update('10000000-0000-0000-0000-000000000001',v_id,'worker-a',true,null);
  IF v_result <> 'consumed' THEN RAISE EXCEPTION 'second update should be acknowledged'; END IF;
END
$queue$;
RESET ROLE;

UPDATE public.rim_bot_updates SET available_at=now() WHERE payload->>'update_id'='1';
SET ROLE service_role;
DO $retry$
DECLARE
  v_id bigint;
  v_attempt integer;
  v_result text;
  i integer;
BEGIN
  FOR i IN 2..5 LOOP
    SELECT update_id,attempt_count INTO v_id,v_attempt
    FROM public.rim_bot_claim_updates('10000000-0000-0000-0000-000000000001','worker-b',10)
    WHERE payload->>'update_id'='1';
    IF v_id IS NULL OR v_attempt <> i THEN RAISE EXCEPTION 'retry attempt % was not claimed (attempt=%)',i,v_attempt; END IF;
    v_result := public.rim_bot_finish_update('10000000-0000-0000-0000-000000000001',v_id,'worker-b',false,'repeat failure');
    IF i=5 AND v_result <> 'dead_lettered' THEN RAISE EXCEPTION 'fifth failure must dead-letter, got %',v_result; END IF;
    IF i<5 THEN
      UPDATE public.rim_bot_updates SET available_at=now() WHERE id=v_id;
    END IF;
  END LOOP;
END
$retry$;
RESET ROLE;

DO $dead$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.rim_bot_updates WHERE payload->>'update_id'='1' AND dead_lettered_at IS NOT NULL AND attempt_count=5) THEN
    RAISE EXCEPTION 'failed update was not moved to dead letter state';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rim_bot_updates WHERE payload->>'update_id'='2' AND consumed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'successful update was not consumed';
  END IF;
END
$dead$;


INSERT INTO public.chat_messages(conversation_id,sender_id,body,client_message_id) VALUES
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','normal','normal-1'),
  ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','secret-scope','e2e-1'),
  ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002','secret-chat','secret-1');

DO $capture$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.rim_bot_updates WHERE payload->'message'->>'text' IN ('normal','secret-scope','secret-chat');
  IF v_count <> 1 THEN RAISE EXCEPTION 'bot update capture crossed E2E/secret boundary or missed normal message: %',v_count; END IF;
END
$capture$;

SET ROLE service_role;
DO $send$
DECLARE v_message uuid;
BEGIN
  v_message := public.rim_bot_send_message('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','safe reply');
  IF v_message IS NULL THEN RAISE EXCEPTION 'normal group message was not sent'; END IF;
  BEGIN
    PERFORM public.rim_bot_send_message('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','must fail');
    RAISE EXCEPTION 'E2E-required group accepted bot plaintext';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%bot_e2e_scope_forbidden%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.rim_bot_send_message('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003','must fail');
    RAISE EXCEPTION 'secret conversation accepted bot plaintext';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%bot_e2e_scope_forbidden%' THEN RAISE; END IF;
  END;
END
$send$;
RESET ROLE;

SELECT 'Bot update leases, retries, dead-lettering, service-only ACLs and E2E isolation passed.' AS result;
