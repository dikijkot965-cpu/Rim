-- Enforce block-list consent at the database boundary for group member additions.
-- The actor is the authenticated user performing the INSERT (including SECURITY DEFINER RPCs).
-- Self-joins remain possible; a user cannot add another user when either side has blocked the other.

begin;

create or replace function private.rim_guard_group_member_block_consent()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_type text;
begin
  select c.type into v_type
    from public.conversations c
   where c.id = new.conversation_id
   for update;

  if not found then
    raise exception 'conversation_not_found' using errcode = 'P0002';
  end if;
  if v_type <> 'group' then return new; end if;

  -- Preserve idempotent INSERT ... ON CONFLICT paths for existing members.
  if exists (
    select 1 from public.conversation_members m
     where m.conversation_id = new.conversation_id
       and m.user_id = new.user_id
  ) then
    return new;
  end if;

  if v_actor is null or v_actor = new.user_id then return new; end if;

  if exists (
    select 1 from public.user_blocks b
     where (b.blocker_id = v_actor and b.blocked_id = new.user_id)
        or (b.blocker_id = new.user_id and b.blocked_id = v_actor)
  ) then
    raise exception 'GROUP_MEMBER_BLOCKED' using errcode = '42501';
  end if;
  return new;
end
$function$;

revoke all on function private.rim_guard_group_member_block_consent()
  from public, anon, authenticated;
drop trigger if exists rim_guard_group_member_block_consent on public.conversation_members;
create trigger rim_guard_group_member_block_consent
before insert on public.conversation_members
for each row execute function private.rim_guard_group_member_block_consent();

commit;
