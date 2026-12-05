-- RIM Iteration 214 — fail closed on E2E private-channel membership removal.
-- No verified atomic remove-and-rekey workflow exists yet. Reject removal from
-- E2E-required private channels to prevent silent reuse of a stale shared key.

begin;

create or replace function private.rim_guard_e2e_private_channel_member_removal()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if exists (
    select 1
      from public.channels c
     where c.id = old.channel_id
       and c.is_public is false
       and c.e2e_mode = 'required'
  ) then
    raise exception 'e2e_private_channel_member_removal_requires_atomic_key_rotation'
      using errcode = '42501';
  end if;

  return old;
end;
$function$;

revoke all on function private.rim_guard_e2e_private_channel_member_removal() from public, anon, authenticated;

drop trigger if exists rim_guard_e2e_private_channel_member_removal on public.channel_members;
create trigger rim_guard_e2e_private_channel_member_removal
before delete on public.channel_members
for each row
execute function private.rim_guard_e2e_private_channel_member_removal();

commit;
