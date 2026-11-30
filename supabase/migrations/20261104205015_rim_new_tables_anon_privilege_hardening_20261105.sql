-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

revoke all on table public.channel_polls from anon;
revoke all on table public.channel_poll_votes from anon;
revoke all on table public.app_analytics_events from anon;
revoke all on table public.music_track_plays from anon;
grant select,insert,update,delete on table public.channel_polls to authenticated;
grant select,insert,update,delete on table public.channel_poll_votes to authenticated;
grant select,insert on table public.app_analytics_events to authenticated;
grant select,insert on table public.music_track_plays to authenticated;
notify pgrst,'reload schema';
