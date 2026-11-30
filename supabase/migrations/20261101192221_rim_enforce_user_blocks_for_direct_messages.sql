-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_reject_blocked_direct_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  other_user uuid;
begin
  if not exists (
    select 1 from public.conversations c
    where c.id = new.conversation_id and c.type = 'direct'
  ) then
    return new;
  end if;

  select cm.user_id into other_user
  from public.conversation_members cm
  where cm.conversation_id = new.conversation_id
    and cm.user_id <> new.sender_id
  limit 1;

  if other_user is not null and exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = new.sender_id and b.blocked_id = other_user)
       or (b.blocker_id = other_user and b.blocked_id = new.sender_id)
  ) then
    raise exception 'DIRECT_MESSAGE_BLOCKED' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists rim_reject_blocked_direct_message on public.chat_messages;
create trigger rim_reject_blocked_direct_message
before insert on public.chat_messages
for each row execute function public.rim_reject_blocked_direct_message();
