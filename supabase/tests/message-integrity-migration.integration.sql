-- Runs after message-integrity-fixture.sql and migration 20261230113000.
DO $storage_policy$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Chat members can view images'
  ) THEN
    RAISE EXCEPTION 'legacy path-only chat-file read policy was not removed';
  END IF;
END
$storage_policy$;

INSERT INTO public.conversations (id, created_by, type, is_private, e2e_mode, e2e_epoch)
VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'group', true, 'pending', 1),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'group', true, 'off', 0),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'group', true, 'pending', 1),
  ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'group', true, 'pending', 1),
  ('10000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'group', true, 'off', 0);

INSERT INTO public.conversation_members (conversation_id, user_id, role)
VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'member'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'member'),
  ('10000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'owner');

INSERT INTO public.rim_e2e_relay_devices (user_id, status, registered, enabled, protocol_profile)
VALUES
  ('20000000-0000-4000-8000-000000000001', 'active', true, true, 'OPEN-E2EE-SP1'),
  ('20000000-0000-4000-8000-000000000002', 'active', true, true, 'OPEN-E2EE-SP1');

-- Source message belongs to user two; the authenticated user one may forward
-- it only when the original sender is accurately attributed.
INSERT INTO public.chat_messages (
  id, conversation_id, sender_id, body, client_message_id
) VALUES (
  '30000000-0000-4000-8000-000000000099',
  '10000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000002',
  'source message', 'source-message'
);

-- This second source belongs to a conversation the forwarding user cannot read.
INSERT INTO public.chat_messages (
  id, conversation_id, sender_id, body, client_message_id
) VALUES (
  '30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000005',
  '20000000-0000-4000-8000-000000000002',
  'private source message', 'private-source-message'
);

-- Simulate a trusted SECURITY DEFINER trigger (such as the Zlydya bot)
-- creating a system reply in the same authenticated transaction.
CREATE OR REPLACE FUNCTION public.test_nested_bot_reply()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $nested$
BEGIN
  IF NEW.body = 'trigger-bot-test' THEN
    INSERT INTO public.chat_messages (conversation_id, sender_id, body, client_message_id)
    VALUES (
      NEW.conversation_id,
      '20000000-0000-4000-8000-000000000003',
      'trigger bot response',
      'bot-reply-test'
    );
  END IF;
  RETURN NEW;
END
$nested$;
CREATE TRIGGER test_nested_bot_reply AFTER INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.test_nested_bot_reply();

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
SELECT set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', false);

DO $test$
DECLARE
  v_id uuid := '30000000-0000-4000-8000-000000000001';
  v_created_at timestamptz;
  v_edited_at timestamptz;
  v_count integer;
  v_readiness jsonb;
BEGIN
  INSERT INTO public.chat_messages (
    id, conversation_id, sender_id, body, created_at, client_message_id, image_path, sticker_id
  ) VALUES (
    v_id,
    '10000000-0000-4000-8000-000000000001',
    auth.uid(),
    'original', '2099-01-01T00:00:00Z', 'rate-1',
    '20000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/image.jpg',
    'sticker-1'
  );

  FOR i IN 2..12 LOOP
    INSERT INTO public.chat_messages (conversation_id, sender_id, body, client_message_id)
    VALUES (
      '10000000-0000-4000-8000-000000000001',
      auth.uid(), 'rate message ' || i, 'rate-' || i
    );
  END LOOP;

  SELECT created_at INTO v_created_at FROM public.chat_messages WHERE id = v_id;
  IF v_created_at > clock_timestamp() OR v_created_at < clock_timestamp() - interval '10 seconds' THEN
    RAISE EXCEPTION 'created_at was not server-stamped';
  END IF;

  BEGIN
    INSERT INTO public.chat_messages (conversation_id, sender_id, body, client_message_id)
    VALUES ('10000000-0000-4000-8000-000000000001', auth.uid(), 'rate overflow', 'rate-13');
    RAISE EXCEPTION 'expected server-side rate limit';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'RIM_RATE_LIMITED' THEN RAISE; END IF;
  END;

  -- A retry with an already accepted idempotency key is not a new send.
  INSERT INTO public.chat_messages (conversation_id, sender_id, body, client_message_id)
  VALUES ('10000000-0000-4000-8000-000000000001', auth.uid(), 'retry same id', 'rate-1')
  ON CONFLICT DO NOTHING;

  SELECT count(*) INTO v_count
  FROM public.chat_messages
  WHERE sender_id = auth.uid()
    AND conversation_id = '10000000-0000-4000-8000-000000000001';
  IF v_count <> 12 THEN RAISE EXCEPTION 'idempotent retry created a duplicate or rate limit was bypassed'; END IF;

  UPDATE public.chat_messages SET body = 'edited body' WHERE id = v_id;
  SELECT edited_at INTO v_edited_at FROM public.chat_messages WHERE id = v_id;
  IF v_edited_at IS NULL THEN RAISE EXCEPTION 'edited_at was not server-stamped'; END IF;

  BEGIN
    UPDATE public.chat_messages SET created_at = '2099-01-01T00:00:00Z' WHERE id = v_id;
    RAISE EXCEPTION 'expected created_at privilege denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.chat_messages SET conversation_id = '10000000-0000-4000-8000-000000000002' WHERE id = v_id;
    RAISE EXCEPTION 'expected conversation_id privilege denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.chat_messages SET forwarded_from_user_id = '20000000-0000-4000-8000-000000000002' WHERE id = v_id;
    RAISE EXCEPTION 'expected forwarding metadata privilege denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    DELETE FROM public.chat_messages WHERE id = v_id;
    RAISE EXCEPTION 'expected physical DELETE privilege denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Valid forwarding provenance is accepted; forged sender attribution is rejected.
  INSERT INTO public.chat_messages (
    conversation_id, sender_id, body, client_message_id,
    forwarded_from_message_id, forwarded_from_user_id
  ) VALUES (
    '10000000-0000-4000-8000-000000000002', auth.uid(), 'forwarded',
    'forward-valid', '30000000-0000-4000-8000-000000000099',
    '20000000-0000-4000-8000-000000000002'
  );

  BEGIN
    INSERT INTO public.chat_messages (
      conversation_id, sender_id, body, client_message_id,
      forwarded_from_message_id, forwarded_from_user_id
    ) VALUES (
      '10000000-0000-4000-8000-000000000002', auth.uid(), 'forged forward',
      'forward-forged', '30000000-0000-4000-8000-000000000099',
      '20000000-0000-4000-8000-000000000003'
    );
    RAISE EXCEPTION 'expected forwarding provenance denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- E2E source messages must not be copied through the plaintext forwarding path.
  BEGIN
    INSERT INTO public.chat_messages (
      conversation_id, sender_id, body, client_message_id,
      forwarded_from_message_id, forwarded_from_user_id
    ) VALUES (
      '10000000-0000-4000-8000-000000000002', auth.uid(), 'e2e source forward',
      'forward-e2e-source', v_id, auth.uid()
    );
    RAISE EXCEPTION 'expected E2E source forwarding denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Knowing a valid message UUID is not sufficient to forward from a
  -- conversation the actor is not a member of.
  BEGIN
    INSERT INTO public.chat_messages (
      conversation_id, sender_id, body, client_message_id,
      forwarded_from_message_id, forwarded_from_user_id
    ) VALUES (
      '10000000-0000-4000-8000-000000000002', auth.uid(), 'inaccessible source forward',
      'forward-inaccessible', '30000000-0000-4000-8000-000000000100',
      '20000000-0000-4000-8000-000000000002'
    );
    RAISE EXCEPTION 'expected inaccessible source forwarding denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO public.chat_messages (conversation_id, sender_id, body, client_message_id)
    VALUES (
      '10000000-0000-4000-8000-000000000002',
      '20000000-0000-4000-8000-000000000002',
      'spoofed sender', 'sender-spoof'
    );
    RAISE EXCEPTION 'expected sender identity denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Trusted nested bot/system inserts are permitted but remain server-stamped.
  INSERT INTO public.chat_messages (conversation_id, sender_id, body, client_message_id)
  VALUES (
    '10000000-0000-4000-8000-000000000002',
    auth.uid(), 'trigger-bot-test', 'trigger-bot-test'
  );
  SELECT count(*) INTO v_count
  FROM public.chat_messages
  WHERE conversation_id = '10000000-0000-4000-8000-000000000002'
    AND sender_id = '20000000-0000-4000-8000-000000000003'
    AND body = 'trigger bot response';
  IF v_count <> 1 THEN RAISE EXCEPTION 'trusted nested bot reply was blocked'; END IF;

  -- The one-member group stays fail-closed and is explicitly not ready.
  v_readiness := public.rim_e2e_request_scope_enable(
    'group', '10000000-0000-4000-8000-000000000003'
  );
  IF (v_readiness->>'ready')::boolean IS DISTINCT FROM false
     OR v_readiness->>'activation_block_reason' <> 'insufficient_members' THEN
    RAISE EXCEPTION 'single-member group was incorrectly marked E2E-ready: %', v_readiness;
  END IF;

  v_readiness := public.rim_e2e_request_scope_enable(
    'group', '10000000-0000-4000-8000-000000000004'
  );
  IF (v_readiness->>'ready')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'two-member group with active devices should be E2E-ready: %', v_readiness;
  END IF;
END
$test$;

RESET ROLE;
INSERT INTO public.chat_message_attachments (message_id, storage_path)
VALUES (
  '30000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/file.pdf'
);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
SELECT set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', false);
UPDATE public.chat_messages SET deleted_at = clock_timestamp()
WHERE id = '30000000-0000-4000-8000-000000000001';

DO $tombstone$
DECLARE
  v_body text;
  v_image_path text;
  v_sticker_id text;
  v_deleted_at timestamptz;
  v_attachments integer;
BEGIN
  SELECT body, image_path, sticker_id, deleted_at
  INTO v_body, v_image_path, v_sticker_id, v_deleted_at
  FROM public.chat_messages
  WHERE id = '30000000-0000-4000-8000-000000000001';
  IF v_body <> '' OR v_image_path IS NOT NULL OR v_sticker_id IS NOT NULL OR v_deleted_at IS NULL THEN
    RAISE EXCEPTION 'tombstone did not clear message content and media metadata';
  END IF;
  SELECT count(*) INTO v_attachments FROM public.chat_message_attachments
  WHERE message_id = '30000000-0000-4000-8000-000000000001';
  IF v_attachments <> 0 THEN RAISE EXCEPTION 'attachment metadata was not removed'; END IF;
END
$tombstone$;

RESET ROLE;
