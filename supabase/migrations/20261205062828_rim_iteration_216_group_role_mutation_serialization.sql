-- RIM Iteration 216 — serialize group role changes with ownership mutations.
-- Role changes previously authorized against a pre-lock snapshot. Lock the parent group
-- and target membership before rechecking manager authority and owner-role invariants.

begin;

create or replace function public.rim_group_set_member_role(
  p_conversation_id uuid,
  p_user_id uuid,
  p_role text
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

  if p_role is null or p_role not in ('admin', 'member') then
    raise exception 'Допустимые роли: admin, member' using errcode = '22023';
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
    raise exception 'Роль владельца нельзя изменить' using errcode = '42501';
  end if;

  update public.conversation_members
     set role = p_role
   where conversation_id = p_conversation_id
     and user_id = p_user_id;

  return found;
end;
$function$;

commit;
