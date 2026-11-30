-- Restrict profile writes to user-editable columns only.
revoke all on table public.profiles from anon, authenticated;

grant select on table public.profiles to authenticated;

grant insert (id, username, display_name)
  on table public.profiles to authenticated;

grant update (
  username,
  display_name,
  avatar_url,
  bio,
  avatar_path,
  name_color,
  cover_path,
  profile_visibility,
  last_seen_at,
  show_online
) on table public.profiles to authenticated;

drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile"
on public.profiles
for insert
to authenticated
with check (id = (select auth.uid()));
