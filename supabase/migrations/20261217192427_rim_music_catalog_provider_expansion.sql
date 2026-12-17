-- Allow Audius and YouTube Music catalog links to share owner-scoped playback statistics.
-- Migration ledger and architecture counters are reconciled at 196/196.
alter table public.music_catalog_saves
  drop constraint if exists music_catalog_saves_provider_check,
  drop constraint if exists music_catalog_saves_provider_track_id_check,
  drop constraint if exists music_catalog_saves_permalink_check;
alter table public.music_catalog_saves
  add constraint music_catalog_saves_provider_check check (provider in ('youtube-music', 'audius')),
  add constraint music_catalog_saves_provider_track_id_check check (provider_track_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  add constraint music_catalog_saves_permalink_check check (permalink ~ '^https://');
