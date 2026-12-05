-- RIM security hardening — manager-only group invite-code retrieval.
-- The invite code is a bearer credential: do not expose it through ordinary
-- conversation-row SELECTs. Managers retrieve it through this authenticated RPC.
-- Column-level SELECT restriction is deployed separately after all client queries
-- stop selecting invite_code directly.

create or replace function public.rim_group_get_invite_code(p_conversation_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_invite_code text;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  if p_conversation_id is null then
    raise exception 'Группа не указана' using errcode = '22023';
  end if;

  if not public.rim_group_can_manage(p_conversation_id) then
    raise exception 'Недостаточно прав для просмотра приглашения' using errcode = '42501';
  end if;

  select c.invite_code
    into v_invite_code
    from public.conversations c
   where c.id = p_conversation_id
     and c.type = 'group';

  if not found then
    raise exception 'Группа не найдена' using errcode = 'P0002';
  end if;

  return v_invite_code;
end;
$function$;

revoke all on function public.rim_group_get_invite_code(uuid) from public;
revoke all on function public.rim_group_get_invite_code(uuid) from anon;
grant execute on function public.rim_group_get_invite_code(uuid) to authenticated;
