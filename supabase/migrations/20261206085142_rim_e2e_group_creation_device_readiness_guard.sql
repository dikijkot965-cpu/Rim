-- Prevent a group from entering E2E-required state until every initial member
-- has at least one active, enabled, registered OPEN-E2EE-SP1 relay device.
-- The function locks compatible device rows during activation to serialize
-- against concurrent device revocation.
CREATE OR REPLACE FUNCTION public.rim_create_group_chat_v2(p_title text, p_invited_users uuid[] DEFAULT ARRAY[]::uuid[], p_is_private boolean DEFAULT true, p_avatar_path text DEFAULT NULL::text, p_e2e_enabled boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_title text := trim(coalesce(p_title, ''));
  v_conversation_id uuid;
  v_invited uuid;
  v_invites uuid[] := coalesce(p_invited_users, array[]::uuid[]);
  v_is_private boolean := coalesce(p_is_private, true);
begin
  if v_user_id is null then
    raise exception 'Требуется вход в РИМ.' using errcode = '42501';
  end if;
  if char_length(v_title) not between 1 and 60 then
    raise exception 'Название группы должно содержать от 1 до 60 символов.';
  end if;
  if coalesce(p_e2e_enabled, false) and not v_is_private then
    raise exception 'Секретная группа обязательно должна быть приватной.' using errcode = '22023';
  end if;
  if cardinality(v_invites) > 49 then
    raise exception 'Максимум 49 приглашённых пользователей.';
  end if;
  if p_avatar_path is not null
     and p_avatar_path !~ ('^' || v_user_id::text || '/groups/[A-Za-z0-9._-]{1,180}$') then
    raise exception 'Недопустимый путь аватара группы.' using errcode = '42501';
  end if;
  if exists (
    select 1 from unnest(v_invites) as invited(user_id)
    where invited.user_id is not null
      and invited.user_id <> v_user_id
      and not exists (select 1 from public.profiles p where p.id = invited.user_id)
  ) then
    raise exception 'Один из приглашённых пользователей не найден.';
  end if;

  -- Keep the scope off while the initial, atomic member set is inserted.
  -- The transaction does not expose this intermediate state to other sessions.
  insert into public.conversations (
    type, title, created_by, is_private, avatar_path, e2e_mode, e2e_epoch, e2e_protocol
  )
  values (
    'group', v_title, v_user_id, v_is_private, p_avatar_path, 'off', 0, null
  )
  returning id into v_conversation_id;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (v_conversation_id, v_user_id, 'owner');

  for v_invited in
    select distinct invited.user_id
    from unnest(v_invites) as invited(user_id)
    where invited.user_id is not null and invited.user_id <> v_user_id
  loop
    insert into public.conversation_members (conversation_id, user_id, role)
    values (v_conversation_id, v_invited, 'member')
    on conflict (conversation_id, user_id) do nothing;
  end loop;

  if coalesce(p_e2e_enabled, false) then
    -- Lock compatible devices so they cannot be revoked during initial activation.
    perform 1
    from public.rim_e2e_relay_devices d
    join public.conversation_members cm on cm.user_id = d.user_id
    where cm.conversation_id = v_conversation_id
      and d.status = 'active'
      and d.enabled is true
      and d.registered is true
      and d.protocol_profile = 'OPEN-E2EE-SP1'
    for share of d;

    if exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = v_conversation_id
        and not exists (
          select 1
          from public.rim_e2e_relay_devices d
          where d.user_id = cm.user_id
            and d.status = 'active'
            and d.enabled is true
            and d.registered is true
            and d.protocol_profile = 'OPEN-E2EE-SP1'
        )
    ) then
      raise exception 'Все участники секретной группы должны заранее зарегистрировать совместимое E2E-устройство.'
        using errcode = '55000';
    end if;

    insert into private.rim_e2e_activation_context(transaction_id, scope_type, scope_id, user_id)
    values (pg_catalog.txid_current(), 'group', v_conversation_id, v_user_id);

    update public.conversations
    set e2e_mode = 'required',
        e2e_epoch = 1,
        e2e_protocol = 'OPEN-E2EE-SP1'
    where id = v_conversation_id
      and created_by = v_user_id
      and e2e_mode = 'off';

    if not found then
      raise exception 'e2e_group_creation_activation_failed' using errcode = '40001';
    end if;

    delete from private.rim_e2e_activation_context
    where transaction_id = pg_catalog.txid_current()
      and scope_type = 'group'
      and scope_id = v_conversation_id
      and user_id = v_user_id;
  end if;

  return v_conversation_id;
end
$function$;
