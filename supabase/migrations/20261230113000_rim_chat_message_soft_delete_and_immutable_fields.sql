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

DROP TRIGGER IF EXISTS zz_rim_guard_chat_message_update ON public.chat_messages;
CREATE TRIGGER zz_rim_guard_chat_message_update BEFORE UPDATE ON public.chat_messages
FOR EACH ROW EXECUTE FUNCTION public.rim_guard_chat_message_update();

REVOKE UPDATE ON TABLE public.chat_messages FROM PUBLIC, anon, authenticated;
GRANT UPDATE (body, deleted_at) ON TABLE public.chat_messages TO authenticated;
