-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create policy "direct_chat_members_can_view_peer_read_state"
on public.conversation_read_state
for select
to authenticated
using (
  exists (
    select 1
    from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id
    where cm.conversation_id = conversation_read_state.conversation_id
      and cm.user_id = (select auth.uid())
      and c.type = 'direct'
  )
);
