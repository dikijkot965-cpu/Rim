-- Enforce show_online privacy at the database boundary.
-- A client-side display check is insufficient because profiles are readable by authenticated peers.

create or replace function private.rim_enforce_presence_privacy()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.show_online is false then
    new.last_seen_at := null;
  end if;
  return new;
end;
$$;

comment on function private.rim_enforce_presence_privacy() is
  'Ensures profiles.last_seen_at is never stored while the owner has disabled online visibility.';

drop trigger if exists profiles_presence_privacy_guard on public.profiles;
create trigger profiles_presence_privacy_guard
before insert or update of show_online, last_seen_at
on public.profiles
for each row
execute function private.rim_enforce_presence_privacy();

update public.profiles
set last_seen_at = null
where show_online is false
  and last_seen_at is not null;
