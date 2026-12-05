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
