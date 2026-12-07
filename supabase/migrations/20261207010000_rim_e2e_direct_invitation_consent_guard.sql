-- Enforce explicit recipient consent for secret direct conversations.
-- The existing acceptance table is the authoritative acceptance record.
-- Pending invitations remain encrypted-only and cannot accept any chat message
-- until the recipient has accepted. Cancellation/decline deletes only the
-- still-pending conversation; accepted conversations are never deleted here.

create or replace function public.rim_e2e_get_direct_invitation_status(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_actor uuid := auth.uid();
  v_creator uuid;
  v_peer uuid;
  v_accepted_at timestamptz;
  v_has_unexpired_pair_relay_envelopes boolean := false;
  v_has_messages boolean := false;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select c.created_by
    into v_creator
  from public.conversations c
  where c.id = p_conversation_id
    and c.type = 'direct'
    and c.is_secret is true
    and c.e2e_mode = 'required'
    and exists (
      select 1 from public.conversation_members mine
      where mine.conversation_id = c.id and mine.user_id = v_actor
    );

  if v_creator is null then
    raise exception 'secret_direct_conversation_not_found' using errcode = 'P0002';
  end if;

  select m.user_id
    into v_peer
  from public.conversation_members m
  where m.conversation_id = p_conversation_id
    and m.user_id <> v_creator
  order by m.user_id
  limit 1;

  if v_peer is null
     or (select count(*) from public.conversation_members m where m.conversation_id = p_conversation_id) <> 2
     or not exists (
       select 1 from public.conversation_members creator_member
       where creator_member.conversation_id = p_conversation_id
         and creator_member.user_id = v_creator
     ) then
    raise exception 'secret_direct_membership_invalid' using errcode = '22023';
  end if;

  if v_actor <> v_creator and v_actor <> v_peer then
    raise exception 'conversation_access_denied' using errcode = '42501';
  end if;

  select a.accepted_at
    into v_accepted_at
  from public.rim_e2e_direct_invitation_acceptances a
  where a.conversation_id = p_conversation_id
    and a.user_id = v_peer;

  select exists (
    select 1
    from public.rim_e2e_relay_envelopes e
    where e.expires_at > now()
      and (
        (e.sender_user_id = v_creator and e.target_user_id = v_peer)
        or (e.sender_user_id = v_peer and e.target_user_id = v_creator)
      )
  ) into v_has_unexpired_pair_relay_envelopes;

  select exists (
    select 1 from public.chat_messages m
    where m.conversation_id = p_conversation_id
  ) into v_has_messages;

  return jsonb_build_object(
    'conversation_id', p_conversation_id,
    'created_by', v_creator,
    'peer_user_id', v_peer,
    'accepted', v_accepted_at is not null,
    'accepted_at', v_accepted_at,
    'has_unexpired_pair_relay_envelopes', v_has_unexpired_pair_relay_envelopes,
    'has_messages', v_has_messages,
    'can_accept', v_actor = v_peer and v_accepted_at is null,
    'can_cancel', v_actor = v_creator and v_accepted_at is null and not v_has_unexpired_pair_relay_envelopes and not v_has_messages,
    'can_decline', v_actor = v_peer and v_accepted_at is null and not v_has_unexpired_pair_relay_envelopes and not v_has_messages
  );
end;
$function$;

revoke all on function public.rim_e2e_get_direct_invitation_status(uuid) from public, anon;
grant execute on function public.rim_e2e_get_direct_invitation_status(uuid) to authenticated;

create or replace function public.rim_e2e_accept_direct_invitation(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_actor uuid := auth.uid();
  v_creator uuid;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select c.created_by
    into v_creator
  from public.conversations c
  where c.id = p_conversation_id
    and c.type = 'direct'
    and c.is_secret is true
    and c.e2e_mode = 'required'
    and c.created_by <> v_actor
    and exists (
      select 1 from public.conversation_members mine
      where mine.conversation_id = c.id and mine.user_id = v_actor
    )
  for update;

  if v_creator is null then
    raise exception 'direct_e2e_invitation_not_found' using errcode = 'P0002';
  end if;

  if (select count(*) from public.conversation_members m where m.conversation_id = p_conversation_id) <> 2
     or not exists (
       select 1 from public.conversation_members peer
       where peer.conversation_id = p_conversation_id and peer.user_id = v_creator
     ) then
    raise exception 'secret_direct_membership_invalid' using errcode = '22023';
  end if;

  insert into public.rim_e2e_direct_invitation_acceptances(conversation_id, user_id)
  values (p_conversation_id, v_actor)
  on conflict (conversation_id, user_id) do nothing;

  return public.rim_e2e_get_direct_invitation_status(p_conversation_id);
end;
$function$;

create or replace function public.rim_e2e_cancel_direct_invitation(p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_actor uuid := auth.uid();
  v_creator uuid;
  v_peer uuid;
  v_deleted integer := 0;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select c.created_by
    into v_creator
  from public.conversations c
  where c.id = p_conversation_id
    and c.type = 'direct'
    and c.is_secret is true
    and c.e2e_mode = 'required'
    and exists (
      select 1 from public.conversation_members mine
      where mine.conversation_id = c.id and mine.user_id = v_actor
    )
  for update;

  if v_creator is null then
    raise exception 'direct_e2e_invitation_not_found' using errcode = 'P0002';
  end if;
  if v_creator <> v_actor then
    raise exception 'not_direct_e2e_invitation_creator' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.rim_e2e_direct_invitation_acceptances a
    where a.conversation_id = p_conversation_id and a.user_id <> v_creator
  ) then
    raise exception 'direct_e2e_invitation_already_accepted' using errcode = '55000';
  end if;
  if exists (select 1 from public.chat_messages m where m.conversation_id = p_conversation_id) then
    raise exception 'direct_e2e_invitation_has_messages' using errcode = '55000';
  end if;

  select m.user_id into v_peer
  from public.conversation_members m
  where m.conversation_id = p_conversation_id and m.user_id <> v_creator
  limit 1;

  if v_peer is null
     or (select count(*) from public.conversation_members m where m.conversation_id = p_conversation_id) <> 2 then
    raise exception 'secret_direct_membership_invalid' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.rim_e2e_relay_envelopes e
    where e.expires_at > now()
      and (
        (e.sender_user_id = v_creator and e.target_user_id = v_peer)
        or (e.sender_user_id = v_peer and e.target_user_id = v_creator)
      )
  ) then
    raise exception 'direct_e2e_invitation_has_relay_envelopes' using errcode = '55000';
  end if;

  delete from public.conversations
  where id = p_conversation_id and type = 'direct'
    and is_secret is true and e2e_mode = 'required';
  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$function$;

create or replace function public.rim_e2e_decline_direct_invitation(p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_actor uuid := auth.uid();
  v_creator uuid;
  v_peer uuid;
  v_deleted integer := 0;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select c.created_by
    into v_creator
  from public.conversations c
  where c.id = p_conversation_id
    and c.type = 'direct'
    and c.is_secret is true
    and c.e2e_mode = 'required'
    and c.created_by <> v_actor
    and exists (
      select 1 from public.conversation_members mine
      where mine.conversation_id = c.id and mine.user_id = v_actor
    )
  for update;

  if v_creator is null then
    raise exception 'direct_e2e_invitation_not_found' using errcode = 'P0002';
  end if;

  select m.user_id
    into v_peer
  from public.conversation_members m
  where m.conversation_id = p_conversation_id and m.user_id <> v_creator
  limit 1;

  if v_peer is distinct from v_actor
     or (select count(*) from public.conversation_members m where m.conversation_id = p_conversation_id) <> 2
     or not exists (
       select 1 from public.conversation_members creator_member
       where creator_member.conversation_id = p_conversation_id
         and creator_member.user_id = v_creator
     ) then
    raise exception 'secret_direct_membership_invalid' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.rim_e2e_direct_invitation_acceptances a
    where a.conversation_id = p_conversation_id and a.user_id = v_actor
  ) then
    raise exception 'direct_e2e_invitation_already_accepted' using errcode = '55000';
  end if;
  if exists (select 1 from public.chat_messages m where m.conversation_id = p_conversation_id) then
    raise exception 'direct_e2e_invitation_has_messages' using errcode = '55000';
  end if;

  if exists (
    select 1 from public.rim_e2e_relay_envelopes e
    where e.expires_at > now()
      and (
        (e.sender_user_id = v_creator and e.target_user_id = v_peer)
        or (e.sender_user_id = v_peer and e.target_user_id = v_creator)
      )
  ) then
    raise exception 'direct_e2e_invitation_has_relay_envelopes' using errcode = '55000';
  end if;

  delete from public.conversations
  where id = p_conversation_id and type = 'direct'
    and is_secret is true and e2e_mode = 'required';
  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$function$;

create or replace function private.rim_guard_secret_direct_invitation_message()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_creator uuid;
  v_mode text;
begin
  select c.created_by, c.e2e_mode
    into v_creator, v_mode
  from public.conversations c
  where c.id = new.conversation_id
    and c.type = 'direct'
    and c.is_secret is true
  for share;

  if not found then
    return new;
  end if;

  if v_mode is distinct from 'required' then
    raise exception 'secret_direct_e2e_mode_invalid'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.rim_e2e_direct_invitation_acceptances a
    where a.conversation_id = new.conversation_id
      and a.user_id <> v_creator
  ) then
    raise exception 'secret_direct_invitation_pending'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

