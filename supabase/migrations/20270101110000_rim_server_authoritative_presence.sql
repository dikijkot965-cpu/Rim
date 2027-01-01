-- Server-authoritative own-presence heartbeat.
-- Clients may request a heartbeat but cannot choose or write last_seen_at.

revoke update (last_seen_at)
  on table public.profiles
  from public, anon, authenticated;

create or replace function public.rim_touch_own_presence()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_last_seen_at timestamptz;
begin
  if v_actor is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  update public.profiles
  set last_seen_at = statement_timestamp()
  where id = v_actor
    and show_online is true
  returning last_seen_at into v_last_seen_at;

  return v_last_seen_at;
end;
$$;

revoke all on function public.rim_touch_own_presence()
  from public, anon, authenticated;
grant execute on function public.rim_touch_own_presence()
  to authenticated;

comment on function public.rim_touch_own_presence() is
  'Updates only the authenticated user presence timestamp using server time; returns NULL while online visibility is disabled.';
