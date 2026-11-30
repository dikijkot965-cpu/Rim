-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.channels add column if not exists last_message_at timestamptz;
create index if not exists channels_last_message_at_idx on public.channels(last_message_at desc nulls last);
