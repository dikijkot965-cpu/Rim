-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

drop policy if exists rim_feed_poll_votes_owner_all on public.rim_feed_poll_votes;
create policy rim_feed_poll_votes_owner_all on public.rim_feed_poll_votes for all to authenticated
using(user_id=(select auth.uid()))
with check(user_id=(select auth.uid()) and exists(select 1 from public.rim_feed_post_polls q join public.feed_posts p on p.id=q.post_id where q.post_id=poll_id and p.deleted_at is null and (p.visibility='public' or p.author_id=(select auth.uid()))));
