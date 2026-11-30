-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.profiles add column if not exists last_seen_at timestamptz;
alter table public.user_settings add column if not exists show_online boolean not null default true;
alter table public.user_settings add column if not exists allow_message_forward boolean not null default true;
alter table public.user_settings add column if not exists show_read_receipts boolean not null default true;
alter table public.user_settings drop constraint if exists user_settings_language_check;
alter table public.user_settings add constraint user_settings_language_check check (language = any (array['ru'::text,'be'::text,'pl'::text,'fi'::text,'en'::text]));
