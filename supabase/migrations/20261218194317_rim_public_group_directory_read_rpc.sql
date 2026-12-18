-- Return only the minimal public-group projection required by the RIM catalogue.
-- Do not grant API roles broad SELECT access to conversations or conversation_members.
CREATE OR REPLACE FUNCTION public.rim_group_directory_list(
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 100,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  title text,
  description text,
  avatar_path text,
  created_at timestamptz,
  is_member boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
  v_search text;
  v_limit integer;
  v_offset integer;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в РИМ.' USING errcode = '28000';
  END IF;

  v_search := lower(left(trim(coalesce(p_search, '')), 120));
  v_limit := least(greatest(coalesce(p_limit, 100), 1), 100);
  v_offset := least(greatest(coalesce(p_offset, 0), 0), 10000);

  RETURN QUERY
  SELECT
    conversation.id,
    conversation.title,
    conversation.description,
    conversation.avatar_path,
    conversation.created_at,
    EXISTS (
      SELECT 1
        FROM public.conversation_members AS membership
       WHERE membership.conversation_id = conversation.id
         AND membership.user_id = v_user_id
    ) AS is_member
  FROM public.conversations AS conversation
  WHERE conversation.type = 'group'
    AND conversation.is_private = false
    AND conversation.is_secret = false
    AND coalesce(conversation.e2e_mode, 'off') NOT IN ('pending', 'required')
    AND (
      v_search = ''
      OR strpos(lower(coalesce(conversation.title, '')), v_search) > 0
      OR strpos(lower(coalesce(conversation.description, '')), v_search) > 0
    )
  ORDER BY conversation.created_at DESC, conversation.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$function$;

REVOKE ALL ON FUNCTION public.rim_group_directory_list(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rim_group_directory_list(text, integer, integer) TO authenticated;

COMMENT ON FUNCTION public.rim_group_directory_list(text, integer, integer) IS
  'Returns a minimal searchable public-group projection for the authenticated RIM user; excludes private, secret and pending/required E2E groups and reveals only the caller membership bit.';
