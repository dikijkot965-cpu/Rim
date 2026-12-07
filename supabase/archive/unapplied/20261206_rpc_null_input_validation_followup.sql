-- Follow-up NULL-contract hardening for SECURITY DEFINER RPCs.
-- Archived proposal only. Do not apply to production until replayed on an isolated
-- database and compared against the live function ACL/owner/search_path contracts.
-- CREATE OR REPLACE preserves existing owner and ACLs.

create or replace function public.rim_admin_update_user_role(
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.app_user_roles r
       where r.user_id = auth.uid() and r.role = 'superadmin'
     ) then
    raise exception 'Доступ только для суперадминистратора';
  end if;

  if p_user_id is null then
    raise exception 'Пользователь не указан';
  end if;

  if p_role is null or p_role not in ('user', 'moderator', 'admin', 'superadmin') then
    raise exception 'Недопустимая роль';
  end if;

  if p_user_id = auth.uid() and p_role <> 'superadmin' then
    raise exception 'Нельзя снять собственные права суперадминистратора';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'Пользователь не найден';
  end if;

  insert into public.app_user_roles(user_id, role, permissions)
  values (p_user_id, p_role, '{}'::jsonb)
  on conflict (user_id) do update set role = excluded.role;
end;
$function$;

create or replace function public.rim_channel_set_member_role(
  p_channel_id uuid,
  p_user_id uuid,
  p_role text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Требуется вход';
  end if;

  if p_channel_id is null then
    raise exception 'Канал не указан';
  end if;

  if p_user_id is null then
    raise exception 'Пользователь не указан';
  end if;

  if p_role is null or p_role not in ('admin', 'editor', 'subscriber') then
    raise exception 'Недопустимая роль';
  end if;

  select c.owner_id
    into v_owner_id
    from public.channels c
   where c.id = p_channel_id
   for update;

  if v_owner_id is null
     or (
       v_owner_id <> auth.uid()
       and not exists (
         select 1 from public.app_user_roles r
         where r.user_id = auth.uid() and r.role = 'superadmin'
       )
     ) then
    raise exception 'Назначать роли может только владелец канала или суперадминистратор';
  end if;

  if p_user_id = v_owner_id then
    raise exception 'Нельзя изменить роль владельца канала';
  end if;

  update public.channel_members
     set role = p_role
   where channel_id = p_channel_id
     and user_id = p_user_id;

  return found;
end;
$function$;

create or replace function public.rim_bot_request_runtime(
  p_bot_id uuid,
  p_desired_state text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  if p_bot_id is null then
    raise exception 'bot_id_required' using errcode = '22023';
  end if;

  if p_desired_state is null or p_desired_state not in ('running', 'stopped') then
    raise exception 'invalid_state' using errcode = '22023';
  end if;

  select owner_id
    into v_owner
    from public.rim_bots
   where id = p_bot_id
     and owner_id = auth.uid()
     and is_active = true;

  if v_owner is null then
    raise exception 'bot_not_found' using errcode = 'P0002';
  end if;

  insert into public.rim_bot_runtime_state(
    bot_id, owner_id, desired_state, actual_state, updated_at
  )
  values (
    p_bot_id, v_owner, p_desired_state,
    case when p_desired_state = 'running' then 'queued' else 'stopped' end,
    now()
  )
  on conflict (bot_id) do update set
    desired_state = excluded.desired_state,
    actual_state = case when excluded.desired_state = 'running' then 'queued' else 'stopped' end,
    updated_at = now();

  return jsonb_build_object(
    'bot_id', p_bot_id,
    'desired_state', p_desired_state,
    'accepted', true
  );
end;
$function$;


-- Private/E2E channel invite hardening. A bearer invite must not bypass the
-- device-readiness/activation workflow after a channel enters pending/required.
create or replace function public.rim_channel_join_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_channel_id uuid;
  v_invite_id uuid;
  v_revoked boolean;
  v_expires_at timestamptz;
  v_max_uses integer;
  v_uses_count integer;
  v_e2e_mode text;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;
  if p_code is null or pg_catalog.length(p_code) not between 1 and 128 then
    raise exception 'Недействительный код приглашения' using errcode = '22023';
  end if;

  select i.channel_id, i.id, i.revoked, i.expires_at, i.max_uses, i.uses_count
    into v_channel_id, v_invite_id, v_revoked, v_expires_at, v_max_uses, v_uses_count
  from public.channel_invite_links i
  where i.invite_code = p_code
  for update;

  if not found then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_channel_id::text || ':' || v_actor::text, 0)
  );

  select c.e2e_mode
    into v_e2e_mode
  from public.channels c
  where c.id = v_channel_id
  for update;

  if not found then
    raise exception 'Канал не найден' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.channel_member_moderation m
    where m.channel_id = v_channel_id and m.user_id = v_actor and m.action = 'ban'
      and (m.expires_at is null or m.expires_at > pg_catalog.statement_timestamp())
  ) then
    raise exception 'Доступ к каналу ограничен администрацией' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.channel_members m
    where m.channel_id = v_channel_id and m.user_id = v_actor
  ) then
    return v_channel_id;
  end if;

  if coalesce(v_e2e_mode, 'off') in ('pending', 'required') then
    raise exception 'Для вступления в E2E-канал требуется отдельная процедура проверки устройств'
      using errcode = '42501';
  end if;

  if v_revoked
     or (v_expires_at is not null and v_expires_at <= pg_catalog.statement_timestamp())
     or (v_max_uses is not null and v_uses_count >= v_max_uses) then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  update public.channel_invite_links i
     set uses_count = i.uses_count + 1
   where i.id = v_invite_id
     and i.revoked is false
     and (i.expires_at is null or i.expires_at > pg_catalog.statement_timestamp())
     and (i.max_uses is null or i.uses_count < i.max_uses);

  if not found then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  insert into public.channel_members(channel_id, user_id, role)
  values (v_channel_id, v_actor, 'subscriber')
  on conflict (channel_id, user_id) do nothing;

  return v_channel_id;
end;
$function$;
