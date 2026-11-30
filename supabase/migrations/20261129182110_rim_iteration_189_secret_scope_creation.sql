-- Iteration 189: create secret groups/channels as E2E-required from the first row.
-- The RPCs remain SECURITY INVOKER; existing RLS policies are the authorization boundary.

drop function if exists public.rim_create_group_chat(text, uuid[], boolean, text);
drop function if exists public.rim_create_channel(text, text, text, boolean, text);

create function public.rim_create_group_chat(
  p_title text,
  p_invited_users uuid[] default array[]::uuid[],
  p_is_private boolean default true,
  p_avatar_path text default null,
  p_e2e_enabled boolean default false
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_title text := trim(coalesce(p_title, ''));
  v_conversation_id uuid;
  v_invited uuid;
  v_invites uuid[] := coalesce(p_invited_users, array[]::uuid[]);
  v_is_private boolean := coalesce(p_is_private, true);
  v_e2e_mode text := case when coalesce(p_e2e_enabled, false) then 'required' else 'off' end;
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

  insert into public.conversations (
    type, title, created_by, is_private, avatar_path, e2e_mode, e2e_epoch, e2e_protocol
  )
  values (
    'group', v_title, v_user_id, v_is_private, p_avatar_path,
    v_e2e_mode,
    case when coalesce(p_e2e_enabled, false) then 1 else 0 end,
    case when coalesce(p_e2e_enabled, false) then 'OPEN-E2EE-SP1' else null end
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

  return v_conversation_id;
end;
$$;

revoke all on function public.rim_create_group_chat(text, uuid[], boolean, text, boolean) from public, anon;
grant execute on function public.rim_create_group_chat(text, uuid[], boolean, text, boolean) to authenticated;

comment on function public.rim_create_group_chat(text, uuid[], boolean, text, boolean) is
  'Atomically creates a group and its members. Secret groups are private and E2E-required from creation; function runs as invoker under RLS.';

create function public.rim_create_channel(
  p_title text,
  p_description text default '',
  p_username text default null,
  p_is_public boolean default true,
  p_avatar_path text default null,
  p_e2e_enabled boolean default false
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_title text := trim(coalesce(p_title, ''));
  v_description text := trim(coalesce(p_description, ''));
  v_username text := nullif(lower(trim(coalesce(p_username, ''))), '');
  v_channel_id uuid;
  v_is_public boolean := coalesce(p_is_public, true);
begin
  if v_user_id is null then
    raise exception 'Требуется вход в РИМ.' using errcode = '42501';
  end if;
  if char_length(v_title) not between 1 and 80 then
    raise exception 'Название канала должно содержать от 1 до 80 символов.';
  end if;
  if char_length(v_description) > 1000 then
    raise exception 'Описание канала не должно превышать 1000 символов.';
  end if;
  if coalesce(p_e2e_enabled, false) and v_is_public then
    raise exception 'Секретный канал обязательно должен быть закрытым.' using errcode = '22023';
  end if;
  if v_username is not null and v_username !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Username канала должен содержать 3–24 символа: латинские буквы, цифры и подчёркивание.';
  end if;
  if p_avatar_path is not null
     and p_avatar_path !~ ('^' || v_user_id::text || '/channels/[A-Za-z0-9._-]{1,180}$') then
    raise exception 'Недопустимый путь аватара канала.' using errcode = '42501';
  end if;

  insert into public.channels (
    title, description, owner_id, is_public, catalog_visible, username, avatar_path,
    e2e_mode, e2e_epoch, e2e_protocol
  )
  values (
    v_title, v_description, v_user_id, v_is_public,
    v_is_public, v_username, p_avatar_path,
    case when coalesce(p_e2e_enabled, false) then 'required' else 'off' end,
    case when coalesce(p_e2e_enabled, false) then 1 else 0 end,
    case when coalesce(p_e2e_enabled, false) then 'OPEN-E2EE-SP1' else null end
  )
  returning id into v_channel_id;

  insert into public.channel_members (channel_id, user_id, role)
  values (v_channel_id, v_user_id, 'admin');

  return v_channel_id;
end;
$$;

revoke all on function public.rim_create_channel(text, text, text, boolean, text, boolean) from public, anon;
grant execute on function public.rim_create_channel(text, text, text, boolean, text, boolean) to authenticated;

comment on function public.rim_create_channel(text, text, text, boolean, text, boolean) is
  'Atomically creates a public/private channel. Secret channels are private and E2E-required from creation; function runs as invoker under RLS.';
