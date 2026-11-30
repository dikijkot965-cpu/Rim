-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create table if not exists public.music_track_plays (
 id bigint generated always as identity primary key,
 track_id uuid not null references public.music_tracks(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 played_at timestamptz not null default now()
);
create index if not exists music_track_plays_track_time_idx on public.music_track_plays(track_id,played_at desc);
create index if not exists music_track_plays_user_time_idx on public.music_track_plays(user_id,played_at desc);
alter table public.music_track_plays enable row level security;
drop policy if exists rim_music_plays_insert_own on public.music_track_plays;
create policy rim_music_plays_insert_own on public.music_track_plays for insert to authenticated
with check(user_id=(select auth.uid()) and exists(select 1 from public.music_tracks t where t.id=track_id and (t.visibility='public' or t.user_id=auth.uid() or exists(select 1 from public.music_track_access a where a.track_id=t.id and a.user_id=auth.uid()))));
drop policy if exists rim_music_plays_read_owner on public.music_track_plays;
create policy rim_music_plays_read_owner on public.music_track_plays for select to authenticated
using(user_id=(select auth.uid()) or exists(select 1 from public.music_tracks t where t.id=track_id and t.user_id=auth.uid()));
grant select,insert on public.music_track_plays to authenticated;
notify pgrst,'reload schema';
