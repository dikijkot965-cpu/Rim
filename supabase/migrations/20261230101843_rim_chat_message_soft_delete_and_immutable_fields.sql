-- Preserve message identity and Realtime visibility when an author deletes a message.
-- User-facing deletion is a tombstone UPDATE, not a physical DELETE.
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE OR REPLACE FUNCTION public.rim_guard_chat_message_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF current_user = 'authenticated'
     AND (to_jsonb(NEW) - ARRAY['body', 'edited_at', 'deleted_at', 'image_path', 'sticker_id'])
         IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['body', 'edited_at', 'deleted_at', 'image_path', 'sticker_id']) THEN
    RAISE EXCEPTION 'Immutable chat message fields cannot be changed by clients' USING ERRCODE = '42501';
  END IF;

  IF OLD.deleted_at IS NOT NULL THEN
    NEW.deleted_at := OLD.deleted_at;
    NEW.body := '';
    NEW.image_path := NULL;
    NEW.sticker_id := NULL;
    NEW.edited_at := OLD.edited_at;
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
    NEW.deleted_at := clock_timestamp();
    NEW.body := '';
    NEW.image_path := NULL;
    NEW.sticker_id := NULL;
    NEW.edited_at := OLD.edited_at;
  ELSIF NEW.body IS DISTINCT FROM OLD.body THEN
    NEW.edited_at := clock_timestamp();
  ELSE
    NEW.edited_at := OLD.edited_at;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS zzz_rim_guard_chat_message_update ON public.chat_messages;
CREATE TRIGGER zzz_rim_guard_chat_message_update BEFORE UPDATE ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.rim_guard_chat_message_update();


CREATE OR REPLACE FUNCTION public.rim_guard_chat_message_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $function$
DECLARE
  source_sender uuid;
  source_conversation_id uuid;
  recent_message_count integer;
BEGIN
  IF auth.role() = 'authenticated' THEN
    -- A nested SECURITY DEFINER trigger may legitimately create a bot/system
    -- reply. Validate the original client insert at depth 1; trusted nested
    -- inserts still receive server timestamps but do not consume user quota.
    IF pg_trigger_depth() = 1 THEN
      IF auth.uid() IS NULL OR NEW.sender_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Message sender must match the authenticated user' USING ERRCODE = '42501';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || NEW.conversation_id::text, 0));
      -- Idempotent retries of an already accepted client_message_id do not
      -- consume another send slot and remain safe after an ambiguous timeout.
      IF NOT EXISTS (
        SELECT 1 FROM public.chat_messages
        WHERE sender_id = auth.uid() AND client_message_id = NEW.client_message_id
      ) THEN
        SELECT count(*) INTO recent_message_count
        FROM public.chat_messages
        WHERE sender_id = auth.uid()
          AND conversation_id = NEW.conversation_id
          AND created_at >= clock_timestamp() - interval '10 seconds';
        IF recent_message_count >= 12 THEN
          RAISE EXCEPTION 'RIM_RATE_LIMITED' USING ERRCODE = 'P0001', DETAIL = 'Maximum 12 messages per 10 seconds';
        END IF;
      END IF;

      IF NEW.forwarded_from_message_id IS NULL AND NEW.forwarded_from_user_id IS NOT NULL THEN
        RAISE EXCEPTION 'Forward source message is required' USING ERRCODE = '42501';
      ELSIF NEW.forwarded_from_message_id IS NOT NULL THEN
        SELECT m.sender_id, m.conversation_id
        INTO source_sender, source_conversation_id
        FROM public.chat_messages m
        JOIN public.conversations c ON c.id = m.conversation_id
        WHERE m.id = NEW.forwarded_from_message_id
          AND m.deleted_at IS NULL
          AND coalesce(c.e2e_mode, 'off') = 'off'
          AND coalesce(c.is_secret, false) IS FALSE;
        IF NOT FOUND OR source_sender IS DISTINCT FROM NEW.forwarded_from_user_id THEN
          RAISE EXCEPTION 'Forward source does not match an accessible original sender' USING ERRCODE = '42501';
        END IF;
        IF NOT EXISTS (
          SELECT 1
          FROM public.conversation_members source_member
          WHERE source_member.conversation_id = source_conversation_id
            AND source_member.user_id = auth.uid()
        ) THEN
          RAISE EXCEPTION 'Forward source conversation is not accessible' USING ERRCODE = '42501';
        END IF;
      ELSE
        NEW.forwarded_hide_sender := false;
      END IF;
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.edited_at := NULL;
    NEW.deleted_at := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS zzz_rim_guard_chat_message_insert ON public.chat_messages;
