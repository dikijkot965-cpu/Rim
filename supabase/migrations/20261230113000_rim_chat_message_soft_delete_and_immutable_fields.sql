-- Preserve message identity and Realtime visibility when an author deletes a message.
-- User-facing deletion is a tombstone UPDATE, not a physical DELETE.
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE OR REPLACE FUNCTION public.rim_guard_chat_message_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF current_user = 'authenticated'
     AND (to_jsonb(NEW) - ARRAY['body', 'edited_at', 'deleted_at', 'image_path', 'sticker_id', 'attachment_path', 'attachment_name', 'attachment_mime_type', 'attachment_size', 'attachment_kind', 'duration_seconds', 'width', 'height'])
         IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['body', 'edited_at', 'deleted_at', 'image_path', 'sticker_id', 'attachment_path', 'attachment_name', 'attachment_mime_type', 'attachment_size', 'attachment_kind', 'duration_seconds', 'width', 'height']) THEN
    RAISE EXCEPTION 'Immutable chat message fields cannot be changed by clients' USING ERRCODE = '42501';
  END IF;

  IF OLD.deleted_at IS NOT NULL THEN
    NEW.deleted_at := OLD.deleted_at;
    NEW.body := '';
    NEW.image_path := NULL;
    NEW.sticker_id := NULL;
    NEW.attachment_path := NULL;
    NEW.attachment_name := NULL;
    NEW.attachment_mime_type := NULL;
    NEW.attachment_size := NULL;
    NEW.attachment_kind := NULL;
    NEW.duration_seconds := NULL;
    NEW.width := NULL;
    NEW.height := NULL;
    NEW.edited_at := OLD.edited_at;
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
    NEW.deleted_at := clock_timestamp();
    NEW.body := '';
    NEW.image_path := NULL;
    NEW.sticker_id := NULL;
    NEW.attachment_path := NULL;
    NEW.attachment_name := NULL;
    NEW.attachment_mime_type := NULL;
    NEW.attachment_size := NULL;
    NEW.attachment_kind := NULL;
    NEW.duration_seconds := NULL;
    NEW.width := NULL;
    NEW.height := NULL;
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
  recent_message_count integer;
BEGIN
  IF auth.role() = 'authenticated' THEN
    IF auth.uid() IS NULL OR NEW.sender_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Message sender must match the authenticated user' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
    SELECT count(*) INTO recent_message_count
    FROM public.chat_messages
    WHERE sender_id = auth.uid()
      AND created_at >= clock_timestamp() - interval '10 seconds';
    IF recent_message_count >= 12 THEN
      RAISE EXCEPTION 'RIM_RATE_LIMITED' USING ERRCODE = 'P0001', DETAIL = 'Maximum 12 messages per 10 seconds';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.edited_at := NULL;
    NEW.deleted_at := NULL;

    IF NEW.forwarded_from_message_id IS NULL AND NEW.forwarded_from_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'Forward source message is required' USING ERRCODE = '42501';
    ELSIF NEW.forwarded_from_message_id IS NOT NULL THEN
      SELECT sender_id INTO source_sender
      FROM public.chat_messages
      WHERE id = NEW.forwarded_from_message_id AND deleted_at IS NULL;
      IF NOT FOUND OR source_sender IS DISTINCT FROM NEW.forwarded_from_user_id THEN
        RAISE EXCEPTION 'Forward source does not match the original sender' USING ERRCODE = '42501';
      END IF;
    ELSE
      NEW.forwarded_hide_sender := false;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS zzz_rim_guard_chat_message_insert ON public.chat_messages;
CREATE TRIGGER zzz_rim_guard_chat_message_insert
BEFORE INSERT ON public.chat_messages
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

CREATE INDEX IF NOT EXISTS chat_messages_sender_created_idx
  ON public.chat_messages (sender_id, created_at DESC);

REVOKE UPDATE ON TABLE public.chat_messages FROM PUBLIC, anon, authenticated;
REVOKE DELETE ON TABLE public.chat_messages FROM PUBLIC, anon, authenticated;
GRANT UPDATE (body, deleted_at) ON TABLE public.chat_messages TO authenticated;
