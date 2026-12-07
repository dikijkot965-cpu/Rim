-- Defense-in-depth for channel membership identity.
-- Staged proposal only; do not apply to production until isolated replay,
-- RLS role-switched tests, and full schema reconciliation are complete.
--
-- Production already has rim_guard_e2e_channel_member_add declared as
-- BEFORE INSERT OR UPDATE OF channel_id, user_id. Its existing function
-- rejects channel_id changes and enforces the pending/required E2E join gate.
-- This replacement preserves those semantics and adds the missing user_id
-- immutability check. It deliberately does not drop/recreate the trigger.

create or replace function private.rim_guard_e2e_channel_member_add()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner uuid;
  v_mode text;
  v_existing boolean := false;
  v_any_member boolean := false;
begin
  if tg_op = 'UPDATE' and (
    old.channel_id is distinct from new.channel_id
    or old.user_id is distinct from new.user_id
  ) then
    raise exception 'channel_membership_identity_immutable'
      using errcode = '42501';
  end if;

  select c.owner_id, c.e2e_mode
    into v_owner, v_mode
  from public.channels c
  where c.id = new.channel_id
  for update;

  if not found then
    raise exception 'channel_not_found' using errcode = 'P0002';
  end if;

  if coalesce(v_mode, 'off') in ('pending', 'required') then
    select
      exists (
        select 1 from public.channel_members m
        where m.channel_id = new.channel_id and m.user_id = new.user_id
      ),
      exists (
        select 1 from public.channel_members m
        where m.channel_id = new.channel_id
      )
    into v_existing, v_any_member;

    if not (new.user_id = v_owner and (v_existing or not v_any_member)) then
      raise exception 'e2e_channel_member_add_requires_device_verification'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;
