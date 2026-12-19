\set ON_ERROR_STOP on

create table public.conversations (
  id uuid primary key,
  last_message_at timestamptz
);

create table public.chat_messages (
  id uuid primary key,
  conversation_id uuid not null references public.conversations(id),
  created_at timestamptz not null
);

-- Model the deployed pre-fix trigger: it blindly replaces the activity
-- watermark with the timestamp of the most recently inserted row.
create or replace function public.rim_touch_conversation_last_message()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  update public.conversations
  set last_message_at = new.created_at
  where id = new.conversation_id;
  return new;
end;
$function$;

create trigger rim_touch_conversation_last_message
after insert on public.chat_messages
for each row execute function public.rim_touch_conversation_last_message();

insert into public.conversations(id, last_message_at) values
 ('10000000-0000-4000-8000-000000000001', null),
 ('10000000-0000-4000-8000-000000000002', null);

-- An older queued message arriving after a newer one demonstrates the
-- deployed regression before the migration is applied.
insert into public.chat_messages(id, conversation_id, created_at) values
 ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '2026-01-02T12:00:00Z'),
 ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '2026-01-01T12:00:00Z'),
 ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', '2026-01-03T12:00:00Z');

-- Simulate an existing conversation whose activity watermark was never
-- backfilled, while retaining its message history.
update public.conversations
set last_message_at = null
where id = '10000000-0000-4000-8000-000000000002';

\ir ../../supabase/migrations/20261220130000_rim_conversation_activity_monotonic.sql

do $assert_backfill$
begin
  if (select last_message_at from public.conversations where id = '10000000-0000-4000-8000-000000000001')
     <> '2026-01-02T12:00:00Z'::timestamptz then
    raise exception 'migration did not repair a regressed activity watermark';
  end if;
  if (select last_message_at from public.conversations where id = '10000000-0000-4000-8000-000000000002')
     <> '2026-01-03T12:00:00Z'::timestamptz then
    raise exception 'migration did not backfill a null activity watermark';
  end if;
end;
$assert_backfill$;

-- A still older message must not regress the watermark after the fix.
insert into public.chat_messages(id, conversation_id, created_at) values
 ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', '2025-12-31T12:00:00Z');

do $assert_monotonic$
begin
  if (select last_message_at from public.conversations where id = '10000000-0000-4000-8000-000000000001')
     <> '2026-01-02T12:00:00Z'::timestamptz then
    raise exception 'older message insert regressed conversation activity';
  end if;
end;
$assert_monotonic$;

-- A newer message must still advance the watermark.
insert into public.chat_messages(id, conversation_id, created_at) values
 ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', '2026-01-04T12:00:00Z');

do $assert_advance$
begin
  if (select last_message_at from public.conversations where id = '10000000-0000-4000-8000-000000000001')
     <> '2026-01-04T12:00:00Z'::timestamptz then
    raise exception 'newer message did not advance conversation activity';
  end if;
end;
$assert_advance$;
