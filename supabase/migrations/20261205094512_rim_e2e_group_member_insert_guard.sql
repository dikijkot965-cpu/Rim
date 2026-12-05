-- Protect E2E group membership inserts and preserve atomic secret-group creation.
create or replace function private.rim_guard_e2e_group_member_add()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_type text; v_mode text;
begin
  select c.type, c.e2e_mode into v_type, v_mode
  from public.conversations c where c.id = new.conversation_id for update;
  if not found then raise exception 'conversation_not_found' using errcode = 'P0002'; end if;
  if v_type = 'group' and coalesce(v_mode, 'off') in ('pending', 'required') then
    if exists (select 1 from public.conversation_members m
      where m.conversation_id = new.conversation_id and m.user_id = new.user_id) then
      return new;
    end if;
    raise exception 'e2e_group_member_add_requires_device_verification' using errcode = '42501';
  end if;
  return new;
end
$function$;
revoke all on function private.rim_guard_e2e_group_member_add() from public, anon, authenticated;
drop trigger if exists rim_guard_e2e_group_member_add on public.conversation_members;
create trigger rim_guard_e2e_group_member_add before insert on public.conversation_members
for each row execute function private.rim_guard_e2e_group_member_add();

create or replace function public.rim_create_group_chat_v2(
  p_title text, p_invited_users uuid[] default array[]::uuid[], p_is_private boolean default true,
  p_avatar_path text default null, p_e2e_enabled boolean default false
)
returns uuid language plpgsql security definer set search_path to '' as $function$
declare
  v_user_id uuid := auth.uid(); v_title text := trim(coalesce(p_title, ''));
  v_conversation_id uuid; v_invited uuid;
  v_invites uuid[] := coalesce(p_invited_users, array[]::uuid[]);
  v_is_private boolean := coalesce(p_is_private, true);
begin
  if v_user_id is null then raise exception 'Требуется вход в РИМ.' using errcode = '42501'; end if;
  if char_length(v_title) not between 1 and 60 then raise exception 'Название группы должно содержать от 1 до 60 символов.'; end if;
  if coalesce(p_e2e_enabled, false) and not v_is_private then
    raise exception 'Секретная группа обязательно должна быть приватной.' using errcode = '22023';
  end if;
  if cardinality(v_invites) > 49 then raise exception 'Максимум 49 приглашённых пользователей.'; end if;
  if p_avatar_path is not null and p_avatar_path !~ ('^' || v_user_id::text || '/groups/[A-Za-z0-9._-]{1,180}$') then
    raise exception 'Недопустимый путь аватара группы.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_invites) as invited(user_id)
    where invited.user_id is not null and invited.user_id <> v_user_id
      and not exists (select 1 from public.profiles p where p.id = invited.user_id)) then
    raise exception 'Один из приглашённых пользователей не найден.';
  end if;

  insert into public.conversations(type,title,created_by,is_private,avatar_path,e2e_mode,e2e_epoch,e2e_protocol)
  values('group',v_title,v_user_id,v_is_private,p_avatar_path,'off',0,null)
  returning id into v_conversation_id;

  insert into public.conversation_members(conversation_id,user_id,role)
  values(v_conversation_id,v_user_id,'owner');

  for v_invited in
    select distinct invited.user_id from unnest(v_invites) as invited(user_id)
    where invited.user_id is not null and invited.user_id <> v_user_id
  loop
    insert into public.conversation_members(conversation_id,user_id,role)
    values(v_conversation_id,v_invited,'member')
    on conflict(conversation_id,user_id) do nothing;
  end loop;

  if coalesce(p_e2e_enabled,false) then
    insert into private.rim_e2e_activation_context(transaction_id,scope_type,scope_id,user_id)
    values(pg_catalog.txid_current(),'group',v_conversation_id,v_user_id);
    update public.conversations set e2e_mode='required',e2e_epoch=1,e2e_protocol='OPEN-E2EE-SP1'
    where id=v_conversation_id and created_by=v_user_id and e2e_mode='off';
    if not found then raise exception 'e2e_group_creation_activation_failed' using errcode='40001'; end if;
    delete from private.rim_e2e_activation_context
    where transaction_id=pg_catalog.txid_current() and scope_type='group'
      and scope_id=v_conversation_id and user_id=v_user_id;
  end if;
  return v_conversation_id;
end
$function$;
revoke all on function public.rim_create_group_chat_v2(text,uuid[],boolean,text,boolean) from public, anon;
grant execute on function public.rim_create_group_chat_v2(text,uuid[],boolean,text,boolean) to authenticated;
