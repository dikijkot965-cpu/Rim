-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  chosen_username text;
  chosen_display_name text;
  fallback_base text;
  suffix integer := 0;
begin
  chosen_display_name := left(
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'Пользователь'),
    40
  );

  chosen_username := lower(coalesce(nullif(trim(new.raw_user_meta_data ->> 'username'), ''), ''));

  if chosen_username !~ '^[a-z0-9_]{3,24}$'
     or exists (select 1 from public.profiles p where lower(p.username) = chosen_username) then
    fallback_base := 'user_' || substr(replace(new.id::text, '-', ''), 1, 16);
    chosen_username := fallback_base;
    while exists (select 1 from public.profiles p where lower(p.username) = chosen_username) loop
      suffix := suffix + 1;
      chosen_username := left(fallback_base, 24 - length(suffix::text) - 1) || '_' || suffix::text;
    end loop;
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, chosen_username, chosen_display_name)
  on conflict (id) do nothing;

  return new;
end;
$function$;
