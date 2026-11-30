-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create index if not exists chat_messages_conversation_topic_created_id_idx
on public.chat_messages (conversation_id, topic_id, created_at desc, id desc);
