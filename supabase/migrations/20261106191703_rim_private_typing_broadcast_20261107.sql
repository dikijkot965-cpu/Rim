-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create policy "rim_typing_conversation_members_receive"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and exists (
    select 1
    from public.conversation_members cm
    where cm.user_id = (select auth.uid())
      and cm.conversation_id::text =
        substring(realtime.topic() from '^rim-typing-([0-9a-fA-F-]{36})$')
  )
);

create policy "rim_typing_conversation_members_send"
on realtime.messages
for insert
to authenticated
with check (
  extension = 'broadcast'
  and exists (
    select 1
    from public.conversation_members cm
    where cm.user_id = (select auth.uid())
      and cm.conversation_id::text =
        substring(realtime.topic() from '^rim-typing-([0-9a-fA-F-]{36})$')
  )
);
