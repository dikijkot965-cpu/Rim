-- Staged data-minimization follow-up for the production-scoped Zlydia stats trigger.
-- Migration 20261218154535 already guards new writes through
-- private.rim_zladen_track_member_message(). This cleanup removes counters
-- accumulated by earlier unscoped trigger versions from conversations where
-- Zlydia activity analytics must not exist.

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

COMMENT ON TABLE public.rim_zladen_chat_member_stats IS
  'Metadata-only counters for ordinary groups where the active RIM Zlydia system bot is a member. E2E, secret, direct and uninstalled scopes are excluded.';
