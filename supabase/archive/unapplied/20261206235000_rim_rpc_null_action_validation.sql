-- RIM RPC input-contract hardening
-- Staged proposal only: do not apply to production until isolated PostgreSQL replay
-- and migration-ledger reconciliation are complete.
--
-- CREATE OR REPLACE preserves the existing function owner and ACLs. The function
-- bodies below are based on the read-only production definitions inspected on
-- 2026-12-06; authorization and transaction semantics are otherwise unchanged.

create or replace function public.app_respond_friend_request(
  p_request_id uuid,
  p_action text
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_request public.friend_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Необходима авторизация';
  end if;

  if p_request_id is null then
    raise exception 'Не указана заявка';
  end if;

  if p_action is null or p_action not in ('accept', 'reject') then
    raise exception 'Недопустимое действие';
  end if;

  select *
    into v_request
    from public.friend_requests
   where id = p_request_id
   for update;

  if not found then
    raise exception 'Заявка не найдена';
  end if;

  if v_request.receiver_id <> auth.uid() then
    raise exception 'Нет доступа к этой заявке';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'Заявка уже обработана';
  end if;

  update public.friend_requests
     set status = case
                    when p_action = 'accept' then 'accepted'
                    else 'rejected'
                  end,
         updated_at = now()
   where id = p_request_id;

  if p_action = 'accept' then
    insert into public.user_friends(user_id, friend_id)
    values
      (v_request.sender_id, v_request.receiver_id),
      (v_request.receiver_id, v_request.sender_id)
    on conflict do nothing;
  end if;

  return true;
end;
$function$;

create or replace function public.rim_channel_moderate_member(
  p_channel_id uuid,
  p_user_id uuid,
  p_action text,
  p_reason text default null::text,
  p_duration_hours integer default null::integer
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner uuid;
  v_role text;
  v_expires timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Необходима авторизация';
  end if;

  if p_channel_id is null then
    raise exception 'Не указан канал';
  end if;

  if p_user_id is null then
    raise exception 'Не указан пользователь';
  end if;

  if p_action is null or p_action not in ('ban', 'mute', 'kick', 'unban', 'unmute') then
    raise exception 'Неизвестное действие модерации';
  end if;

  select owner_id
    into v_owner
    from public.channels
   where id = p_channel_id
   for update;

  if v_owner is null then
    raise exception 'Канал не найден';
  end if;

  select role
    into v_role
    from public.channel_members
   where channel_id = p_channel_id
     and user_id = auth.uid()
   for update;

  if v_owner <> auth.uid()
     and coalesce(v_role, '') not in ('admin', 'moderator')
     and not exists (
       select 1
         from public.app_user_roles r
        where r.user_id = auth.uid()
          and r.role = 'superadmin'
     ) then
    raise exception 'Недостаточно прав: требуется администратор канала';
  end if;

  if p_user_id = v_owner then
    raise exception 'Нельзя применять модерацию к владельцу канала';
  end if;

  if p_action in ('ban', 'mute') then
    if p_action = 'mute' then
      if p_duration_hours is null
         or p_duration_hours < 1
         or p_duration_hours > 8760 then
        raise exception 'Срок мута должен быть от 1 часа до 365 дней';
      end if;
      v_expires := now() + make_interval(hours => p_duration_hours);
    else
      v_expires := null;
    end if;

    insert into public.channel_member_moderation(
      channel_id, user_id, action, reason, expires_at, created_by, updated_at
    )
    values (
      p_channel_id, p_user_id, p_action, left(coalesce(p_reason, ''), 500),
      v_expires, auth.uid(), now()
    )
    on conflict (channel_id, user_id)
    do update set
      action = excluded.action,
      reason = excluded.reason,
      expires_at = excluded.expires_at,
      created_by = excluded.created_by,
      updated_at = now();

    if p_action = 'ban' then
      delete from public.channel_members
       where channel_id = p_channel_id
         and user_id = p_user_id;
    end if;
  elsif p_action = 'kick' then
    delete from public.channel_members
     where channel_id = p_channel_id
       and user_id = p_user_id;
  elsif p_action = 'unban' then
    delete from public.channel_member_moderation
     where channel_id = p_channel_id
       and user_id = p_user_id
       and action = 'ban';
  elsif p_action = 'unmute' then
    delete from public.channel_member_moderation
     where channel_id = p_channel_id
       and user_id = p_user_id
       and action = 'mute';
  end if;
end;
$function$;
