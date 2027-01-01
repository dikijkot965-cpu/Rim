-- Audit hardening: allow tombstones through the legacy non-empty-message check
-- and bind private chat media reads to the sender/conversation storage namespace.
ALTER TABLE public.chat_messages
  DROP CONSTRAINT IF EXISTS message_not_empty;

ALTER TABLE public.chat_messages
  ADD CONSTRAINT message_not_empty CHECK (
    deleted_at IS NOT NULL
    OR NULLIF(BTRIM(body), '') IS NOT NULL
    OR image_path IS NOT NULL
    OR sticker_id IS NOT NULL
  );

DROP POLICY IF EXISTS rim_chat_files_conversation_member_read ON storage.objects;
CREATE POLICY rim_chat_files_conversation_member_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-files'
    AND EXISTS (
      SELECT 1
      FROM public.chat_messages m
      JOIN public.chat_message_attachments a ON a.message_id = m.id
      WHERE a.storage_path = objects.name
        AND m.deleted_at IS NULL
        AND a.storage_path LIKE m.sender_id::text || '/' || m.conversation_id::text || '/%'
        AND public.app_is_conversation_member(m.conversation_id)
    )
  );

DROP POLICY IF EXISTS rim_chat_images_conversation_member_read ON storage.objects;
CREATE POLICY rim_chat_images_conversation_member_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-files'
    AND EXISTS (
      SELECT 1
      FROM public.chat_messages m
      WHERE m.image_path = objects.name
        AND m.deleted_at IS NULL
        AND m.image_path LIKE m.sender_id::text || '/' || m.conversation_id::text || '/%'
        AND public.app_is_conversation_member(m.conversation_id)
    )
  );