revoke all on function public.rim_e2e_accept_direct_invitation(uuid) from public, anon;
revoke all on function public.rim_e2e_cancel_direct_invitation(uuid) from public, anon;
revoke all on function public.rim_e2e_decline_direct_invitation(uuid) from public, anon;
revoke all on function private.rim_guard_secret_direct_invitation_message() from public, anon, authenticated;

grant execute on function public.rim_e2e_accept_direct_invitation(uuid) to authenticated;
grant execute on function public.rim_e2e_cancel_direct_invitation(uuid) to authenticated;
grant execute on function public.rim_e2e_decline_direct_invitation(uuid) to authenticated;

drop trigger if exists rim_guard_secret_direct_invitation_message on public.chat_messages;
create trigger rim_guard_secret_direct_invitation_message
before insert or update of body, encryption_version, encrypted_payload, conversation_id on public.chat_messages
for each row execute function private.rim_guard_secret_direct_invitation_message();


-- Do not expose device readiness or permit Signal relay traffic for an
-- unaccepted direct invitation. Group and private-channel behavior is unchanged.
create or replace function public.rim_e2e_get_scope_device_readiness(p_scope_type text, p_scope_id uuid)
returns table(user_id uuid, status text, protocol_profile text)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_actor uuid := auth.uid();
  v_conversation_type text;
  v_is_private boolean;
  v_is_secret boolean;
  v_is_public boolean;
  v_e2e_mode text;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_scope_id is null or p_scope_type is null
     or p_scope_type not in ('direct', 'group', 'private_channel') then
    raise exception 'invalid_e2e_scope' using errcode = '22023';
  end if;

  if p_scope_type in ('direct', 'group') then
    select c.type, c.is_private, c.is_secret, c.e2e_mode
      into v_conversation_type, v_is_private, v_is_secret, v_e2e_mode
    from public.conversations c
    where c.id = p_scope_id;

    if not found or v_conversation_type <> p_scope_type then
      raise exception 'e2e_scope_not_found' using errcode = 'P0002';
    end if;
    if p_scope_type = 'group' and v_is_private is not true then
      raise exception 'e2e_requires_private_group' using errcode = '42501';
    end if;
    if p_scope_type = 'direct' and v_is_secret is not true then
      raise exception 'e2e_requires_secret_direct_chat' using errcode = '42501';
    end if;
    if p_scope_type = 'direct' and v_e2e_mode is distinct from 'required' then
      raise exception 'secret_direct_e2e_mode_invalid' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = p_scope_id and cm.user_id = v_actor
    ) then
      raise exception 'conversation_access_denied' using errcode = '42501';
    end if;
    if p_scope_type = 'direct' then
      if (select count(*) from public.conversation_members cm where cm.conversation_id = p_scope_id) <> 2 then
        raise exception 'invalid_direct_membership' using errcode = '22023';
      end if;
      if not exists (
        select 1
        from public.rim_e2e_direct_invitation_acceptances a
        join public.conversations c on c.id = a.conversation_id
        where a.conversation_id = p_scope_id and a.user_id <> c.created_by
      ) then
        raise exception 'direct_e2e_invitation_pending' using errcode = '42501';
      end if;
    end if;

    return query
    select members.user_id, devices.status, devices.protocol_profile
    from (
      select distinct cm.user_id
      from public.conversation_members cm
      where cm.conversation_id = p_scope_id
    ) members
    left join public.rim_e2e_relay_devices devices
      on devices.user_id = members.user_id
     and devices.status = 'active'
     and devices.enabled = true
     and devices.registered = true;
    return;
  end if;

  select c.is_public into v_is_public
  from public.channels c where c.id = p_scope_id;
  if not found or v_is_public is not false then
    raise exception 'e2e_requires_private_channel' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.channel_members cm
    where cm.channel_id = p_scope_id and cm.user_id = v_actor
  ) then
    raise exception 'channel_access_denied' using errcode = '42501';
  end if;

  return query
  select members.user_id, devices.status, devices.protocol_profile
  from (
    select distinct cm.user_id
    from public.channel_members cm
    where cm.channel_id = p_scope_id
  ) members
  left join public.rim_e2e_relay_devices devices
    on devices.user_id = members.user_id
   and devices.status = 'active'
   and devices.enabled = true
   and devices.registered = true;
