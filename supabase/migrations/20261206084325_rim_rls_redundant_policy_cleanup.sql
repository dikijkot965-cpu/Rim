-- Remove permissive policies whose predicates are already covered exactly by
-- an existing FOR ALL policy. Preserve the restrictive seed-only gates.
drop policy if exists notification_preferences_insert on public.notification_preferences;
drop policy if exists notification_preferences_read on public.notification_preferences;
drop policy if exists notification_preferences_update on public.notification_preferences;

drop policy if exists push_subscriptions_delete on public.push_subscriptions;
drop policy if exists push_subscriptions_insert on public.push_subscriptions;
drop policy if exists push_subscriptions_read on public.push_subscriptions;
drop policy if exists push_subscriptions_update on public.push_subscriptions;

drop policy if exists wallpaper_update on public.user_wallpaper_settings;

-- ad_targets_read already includes the same admin predicate as the old ALL policy;
-- the dedicated INSERT/UPDATE/DELETE policies remain in place.
drop policy if exists rim_ad_targets_admin_all on public.ad_campaign_targets;
