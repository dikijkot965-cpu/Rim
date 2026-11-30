-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

drop index if exists public.chat_messages_conversation_created_idx;
create index if not exists chat_messages_forwarded_from_message_idx on public.chat_messages(forwarded_from_message_id) where forwarded_from_message_id is not null;
create index if not exists ad_campaign_targets_user_idx on public.ad_campaign_targets(user_id);
create index if not exists ad_campaigns_created_by_idx on public.ad_campaigns(created_by);
create index if not exists ad_events_user_idx on public.ad_events(user_id);
create index if not exists ad_events_channel_idx on public.ad_events(channel_id);
create index if not exists rim_platform_settings_updated_by_idx on public.rim_platform_settings(updated_by);
