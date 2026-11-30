-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.chat_messages
  add column if not exists forwarded_hide_sender boolean not null default false;
notify pgrst, 'reload schema';
