-- RIM Iteration 210 — staged channel invite redemption hardening.
-- STATUS: UNAPPLIED. Keep under supabase/archive/unapplied/ until isolated-branch validation.
-- Fixes invite-use exhaustion by repeat callers and aligns invite redemption with channel bans.

create or replace function public.rim_channel_join_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_channel_id uuid;
  v_invite_id uuid;
  v_revoked boolean;
  v_expires_at timestamptz;
  v_max_uses integer;
  v_uses_count integer;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  if p_code is null or pg_catalog.length(p_code) not between 1 and 128 then
    raise exception 'Недействительный код приглашения' using errcode = '22023';
  end if;

  -- Serialize redemptions of this invite and protect the usage counter.
  select i.channel_id, i.id, i.revoked, i.expires_at, i.max_uses, i.uses_count
    into v_channel_id, v_invite_id, v_revoked, v_expires_at, v_max_uses, v_uses_count
  from public.channel_invite_links i
  where i.invite_code = p_code
  for update;

  if not found then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  -- Different invite codes for the same actor/channel must also serialize.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_channel_id::text || ':' || v_actor::text, 0)
  );

  -- Match rim_channel_join(): a live ban must block every join path.
  if exists (
    select 1
    from public.channel_member_moderation m
    where m.channel_id = v_channel_id
      and m.user_id = v_actor
      and m.action = 'ban'
      and (m.expires_at is null or m.expires_at > pg_catalog.statement_timestamp())
  ) then
    raise exception 'Доступ к каналу ограничен администрацией' using errcode = '42501';
  end if;

  -- An existing member can safely retry without consuming another invite use.
  if exists (
    select 1
    from public.channel_members m
    where m.channel_id = v_channel_id and m.user_id = v_actor
  ) then
    return v_channel_id;
  end if;

  if v_revoked
     or (v_expires_at is not null and v_expires_at <= pg_catalog.statement_timestamp())
     or (v_max_uses is not null and v_uses_count >= v_max_uses) then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  -- The invite row is still locked; retain the validity predicate as a final guard.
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


-- Keep private-group invite redemption aligned with the public join guard:
-- banned members cannot re-enter, and E2E scopes cannot gain an unprovisioned member.
create or replace function public.rim_group_join_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_group_id uuid;
  v_e2e_mode text;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;
  if p_code is null or pg_catalog.length(p_code) not between 1 and 128 then
    raise exception 'Ссылка приглашения недействительна' using errcode = '22023';
  end if;

  -- The group row lock serializes invite/public/admin membership-add paths.
  select c.id, c.e2e_mode
    into v_group_id, v_e2e_mode
  from public.conversations c
  where c.type = 'group' and c.invite_code = p_code
  for update;

  if not found then
    raise exception 'Ссылка приглашения недействительна или отозвана' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.rim_zladen_bans b
    where b.conversation_id = v_group_id and b.user_id = v_actor
  ) then
    raise exception 'Вам запрещено вступать в эту группу' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.conversation_members m
    where m.conversation_id = v_group_id and m.user_id = v_actor
  ) then
    return v_group_id;
  end if;

  if coalesce(v_e2e_mode, 'off') in ('pending', 'required') then
    raise exception 'Для вступления в E2E-группу требуется отдельная процедура проверки устройств' using errcode = '42501';
  end if;

  insert into public.conversation_members(conversation_id, user_id, role)
  values (v_group_id, v_actor, 'member')
  on conflict (conversation_id, user_id) do nothing;

  return v_group_id;
end;
$function$;

-- Administrative adds must obey the same ban and E2E-membership invariants.
create or replace function public.rim_group_add_member(p_conversation_id uuid, p_username text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_e2e_mode text;
  v_target uuid;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  select c.e2e_mode
    into v_e2e_mode
  from public.conversations c
  where c.id = p_conversation_id and c.type = 'group'
  for update;

  if not found then
    raise exception 'Группа не найдена' using errcode = 'P0002';
  end if;

  if not public.rim_group_can_manage(p_conversation_id) then
    raise exception 'Недостаточно прав для добавления участников' using errcode = '42501';
  end if;

  select p.id
    into v_target
  from public.profiles p
  where lower(p.username) = lower(trim(both '@' from p_username));

  if v_target is null then
    raise exception 'Пользователь не найден' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.rim_zladen_bans b
    where b.conversation_id = p_conversation_id and b.user_id = v_target
  ) then
    raise exception 'Пользователю запрещено вступать в эту группу' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = v_target
  ) then
    return v_target;
  end if;

  if coalesce(v_e2e_mode, 'off') in ('pending', 'required') then
    raise exception 'Нельзя добавлять участников в E2E-группу без процедуры проверки устройств' using errcode = '42501';
  end if;

  insert into public.conversation_members(conversation_id, user_id, role)
  values (p_conversation_id, v_target, 'member')
  on conflict (conversation_id, user_id) do nothing;

  return v_target;
end;
$function$;


-- Share the actor/channel advisory lock with the ordinary public-channel join path.
-- This prevents a concurrent ordinary join from racing an invite redemption and wasting
-- a limited invite use after the membership row has already been created.
create or replace function public.rim_channel_join(p_channel_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_public boolean;
  v_owner uuid;
begin
  if v_actor is null then
    raise exception 'Необходима авторизация' using errcode = '28000';
  end if;
  if p_channel_id is null then
    raise exception 'Канал не указан' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_channel_id::text || ':' || v_actor::text, 0)
  );

  select c.is_public, c.owner_id
    into v_public, v_owner
  from public.channels c
  where c.id = p_channel_id;

  if v_owner is null then
    raise exception 'Канал не найден' using errcode = 'P0002';
  end if;
  if not coalesce(v_public, false) and v_owner <> v_actor then
    raise exception 'Канал закрытый: требуется приглашение' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.channel_member_moderation m
    where m.channel_id = p_channel_id
      and m.user_id = v_actor
      and m.action = 'ban'
      and (m.expires_at is null or m.expires_at > pg_catalog.statement_timestamp())
  ) then
    raise exception 'Доступ к каналу ограничен администрацией' using errcode = '42501';
  end if;

  insert into public.channel_members(channel_id, user_id, role)
  values (p_channel_id, v_actor, 'subscriber')
  on conflict (channel_id, user_id) do nothing;
end;
$function$;
