-- RIM Iteration 215 — serialize group ownership and membership mutations.
-- The prior owner-transfer RPC checked ownership before acquiring any row lock. Concurrent
-- transfers/removals could therefore act on stale role state. Lock the parent group first,
-- then re-evaluate authority and target membership inside the same transaction.

begin;

create or replace function public.rim_group_transfer_owner(
  p_conversation_id uuid,
  p_new_owner_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_current_owner uuid;
  v_target_role text;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  if p_new_owner_id is null then
    raise exception 'Новый владелец не указан' using errcode = '22023';
  end if;

  select c.created_by
    into v_current_owner
    from public.conversations c
   where c.id = p_conversation_id
     and c.type = 'group'
   for update;

  if not found or v_current_owner is distinct from v_actor then
    raise exception 'Передать владение может только текущий владелец'
      using errcode = '42501';
  end if;

  select m.role
    into v_target_role
    from public.conversation_members m
   where m.conversation_id = p_conversation_id
     and m.user_id = p_new_owner_id
   for update;

  if not found then
    raise exception 'Новый владелец должен быть участником группы'
      using errcode = '22023';
  end if;

  update public.conversations
     set created_by = p_new_owner_id
   where id = p_conversation_id
     and created_by = v_actor;

  if not found then
    raise exception 'Владелец группы изменился; повторите операцию'
      using errcode = '40001';
  end if;

  update public.conversation_members
     set role = case
       when user_id = p_new_owner_id then 'owner'
       when user_id = v_actor then 'admin'
       else role
     end
   where conversation_id = p_conversation_id
     and user_id in (p_new_owner_id, v_actor);

  return true;
end;
$function$;

create or replace function public.rim_group_remove_member(
  p_conversation_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_group_type text;
  v_target_role text;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  select c.type
    into v_group_type
    from public.conversations c
   where c.id = p_conversation_id
   for update;

  if not found or v_group_type <> 'group' then
    raise exception 'Группа не найдена' using errcode = 'P0002';
  end if;

  if not public.rim_group_can_manage(p_conversation_id) then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;

  select m.role
    into v_target_role
    from public.conversation_members m
   where m.conversation_id = p_conversation_id
     and m.user_id = p_user_id
   for update;

  if not found then
    return false;
  end if;

  if v_target_role = 'owner' then
    raise exception 'Нельзя удалить владельца группы' using errcode = '42501';
  end if;

  delete from public.conversation_members
   where conversation_id = p_conversation_id
     and user_id = p_user_id;

  return found;
end;
$function$;

create or replace function public.rim_group_leave(p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_creator uuid;
  v_group_type text;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  select c.created_by, c.type
    into v_creator, v_group_type
    from public.conversations c
   where c.id = p_conversation_id
   for update;

  if not found or v_group_type <> 'group' then
    raise exception 'Группа не найдена' using errcode = 'P0002';
  end if;

  if v_creator = v_actor then
    raise exception 'Владелец должен передать владение перед выходом'
      using errcode = '42501';
  end if;

  delete from public.conversation_members
   where conversation_id = p_conversation_id
     and user_id = v_actor;

  return found;
end;
$function$;

commit;