CREATE TRIGGER zzz_rim_guard_chat_message_insert BEFORE INSERT ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.rim_guard_chat_message_insert();


CREATE OR REPLACE FUNCTION public.rim_cleanup_deleted_chat_message_attachments()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    DELETE FROM public.chat_message_attachments WHERE message_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS zzz_rim_cleanup_deleted_chat_message_attachments ON public.chat_messages;
CREATE TRIGGER zzz_rim_cleanup_deleted_chat_message_attachments
AFTER UPDATE OF deleted_at ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.rim_cleanup_deleted_chat_message_attachments();

CREATE INDEX IF NOT EXISTS chat_messages_sender_conversation_created_idx
  ON public.chat_messages (sender_id, conversation_id, created_at DESC);


-- A pending one-member group cannot complete group E2E activation.
-- If it has no encrypted rows, return it to plaintext mode so it remains usable.
-- Preserve groups with encrypted content; those require explicit recovery instead.
UPDATE public.conversations c
SET e2e_mode = 'off',
    e2e_protocol = NULL
WHERE c.type = 'group'
  AND coalesce(c.is_secret, false) IS FALSE
  AND c.e2e_mode = 'pending'
  AND (
    SELECT count(*) FROM public.conversation_members cm
    WHERE cm.conversation_id = c.id
  ) < 2
  AND NOT EXISTS (
    SELECT 1 FROM public.chat_messages m
    WHERE m.conversation_id = c.id
      AND (m.encrypted_payload IS NOT NULL OR m.encryption_version IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION public.rim_e2e_request_scope_enable(p_scope_type text, p_scope_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_total integer := 0;
  v_ready integer := 0;
  v_is_manager boolean := false;
  v_epoch bigint := 0;
  v_mode text;
  v_block_reason text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '28000'; END IF;
  IF p_scope_id IS NULL OR p_scope_type IS NULL OR p_scope_type NOT IN ('group', 'private_channel') THEN
    RAISE EXCEPTION 'use_secret_direct_chat_for_direct_scope' USING ERRCODE = '22023';
  END IF;

  IF p_scope_type = 'group' THEN
    SELECT
      (c.created_by = v_user OR EXISTS (
        SELECT 1 FROM public.conversation_members m
        WHERE m.conversation_id = c.id AND m.user_id = v_user AND m.role IN ('owner', 'admin')
      )),
      c.e2e_epoch, c.e2e_mode
    INTO v_is_manager, v_epoch, v_mode
    FROM public.conversations c
    WHERE c.id = p_scope_id AND c.type = 'group' AND c.is_private IS TRUE
    FOR UPDATE;

    IF NOT FOUND OR NOT v_is_manager THEN RAISE EXCEPTION 'e2e_requires_private_group_manager' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.conversation_members WHERE conversation_id = p_scope_id AND user_id = v_user) THEN
      RAISE EXCEPTION 'conversation_access_denied' USING ERRCODE = '42501';
    END IF;
    IF v_mode = 'required' THEN RAISE EXCEPTION 'e2e_scope_already_required' USING ERRCODE = '23514'; END IF;

    IF v_mode IS DISTINCT FROM 'off' AND v_mode IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'invalid_e2e_scope_state' USING ERRCODE = '23514';
    END IF;
    SELECT count(DISTINCT user_id) INTO v_total
    FROM public.conversation_members WHERE conversation_id = p_scope_id;
    SELECT count(DISTINCT m.user_id) INTO v_ready
    FROM public.conversation_members m
    WHERE m.conversation_id = p_scope_id AND EXISTS (
      SELECT 1 FROM public.rim_e2e_relay_devices d
      WHERE d.user_id = m.user_id AND d.status = 'active' AND d.registered IS TRUE
        AND d.enabled IS TRUE AND d.protocol_profile = 'OPEN-E2EE-SP1'
    );
    -- Enter pending mode only when every member can complete activation.
    IF v_mode = 'off' AND v_total >= 2 AND v_ready = v_total THEN
      UPDATE public.conversations
      SET e2e_mode = 'pending', e2e_protocol = 'OPEN-E2EE-SP1',
          e2e_epoch = coalesce(e2e_epoch, 0) + 1
      WHERE id = p_scope_id AND e2e_mode = 'off'
      RETURNING e2e_epoch INTO v_epoch;
      v_mode := 'pending';
    END IF;
  ELSE
    SELECT
      (c.owner_id = v_user OR EXISTS (
        SELECT 1 FROM public.channel_members m
        WHERE m.channel_id = c.id AND m.user_id = v_user AND m.role IN ('owner', 'admin', 'moderator')
      )),
      c.e2e_epoch, c.e2e_mode
    INTO v_is_manager, v_epoch, v_mode
    FROM public.channels c
    WHERE c.id = p_scope_id AND c.is_public IS FALSE
    FOR UPDATE;

    IF NOT FOUND OR NOT v_is_manager THEN RAISE EXCEPTION 'e2e_requires_private_channel_manager' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.channel_members WHERE channel_id = p_scope_id AND user_id = v_user) THEN
      RAISE EXCEPTION 'channel_access_denied' USING ERRCODE = '42501';
    END IF;
    IF v_mode = 'required' THEN RAISE EXCEPTION 'e2e_scope_already_required' USING ERRCODE = '23514'; END IF;

    IF v_mode IS DISTINCT FROM 'off' AND v_mode IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'invalid_e2e_scope_state' USING ERRCODE = '23514';
    END IF;
    SELECT count(DISTINCT user_id) INTO v_total
    FROM public.channel_members WHERE channel_id = p_scope_id;
    SELECT count(DISTINCT m.user_id) INTO v_ready
    FROM public.channel_members m
    WHERE m.channel_id = p_scope_id AND EXISTS (
      SELECT 1 FROM public.rim_e2e_relay_devices d
      WHERE d.user_id = m.user_id AND d.status = 'active' AND d.registered IS TRUE
        AND d.enabled IS TRUE AND d.protocol_profile = 'OPEN-E2EE-SP1'
    );
    IF v_mode = 'off' AND v_total >= 2 AND v_ready = v_total THEN
      UPDATE public.channels
      SET e2e_mode = 'pending', e2e_protocol = 'OPEN-E2EE-SP1',
          e2e_epoch = coalesce(e2e_epoch, 0) + 1
      WHERE id = p_scope_id AND e2e_mode = 'off'
      RETURNING e2e_epoch INTO v_epoch;
      v_mode := 'pending';
    END IF;
  END IF;

  IF v_epoch IS NULL THEN RAISE EXCEPTION 'e2e_request_state_changed' USING ERRCODE = '40001'; END IF;
  IF v_total < 2 THEN
    v_block_reason := 'insufficient_members';
  ELSIF v_ready <> v_total THEN
    v_block_reason := 'members_missing_devices';
  END IF;

  RETURN jsonb_build_object(
    'scope_type', p_scope_type, 'scope_id', p_scope_id, 'mode', v_mode,
    'epoch', v_epoch, 'members_total', v_total, 'members_ready', v_ready,
    'ready', v_mode = 'pending' AND v_total >= 2 AND v_total = v_ready,
    'activation_block_reason', v_block_reason,
    'note', CASE
      WHEN v_total < 2 THEN 'At least two members are required before group E2E can activate.'
      WHEN v_ready <> v_total THEN 'Every member must have an active registered E2E device before activation.'
      ELSE 'Ready for explicit E2E activation.'
    END
  );
END
$function$;

REVOKE UPDATE ON TABLE public.chat_messages FROM PUBLIC, anon, authenticated;
REVOKE DELETE ON TABLE public.chat_messages FROM PUBLIC, anon, authenticated;

-- Remove the legacy path-only read policy. The explicit message/attachment,
-- E2E, channel-post and own-file policies below provide narrower access.
-- This prevents an orphaned upload from remaining readable by every member
-- of a conversation after its message metadata has been tombstoned.
DROP POLICY IF EXISTS "Chat members can view images" ON storage.objects;
GRANT UPDATE (body, deleted_at) ON TABLE public.chat_messages TO authenticated;
