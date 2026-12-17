create table if not exists public.music_catalog_saves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider = 'youtube-music'),
  provider_track_id text not null check (provider_track_id ~ '^[A-Za-z0-9_-]{6,32}$'),
  title text not null check (char_length(btrim(title)) between 1 and 180),
  artist text not null default '' check (char_length(artist) <= 160),
  artwork_url text not null default '' check (artwork_url = '' or artwork_url ~ '^https://'),
  permalink text not null check (permalink ~ '^https://music\.youtube\.com/watch\?v=[A-Za-z0-9_-]{6,32}$'),
  duration_seconds integer not null default 0 check (duration_seconds >= 0 and duration_seconds <= 86400),
  play_count bigint not null default 0 check (play_count >= 0),
  completed_plays bigint not null default 0 check (completed_plays >= 0),
  listened_seconds bigint not null default 0 check (listened_seconds >= 0),
  daily_plays jsonb not null default '{}'::jsonb check (jsonb_typeof(daily_plays) = 'object'),
  is_favorite boolean not null default false,
  last_played_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint music_catalog_saves_user_provider_track_unique unique (user_id, provider, provider_track_id)
);
create index if not exists music_catalog_saves_user_recent_idx on public.music_catalog_saves (user_id, last_played_at desc nulls last, created_at desc);
alter table public.music_catalog_saves enable row level security;
drop policy if exists music_catalog_saves_select_own on public.music_catalog_saves;
create policy music_catalog_saves_select_own on public.music_catalog_saves for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists music_catalog_saves_insert_own on public.music_catalog_saves;
create policy music_catalog_saves_insert_own on public.music_catalog_saves for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists music_catalog_saves_update_own on public.music_catalog_saves;
create policy music_catalog_saves_update_own on public.music_catalog_saves for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists music_catalog_saves_delete_own on public.music_catalog_saves;
create policy music_catalog_saves_delete_own on public.music_catalog_saves for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.music_catalog_saves from anon;
grant select, insert, update, delete on public.music_catalog_saves to authenticated;
