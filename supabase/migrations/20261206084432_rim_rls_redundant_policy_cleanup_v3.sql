-- The FOR ALL owner policy already enforces the same user_id predicate
-- for SELECT, INSERT and DELETE. Preserve the restrictive seed-only gate.
drop policy if exists wallpaper_delete on public.user_wallpaper_settings;
drop policy if exists wallpaper_insert on public.user_wallpaper_settings;
drop policy if exists wallpaper_read on public.user_wallpaper_settings;
