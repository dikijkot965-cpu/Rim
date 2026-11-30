-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

drop policy if exists app_channel_reactions_delete on public.channel_reactions;
create policy app_channel_reactions_delete
on public.channel_reactions
for delete
to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.channel_posts p
    where p.id = channel_reactions.post_id
      and public.app_can_view_channel(p.channel_id)
  )
);
