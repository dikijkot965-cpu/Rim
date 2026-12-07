-- Enforce the E2E group privacy invariant at the database boundary.
-- Staged proposal only; do not apply until isolated replay and full schema diff.
-- Covers both the current E2E mode and an attempted same-statement downgrade
-- from pending/required to off while making the group public.

create or replace function private.rim_guard_e2e_group_privacy()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_was_e2e boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_was_e2e := old.type = 'group'
      and coalesce(old.e2e_mode, 'off') in ('pending', 'required');

    if v_was_e2e
       and (new.type is distinct from 'group' or new.is_private is not true) then
      raise exception 'e2e_groups_must_remain_private'
        using errcode = '23514';
    end if;
  end if;

  if new.type = 'group'
     and new.is_private is not true
     and coalesce(new.e2e_mode, 'off') in ('pending', 'required') then
    raise exception 'e2e_groups_must_remain_private'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_group_privacy on public.conversations;

create trigger rim_guard_e2e_group_privacy
before insert or update of type, is_private, e2e_mode
on public.conversations
for each row
execute function private.rim_guard_e2e_group_privacy();
