-- RIM Iteration 213 — fail closed on E2E group membership removal.
-- No verified atomic remove-and-rekey workflow currently exists. Removing a member while
-- E2E remains required could leave the group on an unrotated key epoch. Reject membership
-- deletes for required E2E groups until a complete device-aware rotation flow is shipped.

begin;

create or replace function private.rim_guard_e2e_group_member_removal()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if exists (
    select 1
      from public.conversations c
     where c.id = old.conversation_id
       and c.type = 'group'
       and c.e2e_mode = 'required'
  ) then
    raise exception 'e2e_group_member_removal_requires_atomic_key_rotation'
      using errcode = '42501';
  end if;

  return old;
end;
$function$;

revoke all on function private.rim_guard_e2e_group_member_removal() from public, anon, authenticated;

drop trigger if exists rim_guard_e2e_group_member_removal on public.conversation_members;
create trigger rim_guard_e2e_group_member_removal
before delete on public.conversation_members
for each row
execute function private.rim_guard_e2e_group_member_removal();

commit;
