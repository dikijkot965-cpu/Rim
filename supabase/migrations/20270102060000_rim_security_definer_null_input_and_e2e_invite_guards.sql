-- Fail-closed NULL input validation for SECURITY DEFINER RPCs.
-- Replacements preserve each live function's owner, ACLs, signature and search_path.
-- The only behavior changes are explicit rejection of NULL required inputs,
-- row locking for channel moderation/role changes, and the E2E invitation boundary.
-- Existing role names and accepted role values are intentionally preserved.

CREATE OR REPLACE FUNCTION public.app_respond_friend_request(
  p_request_id uuid,
  p_action text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_request public.friend_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация' USING ERRCODE = '28000';
  END IF;
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'Не указана заявка' USING ERRCODE = '22023';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('accept', 'reject') THEN
    RAISE EXCEPTION 'Недопустимое действие' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_request
  FROM public.friend_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Заявка не найдена';
  END IF;
  IF v_request.receiver_id <> auth.uid() THEN
    RAISE EXCEPTION 'Нет доступа к этой заявке' USING ERRCODE = '42501';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Заявка уже обработана';
  END IF;

  UPDATE public.friend_requests
  SET status = CASE WHEN p_action = 'accept' THEN 'accepted' ELSE 'rejected' END,
      updated_at = now()
  WHERE id = p_request_id;

  IF p_action = 'accept' THEN
    INSERT INTO public.user_friends(user_id, friend_id)
    VALUES (v_request.sender_id, v_request.receiver_id),
           (v_request.receiver_id, v_request.sender_id)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rim_channel_moderate_member(
  p_channel_id uuid,
  p_user_id uuid,
  p_action text,
  p_reason text DEFAULT NULL::text,
  p_duration_hours integer DEFAULT NULL::integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_owner uuid;
  v_role text;
  v_expires timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация' USING ERRCODE = '28000';
  END IF;
  IF p_channel_id IS NULL THEN
    RAISE EXCEPTION 'Не указан канал' USING ERRCODE = '22023';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Не указан пользователь' USING ERRCODE = '22023';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('ban', 'mute', 'kick', 'unban', 'unmute') THEN
    RAISE EXCEPTION 'Неизвестное действие модерации' USING ERRCODE = '22023';
  END IF;

  SELECT owner_id INTO v_owner
  FROM public.channels
  WHERE id = p_channel_id
  FOR UPDATE;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Канал не найден';
  END IF;

  SELECT role INTO v_role
  FROM public.channel_members
  WHERE channel_id = p_channel_id AND user_id = auth.uid()
  FOR UPDATE;

  IF v_owner <> auth.uid()
     AND coalesce(v_role, '') NOT IN ('admin', 'moderator')
     AND NOT EXISTS (
       SELECT 1 FROM public.app_user_roles r
       WHERE r.user_id = auth.uid() AND r.role = 'superadmin'
     ) THEN
    RAISE EXCEPTION 'Недостаточно прав: требуется администратор канала' USING ERRCODE = '42501';
  END IF;
  IF p_user_id = v_owner THEN
    RAISE EXCEPTION 'Нельзя применять модерацию к владельцу канала';
  END IF;

  IF p_action IN ('ban', 'mute') THEN
    IF p_action = 'mute' THEN
      IF p_duration_hours IS NULL OR p_duration_hours < 1 OR p_duration_hours > 8760 THEN
        RAISE EXCEPTION 'Срок мута должен быть от 1 часа до 365 дней';
      END IF;
      v_expires := now() + make_interval(hours => p_duration_hours);
    ELSE
      v_expires := NULL;
    END IF;

    INSERT INTO public.channel_member_moderation(
      channel_id, user_id, action, reason, expires_at, created_by, updated_at
    )
    VALUES (
      p_channel_id, p_user_id, p_action, left(coalesce(p_reason, ''), 500),
      v_expires, auth.uid(), now()
    )
    ON CONFLICT (channel_id, user_id)
    DO UPDATE SET action = excluded.action, reason = excluded.reason,
      expires_at = excluded.expires_at, created_by = excluded.created_by, updated_at = now();

    IF p_action = 'ban' THEN
      DELETE FROM public.channel_members
      WHERE channel_id = p_channel_id AND user_id = p_user_id;
    END IF;
  ELSIF p_action = 'kick' THEN
    DELETE FROM public.channel_members
    WHERE channel_id = p_channel_id AND user_id = p_user_id;
  ELSIF p_action = 'unban' THEN
    DELETE FROM public.channel_member_moderation
    WHERE channel_id = p_channel_id AND user_id = p_user_id AND action = 'ban';
  ELSIF p_action = 'unmute' THEN
    DELETE FROM public.channel_member_moderation
    WHERE channel_id = p_channel_id AND user_id = p_user_id AND action = 'mute';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rim_admin_update_user_role(
  p_user_id uuid,
  p_role text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.app_user_roles r
    WHERE r.user_id = auth.uid() AND r.role = 'superadmin'
  ) THEN
    RAISE EXCEPTION 'Доступ только для суперадминистратора' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Пользователь не указан' USING ERRCODE = '22023';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('user', 'moderator', 'admin', 'superadmin') THEN
    RAISE EXCEPTION 'Недопустимая роль' USING ERRCODE = '22023';
  END IF;
  IF p_user_id = auth.uid() AND p_role <> 'superadmin' THEN
    RAISE EXCEPTION 'Нельзя снять собственные права суперадминистратора';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'Пользователь не найден';
  END IF;

  INSERT INTO public.app_user_roles(user_id, role, permissions)
  VALUES (p_user_id, p_role, '{}'::jsonb)
  ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rim_channel_set_member_role(
  p_channel_id uuid,
  p_user_id uuid,
  p_role text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_owner_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Требуется вход' USING ERRCODE = '28000';
  END IF;
  IF p_channel_id IS NULL THEN
    RAISE EXCEPTION 'Канал не указан' USING ERRCODE = '22023';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Пользователь не указан' USING ERRCODE = '22023';
  END IF;
  -- Preserve the live contract: moderator, not the stale archived proposal's editor.
  IF p_role IS NULL OR p_role NOT IN ('admin', 'moderator', 'subscriber') THEN
    RAISE EXCEPTION 'Недопустимая роль' USING ERRCODE = '22023';
  END IF;

  SELECT c.owner_id INTO v_owner_id
  FROM public.channels c
  WHERE c.id = p_channel_id
  FOR UPDATE;

  IF v_owner_id IS NULL OR (
    v_owner_id <> auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM public.app_user_roles r
      WHERE r.user_id = auth.uid() AND r.role = 'superadmin'
    )
  ) THEN
    RAISE EXCEPTION 'Назначать роли может только владелец канала или суперадминистратор' USING ERRCODE = '42501';
  END IF;
  IF p_user_id = v_owner_id THEN
    RAISE EXCEPTION 'Нельзя изменить роль владельца канала';
  END IF;

  UPDATE public.channel_members
  SET role = p_role
  WHERE channel_id = p_channel_id AND user_id = p_user_id;
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rim_bot_request_runtime(
  p_bot_id uuid,
  p_desired_state text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_owner uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '28000';
  END IF;
  IF p_bot_id IS NULL THEN
    RAISE EXCEPTION 'bot_id_required' USING ERRCODE = '22023';
  END IF;
  IF p_desired_state IS NULL OR p_desired_state NOT IN ('running', 'stopped') THEN
    RAISE EXCEPTION 'invalid_state' USING ERRCODE = '22023';
  END IF;

  SELECT owner_id INTO v_owner
  FROM public.rim_bots
  WHERE id = p_bot_id AND owner_id = auth.uid() AND is_active = true;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'bot_not_found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.rim_bot_runtime_state(
    bot_id, owner_id, desired_state, actual_state, updated_at
  )
  VALUES (
    p_bot_id, v_owner, p_desired_state,
    CASE WHEN p_desired_state = 'running' THEN 'queued' ELSE 'stopped' END,
    now()
  )
  ON CONFLICT (bot_id) DO UPDATE SET
    desired_state = excluded.desired_state,
    actual_state = CASE WHEN excluded.desired_state = 'running' THEN 'queued' ELSE 'stopped' END,
    updated_at = now();

  RETURN jsonb_build_object('bot_id', p_bot_id, 'desired_state', p_desired_state, 'accepted', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.rim_channel_join_invite(p_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_channel_id uuid;
  v_invite_id uuid;
  v_revoked boolean;
  v_expires_at timestamptz;
  v_max_uses integer;
  v_uses_count integer;
  v_e2e_mode text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Требуется вход' USING ERRCODE = '28000';
  END IF;
  IF p_code IS NULL OR pg_catalog.length(p_code) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'Недействительный код приглашения' USING ERRCODE = '22023';
  END IF;

  SELECT i.channel_id, i.id, i.revoked, i.expires_at, i.max_uses, i.uses_count
  INTO v_channel_id, v_invite_id, v_revoked, v_expires_at, v_max_uses, v_uses_count
  FROM public.channel_invite_links i
  WHERE i.invite_code = p_code
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Приглашение недействительно, отозвано или исчерпало лимит' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_channel_id::text || ':' || v_actor::text, 0)
  );

  SELECT c.e2e_mode INTO v_e2e_mode
  FROM public.channels c
  WHERE c.id = v_channel_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Канал не найден' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.channel_member_moderation m
    WHERE m.channel_id = v_channel_id AND m.user_id = v_actor AND m.action = 'ban'
      AND (m.expires_at IS NULL OR m.expires_at > pg_catalog.statement_timestamp())
  ) THEN
    RAISE EXCEPTION 'Доступ к каналу ограничен администрацией' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.channel_members m
    WHERE m.channel_id = v_channel_id AND m.user_id = v_actor
  ) THEN
    RETURN v_channel_id;
  END IF;

  IF coalesce(v_e2e_mode, 'off') IN ('pending', 'required') THEN
    RAISE EXCEPTION 'Для вступления в E2E-канал требуется отдельная процедура проверки устройств'
      USING ERRCODE = '42501';
  END IF;

  IF v_revoked
     OR (v_expires_at IS NOT NULL AND v_expires_at <= pg_catalog.statement_timestamp())
     OR (v_max_uses IS NOT NULL AND v_uses_count >= v_max_uses) THEN
    RAISE EXCEPTION 'Приглашение недействительно, отозвано или исчерпало лимит' USING ERRCODE = '22023';
  END IF;

  UPDATE public.channel_invite_links i
  SET uses_count = i.uses_count + 1
  WHERE i.id = v_invite_id AND i.revoked IS FALSE
    AND (i.expires_at IS NULL OR i.expires_at > pg_catalog.statement_timestamp())
    AND (i.max_uses IS NULL OR i.uses_count < i.max_uses);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Приглашение недействительно, отозвано или исчерпало лимит' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.channel_members(channel_id, user_id, role)
  VALUES (v_channel_id, v_actor, 'subscriber')
  ON CONFLICT (channel_id, user_id) DO NOTHING;
  RETURN v_channel_id;
END;
$function$;
