-- Keep secret and E2E-protected group shells out of public discovery.
-- Existing members and the creator retain access to their own conversation.
DROP POLICY IF EXISTS conversations_read_access ON public.conversations;
CREATE POLICY conversations_read_access
ON public.conversations
FOR SELECT
TO authenticated
USING (
  public.is_conversation_member(id)
  OR (
    type = 'group'
    AND is_private = false
    AND is_secret IS NOT TRUE
    AND coalesce(e2e_mode, 'off') NOT IN ('pending', 'required')
  )
  OR (
    type = 'group'
    AND created_by = (SELECT auth.uid())
  )
);

CREATE OR REPLACE FUNCTION public.rim_group_join_public(p_conversation_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
  v_group public.conversations%rowtype;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Требуется вход в РИМ.' USING errcode = '42501';
  END IF;
  IF p_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Не указана группа.';
  END IF;

  SELECT *
    INTO v_group
    FROM public.conversations
   WHERE id = p_conversation_id
     AND type = 'group'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Группа не найдена или недоступна.';
  END IF;
  IF v_group.is_private THEN
    RAISE EXCEPTION 'Это закрытая группа. Для вступления нужна ссылка-приглашение.';
  END IF;
  IF v_group.is_secret IS TRUE THEN
    RAISE EXCEPTION 'Секретная группа не доступна через публичный каталог.';
  END IF;
  IF coalesce(v_group.e2e_mode, 'off') IN ('pending', 'required') THEN
    RAISE EXCEPTION 'Вступление в публичную группу с активируемым E2E недоступно.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.rim_zladen_bans
     WHERE conversation_id = p_conversation_id
       AND user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Вам запрещено вступать в эту группу.';
  END IF;

  INSERT INTO public.conversation_members(conversation_id, user_id, role)
  VALUES (p_conversation_id, v_user_id, 'member')
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN p_conversation_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.rim_group_join_public(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rim_group_join_public(uuid) TO authenticated;

COMMENT ON POLICY conversations_read_access ON public.conversations IS
  'Members and creators retain access; public discovery excludes secret and pending/required E2E groups.';
COMMENT ON FUNCTION public.rim_group_join_public(uuid) IS
  'Idempotently joins a public non-secret, non-E2E-protected group after privacy and group-ban checks.';
