-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.user_reports
  add column if not exists conversation_id uuid null references public.conversations(id) on delete set null,
  add column if not exists channel_id uuid null references public.channels(id) on delete set null,
  add column if not exists comment_id uuid null references public.channel_post_comments(id) on delete set null,
  add column if not exists context_type text null;

alter table public.user_reports
  drop constraint if exists user_reports_context_type_check;
alter table public.user_reports
  add constraint user_reports_context_type_check
  check (context_type is null or context_type in ('user','message','group','channel_post','channel_comment'));

create index if not exists user_reports_conversation_id_idx on public.user_reports(conversation_id) where conversation_id is not null;
create index if not exists user_reports_channel_id_idx on public.user_reports(channel_id) where channel_id is not null;
create index if not exists user_reports_comment_id_idx on public.user_reports(comment_id) where comment_id is not null;

comment on column public.user_reports.conversation_id is 'Conversation where the reported message appeared, for moderator navigation';
comment on column public.user_reports.channel_id is 'Channel where the reported post or comment appeared, for moderator navigation';
comment on column public.user_reports.comment_id is 'Reported channel comment, when applicable';
comment on column public.user_reports.context_type is 'Type of reported content: user, message, group, channel_post, channel_comment';
