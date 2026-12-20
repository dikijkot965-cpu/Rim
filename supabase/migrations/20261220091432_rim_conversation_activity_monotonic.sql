-- Keep conversation activity ordering monotonic when queued or imported messages
-- arrive after a newer message with an older created_at timestamp.
create or replace function public.rim_touch_conversation_last_message()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  update public.conversations as c
  set last_message_at = greatest(coalesce(c.last_message_at, new.created_at), new.created_at)
  where c.id = new.conversation_id;

  return new;
end;
$function$;

comment on function public.rim_touch_conversation_last_message() is
  'Maintains a monotonic conversation activity watermark; out-of-order message inserts must never move a conversation backwards.';

do $verify_trigger$
begin
  if not exists (
    select 1
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'chat_messages'
      and t.tgname = 'rim_touch_conversation_last_message'
      and not t.tgisinternal
  ) then
    raise exception 'rim_touch_conversation_last_message trigger is missing on public.chat_messages';
  end if;
end;
$verify_trigger$;

with latest_activity as (
  select conversation_id, max(created_at) as latest_created_at
  from public.chat_messages
  group by conversation_id
)
update public.conversations as c
set last_message_at = greatest(coalesce(c.last_message_at, latest_activity.latest_created_at), latest_activity.latest_created_at)
from latest_activity
where c.id = latest_activity.conversation_id
  and (c.last_message_at is null or c.last_message_at < latest_activity.latest_created_at);
