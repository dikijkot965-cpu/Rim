-- Drop only redundant permissive policies whose effective predicates are
-- already supplied by an existing FOR ALL policy. Keep all restrictive
-- seed-only gates and distinct visibility/ownership rules.
drop policy if exists channel_invites_read_manager on public.channel_invite_links;

drop policy if exists channel_wallpapers_delete on public.channel_wallpapers;
drop policy if exists channel_wallpapers_insert on public.channel_wallpapers;
drop policy if exists channel_wallpapers_update on public.channel_wallpapers;

drop policy if exists messenger_statistics_admin_read on public.messenger_statistics;
drop policy if exists user_achievements_award_admin on public.user_achievements;
