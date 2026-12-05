-- Serialize E2E pending/required transitions with member removal.
create or replace function public.rim_e2e_request_scope_enable(p_scope_type text, p_scope_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, auth as $function$
declare
  v_user uuid := auth.uid(); v_total integer := 0; v_ready integer := 0;
  v_is_manager boolean := false; v_epoch bigint := 0; v_mode text;
begin
  if v_user is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  if p_scope_id is null or p_scope_type is null or p_scope_type not in ('group', 'private_channel') then
    raise exception 'use_secret_direct_chat_for_direct_scope' using errcode = '22023';
  end if;
  if p_scope_type = 'group' then
    select (c.created_by = v_user or exists (
      select 1 from public.conversation_members m where m.conversation_id = c.id
        and m.user_id = v_user and m.role in ('owner', 'admin')
    )), c.e2e_epoch, c.e2e_mode
    into v_is_manager, v_epoch, v_mode
    from public.conversations c
    where c.id = p_scope_id and c.type = 'group' and c.is_private is true
    for update;
    if not found or not v_is_manager then raise exception 'e2e_requires_private_group_manager' using errcode = '42501'; end if;
    if not exists (select 1 from public.conversation_members where conversation_id = p_scope_id and user_id = v_user) then
      raise exception 'conversation_access_denied' using errcode = '42501';
    end if;
    if v_mode = 'required' then raise exception 'e2e_scope_already_required' using errcode = '23514'; end if;
    select count(distinct user_id) into v_total from public.conversation_members where conversation_id = p_scope_id;
    select count(distinct m.user_id) into v_ready from public.conversation_members m
    where m.conversation_id = p_scope_id and exists (
      select 1 from public.rim_e2e_relay_devices d where d.user_id = m.user_id
        and d.status = 'active' and d.registered = true and d.enabled = true
        and d.protocol_profile = 'OPEN-E2EE-SP1'
    );
    if v_mode = 'off' then
      update public.conversations set e2e_mode = 'pending', e2e_protocol = 'OPEN-E2EE-SP1',
        e2e_epoch = coalesce(e2e_epoch, 0) + 1
      where id = p_scope_id and e2e_mode = 'off' returning e2e_epoch into v_epoch;
    elsif v_mode is distinct from 'pending' then
      raise exception 'invalid_e2e_scope_state' using errcode = '23514';
    end if;
  else
    select (c.owner_id = v_user or exists (
      select 1 from public.channel_members m where m.channel_id = c.id
        and m.user_id = v_user and m.role in ('owner', 'admin', 'moderator')
    )), c.e2e_epoch, c.e2e_mode
    into v_is_manager, v_epoch, v_mode
    from public.channels c where c.id = p_scope_id and c.is_public is false
    for update;
    if not found or not v_is_manager then raise exception 'e2e_requires_private_channel_manager' using errcode = '42501'; end if;
    if not exists (select 1 from public.channel_members where channel_id = p_scope_id and user_id = v_user) then
      raise exception 'channel_access_denied' using errcode = '42501';
    end if;
    if v_mode = 'required' then raise exception 'e2e_scope_already_required' using errcode = '23514'; end if;
    select count(distinct user_id) into v_total from public.channel_members where channel_id = p_scope_id;
    select count(distinct m.user_id) into v_ready from public.channel_members m
    where m.channel_id = p_scope_id and exists (
      select 1 from public.rim_e2e_relay_devices d where d.user_id = m.user_id
        and d.status = 'active' and d.registered = true and d.enabled = true
        and d.protocol_profile = 'OPEN-E2EE-SP1'
    );
    if v_mode = 'off' then
      update public.channels set e2e_mode = 'pending', e2e_protocol = 'OPEN-E2EE-SP1',
        e2e_epoch = coalesce(e2e_epoch, 0) + 1
      where id = p_scope_id and e2e_mode = 'off' returning e2e_epoch into v_epoch;
    elsif v_mode is distinct from 'pending' then
      raise exception 'invalid_e2e_scope_state' using errcode = '23514';
    end if;
  end if;
  if v_epoch is null then raise exception 'e2e_request_state_changed' using errcode = '40001'; end if;
  return jsonb_build_object('scope_type', p_scope_type, 'scope_id', p_scope_id, 'mode', 'pending',
    'epoch', v_epoch, 'members_total', v_total, 'members_ready', v_ready,
    'ready', v_total > 0 and v_total = v_ready,
    'note', 'Pending only. E2E remains inactive until a trusted deployment enables the complete encrypted message path.');
end
$function$;
revoke all on function public.rim_e2e_request_scope_enable(text, uuid) from public, anon;
grant execute on function public.rim_e2e_request_scope_enable(text, uuid) to authenticated;

create or replace function private.rim_guard_e2e_group_member_removal()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_mode text;
begin
  select c.e2e_mode into v_mode from public.conversations c
  where c.id = old.conversation_id and c.type = 'group' for update;
  if v_mode = 'required' then
    raise exception 'e2e_group_member_removal_requires_atomic_key_rotation' using errcode = '42501';
  end if;
  return old;
end
$function$;
revoke all on function private.rim_guard_e2e_group_member_removal() from public, anon, authenticated;

create or replace function private.rim_guard_e2e_private_channel_member_removal()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_mode text;
begin
  select c.e2e_mode into v_mode from public.channels c
  where c.id = old.channel_id and c.is_public is false for update;
  if v_mode = 'required' then
    raise exception 'e2e_private_channel_member_removal_requires_atomic_key_rotation' using errcode = '42501';
  end if;
  return old;
end
$function$;
revoke all on function private.rim_guard_e2e_private_channel_member_removal() from public, anon, authenticated;