end
$function$;

create or replace function public.rim_e2e_assert_shared_scope_membership()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_sender uuid;
  v_target uuid;
  v_scope_id uuid;
begin
  if tg_table_name = 'rim_e2e_relay_prekey_fetch_limits' then
    v_sender := new.requester_user_id;
    v_target := new.target_user_id;
  elsif tg_table_name = 'rim_e2e_relay_envelopes' then
    v_sender := new.sender_user_id;
    v_target := new.target_user_id;
  else
    raise exception 'unsupported_e2e_scope_guard_table' using errcode = '0A000';
  end if;

  if v_sender is null or v_target is null or v_sender = v_target then
    raise exception 'invalid_e2e_scope_membership' using errcode = '22023';
  end if;

  select c.id
    into v_scope_id
  from public.conversations c
  join public.conversation_members sender_member
    on sender_member.conversation_id = c.id and sender_member.user_id = v_sender
  join public.conversation_members target_member
    on target_member.conversation_id = c.id and target_member.user_id = v_target
  where (
    (c.type = 'direct' and c.is_secret is true and c.e2e_mode = 'required' and exists (
      select 1
      from public.rim_e2e_direct_invitation_acceptances a
      where a.conversation_id = c.id and a.user_id <> c.created_by
    ))
    or (c.type = 'group' and c.is_private is true and c.e2e_mode in ('pending', 'required'))
  )
  limit 1
  for share of c;

  if v_scope_id is null then
    select ch.id
      into v_scope_id
    from public.channels ch
    join public.channel_members sender_member
      on sender_member.channel_id = ch.id and sender_member.user_id = v_sender
    join public.channel_members target_member
      on target_member.channel_id = ch.id and target_member.user_id = v_target
    where ch.is_public is false
      and ch.e2e_mode in ('pending', 'required')
    limit 1
    for share of ch;
  end if;

  if v_scope_id is null then
    raise exception 'shared_e2e_enabled_scope_required' using errcode = '42501';
  end if;

  return new;
