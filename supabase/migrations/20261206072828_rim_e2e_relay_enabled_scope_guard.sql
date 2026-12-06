-- Pending production migration: restrict E2E relay authorization to scopes
-- that actually have E2E enabled or are in the explicit activation flow.
-- Also serialize relay writes with scope activation and member removal.

create or replace function public.rim_e2e_assert_shared_scope_membership()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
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

  -- Lock the owning scope while validating membership. Existing activation and
  -- member-removal guards lock this same parent row, so a relay insert cannot
  -- race a transition or removal and commit against stale membership.
  select c.id
    into v_scope_id
  from public.conversations c
  join public.conversation_members sender_member
    on sender_member.conversation_id = c.id
   and sender_member.user_id = v_sender
  join public.conversation_members target_member
    on target_member.conversation_id = c.id
   and target_member.user_id = v_target
  where (
    (c.type = 'direct' and c.is_secret is true)
    or (c.type = 'group' and c.is_private is true)
  )
    and c.e2e_mode in ('pending', 'required')
  limit 1
  for share of c;

  if v_scope_id is null then
    select ch.id
      into v_scope_id
    from public.channels ch
    join public.channel_members sender_member
      on sender_member.channel_id = ch.id
     and sender_member.user_id = v_sender
    join public.channel_members target_member
      on target_member.channel_id = ch.id
     and target_member.user_id = v_target
    where ch.is_public is false
      and ch.e2e_mode in ('pending', 'required')
    limit 1
    for share of ch;
  end if;

  if v_scope_id is null then
    raise exception 'shared_e2e_enabled_scope_required' using errcode = '42501';
  end if;

  return new;
end;
$function$;

create or replace function public.rim_e2e_users_share_scope(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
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
          (c.type = 'direct' and c.is_secret is true)
          or (c.type = 'group' and c.is_private is true)
        )
          and c.e2e_mode in ('pending', 'required')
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

revoke all on function public.rim_e2e_assert_shared_scope_membership() from public, anon, authenticated;
grant execute on function public.rim_e2e_assert_shared_scope_membership() to service_role;
revoke all on function public.rim_e2e_users_share_scope(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rim_e2e_users_share_scope(uuid, uuid) to service_role;
