CREATE OR REPLACE FUNCTION public.start_direct_chat(other_user uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  current_user_id uuid;
  new_conversation_id uuid;
  pair_key text;
begin
  current_user_id := auth.uid();

  if current_user_id is null then
    raise exception 'Необходима авторизация' using errcode = '42501';
  end if;

  if other_user is null then
    raise exception 'Пользователь не указан' using errcode = '22023';
  end if;

  if other_user = current_user_id then
    raise exception 'Нельзя создать чат с самим собой';
  end if;

  if not exists (
    select 1
    from public.profiles
    where id = other_user
  ) then
    raise exception 'Пользователь не найден';
  end if;

  -- Match the message-write trigger: a block in either direction prevents
  -- creating a new direct conversation, not only sending its first message.
  if exists (
    select 1
    from public.user_blocks b
    where (b.blocker_id = current_user_id and b.blocked_id = other_user)
       or (b.blocker_id = other_user and b.blocked_id = current_user_id)
  ) then
    raise exception 'DIRECT_MESSAGE_BLOCKED' using errcode = '42501';
  end if;

  pair_key := least(current_user_id::text, other_user::text)
    || '_' ||
    greatest(current_user_id::text, other_user::text);

  insert into public.conversations (type, direct_key)
  values ('direct', pair_key)
  on conflict (direct_key) do nothing
  returning id into new_conversation_id;

  if new_conversation_id is null then
    select id
      into new_conversation_id
      from public.conversations
     where direct_key = pair_key;
  end if;

  insert into public.conversation_members (conversation_id, user_id)
  values
    (new_conversation_id, current_user_id),
    (new_conversation_id, other_user)
  on conflict do nothing;

  return new_conversation_id;
end;
$function$;
