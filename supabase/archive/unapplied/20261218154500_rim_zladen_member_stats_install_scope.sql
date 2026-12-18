-- Archived draft, not a production migration.
-- This replaces private.rim_zladen_track_member_message(), but the trigger
-- created by Iteration 138 invokes private.rim_zladen_track_message_stats().
-- It therefore does not harden the active trigger target. The actual trigger
-- fix and historical-counter cleanup are staged in
-- 20261218170000_rim_zladen_message_stats_install_scope.sql.
-- Preserved for audit/history; do not apply independently.

-- Restrict Zlydia's activity metadata to groups where the system bot is installed.
-- The preceding E2E scope migration blocked secret and pending/required E2E groups,
-- but its active statistics trigger still counted ordinary groups without Zlydia.
-- Preserve aggregate counters while requiring explicit bot membership.

CREATE OR REPLACE FUNCTION private.rim_zladen_track_member_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  v_group public.conversations%rowtype;
  v_bot_id uuid;
  v_message_at timestamptz := coalesce(new.created_at, now());
BEGIN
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
    conversation_id, user_id, message_count, first_message_at, last_message_at
  )
  VALUES (new.conversation_id, new.sender_id, 1, v_message_at, v_message_at)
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

REVOKE ALL ON FUNCTION private.rim_zladen_track_member_message() FROM public, anon, authenticated;

COMMENT ON FUNCTION private.rim_zladen_track_member_message() IS
  'Metadata-only activity counters for ordinary groups where the active RIM Zlydia bot is a member; excludes pending/required E2E, secret conversations, non-groups and uninstalled groups.';
