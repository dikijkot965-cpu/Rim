-- Staged follow-up: harden the actual AFTER INSERT statistics trigger target.
-- The later E2E-hardening migration introduced a guarded helper with a different name, while the
-- production trigger created in Iteration 138 still invokes
-- private.rim_zladen_track_message_stats(). Replace that exact function.
--
-- Collection is limited to ordinary groups where the active RIM system bot is
-- currently a member. No metadata is collected for E2E/secret scopes or groups
-- that have not explicitly installed Zlydia.

CREATE OR REPLACE FUNCTION private.rim_zladen_track_message_stats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  v_group public.conversations%rowtype;
  v_bot_id uuid;
  v_message_at timestamptz;
BEGIN
  v_message_at := coalesce(new.created_at, now());

  IF new.sender_id IS NULL THEN
    RETURN new;
  END IF;

  SELECT *
    INTO v_group
    FROM public.conversations
   WHERE id = new.conversation_id
     AND type = 'group';

  IF NOT FOUND
     OR private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) THEN
    RETURN new;
  END IF;

  SELECT bot_user_id
    INTO v_bot_id
    FROM public.rim_system_bot_registry
   WHERE bot_key = 'zladen'
     AND is_active = true
   LIMIT 1;

  IF v_bot_id IS NULL OR new.sender_id = v_bot_id THEN
    RETURN new;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.conversation_members
     WHERE conversation_id = new.conversation_id
       AND user_id = v_bot_id
  ) THEN
    RETURN new;
  END IF;

  INSERT INTO public.rim_zladen_chat_member_stats (
    conversation_id,
    user_id,
    message_count,
    first_message_at,
    last_message_at
  )
  VALUES (
    new.conversation_id,
    new.sender_id,
    1,
    v_message_at,
    v_message_at
  )
  ON CONFLICT (conversation_id, user_id) DO UPDATE
    SET message_count = public.rim_zladen_chat_member_stats.message_count + 1,
        first_message_at = least(
          public.rim_zladen_chat_member_stats.first_message_at,
          EXCLUDED.first_message_at
        ),
        last_message_at = greatest(
          public.rim_zladen_chat_member_stats.last_message_at,
          EXCLUDED.last_message_at
        );

  RETURN new;
END;
$function$;

REVOKE ALL ON FUNCTION private.rim_zladen_track_message_stats() FROM public, anon, authenticated;

COMMENT ON FUNCTION private.rim_zladen_track_message_stats() IS
  'Metadata-only activity counters for ordinary groups where the active RIM Zlydia bot is a member; excludes pending/required E2E, secret conversations, non-groups and uninstalled groups.';

-- Remove metadata collected by the older unscoped trigger implementation.
-- Keep historical counters only for ordinary groups where Zlydia is still
-- installed; remove bot-authored rows because analytics excludes them.
DELETE FROM public.rim_zladen_chat_member_stats AS stats
USING public.conversations AS conversation
WHERE conversation.id = stats.conversation_id
  AND (
    conversation.type <> 'group'
    OR private.rim_zladen_scope_is_excluded(conversation.e2e_mode, conversation.is_secret)
    OR NOT EXISTS (
      SELECT 1
        FROM public.rim_system_bot_registry AS bot
        JOIN public.conversation_members AS membership
          ON membership.conversation_id = conversation.id
         AND membership.user_id = bot.bot_user_id
       WHERE bot.bot_key = 'zladen'
         AND bot.is_active = true
         AND bot.bot_user_id IS NOT NULL
    )
    OR stats.user_id = (
      SELECT bot_user_id
        FROM public.rim_system_bot_registry
       WHERE bot_key = 'zladen'
         AND is_active = true
       LIMIT 1
    )
  );
