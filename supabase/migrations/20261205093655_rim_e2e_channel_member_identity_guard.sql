-- Protect channel membership identity on updates as well as inserts.
create or replace function private.rim_guard_e2e_channel_member_add()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_owner uuid;
  v_mode text;
  v_existing boolean := false;
  v_any_member boolean := false;
begin
  if tg_op = 'UPDATE' and old.channel_id is distinct from new.channel_id then
    raise exception 'channel_membership_channel_immutable' using errcode = '42501';
  end if;
  select c.owner_id, c.e2e_mode into v_owner, v_mode
  from public.channels c where c.id = new.channel_id for update;
  if not found then raise exception 'channel_not_found' using errcode = 'P0002'; end if;
  if coalesce(v_mode, 'off') in ('pending', 'required') then
    select
      exists (select 1 from public.channel_members m where m.channel_id = new.channel_id and m.user_id = new.user_id),
      exists (select 1 from public.channel_members m where m.channel_id = new.channel_id)
    into v_existing, v_any_member;
    if not (new.user_id = v_owner and (v_existing or not v_any_member)) then
      raise exception 'e2e_channel_member_add_requires_device_verification' using errcode = '42501';
    end if;
  end if;
  return new;
end
$function$;
revoke all on function private.rim_guard_e2e_channel_member_add() from public, anon, authenticated;
drop trigger if exists rim_guard_e2e_channel_member_add on public.channel_members;
create trigger rim_guard_e2e_channel_member_add
before insert or update of channel_id, user_id on public.channel_members
for each row execute function private.rim_guard_e2e_channel_member_add();