end
$function$;

create or replace function public.rim_e2e_users_share_scope(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select p_user_a is not null
    and p_user_b is not null
    and p_user_a <> p_user_b
    and (
      exists (
        select 1
        from public.conversations c
        join public.conversation_members a
          on a.conversation_id = c.id and a.user_id = p_user_a
        join public.conversation_members b
          on b.conversation_id = c.id and b.user_id = p_user_b
        where (
          (c.type = 'direct' and c.is_secret is true and c.e2e_mode = 'required' and exists (
            select 1
            from public.rim_e2e_direct_invitation_acceptances accepted
            where accepted.conversation_id = c.id and accepted.user_id <> c.created_by
          ))
          or (c.type = 'group' and c.is_private is true and c.e2e_mode in ('pending', 'required'))
        )
      )
      or exists (
        select 1
        from public.channels ch
        join public.channel_members a
          on a.channel_id = ch.id and a.user_id = p_user_a
        join public.channel_members b
          on b.channel_id = ch.id and b.user_id = p_user_b
        where ch.is_public is false
          and ch.e2e_mode in ('pending', 'required')
      )
    );
$function$;

revoke all on function public.rim_e2e_get_scope_device_readiness(text,uuid) from public, anon;
revoke all on function public.rim_e2e_assert_shared_scope_membership() from public, anon, authenticated;
revoke all on function public.rim_e2e_users_share_scope(uuid,uuid) from public, anon;
grant execute on function public.rim_e2e_get_scope_device_readiness(text,uuid) to authenticated;
