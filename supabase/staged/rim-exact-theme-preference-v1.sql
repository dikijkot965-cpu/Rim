-- Applied to production RIM Supabase project on 2026-12-19 (migration history: 20261219143743).
-- Retained under supabase/staged as the reviewed SQL source for this deployed change.
-- Preserve presentation themes that are intentionally mapped to legacy DB values.
-- The canonical user choice is stored separately from the constrained legacy theme column.
alter table public.user_settings
  add column if not exists theme_preference text;

alter table public.user_settings
  drop constraint if exists user_settings_theme_preference_check;

alter table public.user_settings
  add constraint user_settings_theme_preference_check
  check (
    theme_preference is null
    or theme_preference in (
      'imperial', 'dark', 'light', 'halloween',
      'halloween-imperial', 'new-year'
    )
  );

update public.user_settings
set theme_preference = case
  when theme_preference is not null then theme_preference
  when theme = 'halloween' then 'halloween'
  else theme
end
where theme_preference is null;
