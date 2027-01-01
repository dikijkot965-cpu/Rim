\set ON_ERROR_STOP on

create schema auth;
create schema private;
do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'create role anon nologin';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'create role authenticated nologin';
  end if;
end
$roles$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create table public.profiles (
  id uuid primary key,
  show_online boolean not null default true,
  last_seen_at timestamptz
);

grant usage on schema auth, public to authenticated;
grant execute on function auth.uid() to authenticated;
grant select on public.profiles to authenticated;
grant update (show_online) on public.profiles to authenticated;

insert into public.profiles(id, show_online, last_seen_at) values
  ('71000000-0000-4000-8000-000000000001', true, null),
  ('71000000-0000-4000-8000-000000000002', false, '2026-12-01T12:00:00Z');

\echo 'Applying the existing presence privacy guard'
\i supabase/migrations/20261130053215_rim_iteration_193_presence_privacy_enforcement.sql

\echo 'Applying server-authoritative presence privileges and RPC'
\i supabase/migrations/20270101110000_rim_server_authoritative_presence.sql

do $privileges$
begin
  if has_column_privilege('authenticated', 'public.profiles', 'last_seen_at', 'UPDATE') then
    raise exception 'authenticated can still write profiles.last_seen_at';
  end if;
  if has_column_privilege('anon', 'public.profiles', 'last_seen_at', 'UPDATE') then
    raise exception 'anon can write profiles.last_seen_at';
  end if;
  if has_function_privilege('anon', 'public.rim_touch_own_presence()', 'EXECUTE') then
    raise exception 'anon can execute the own-presence RPC';
  end if;
  if not has_function_privilege('authenticated', 'public.rim_touch_own_presence()', 'EXECUTE') then
    raise exception 'authenticated cannot execute the own-presence RPC';
  end if;
  if (select last_seen_at from public.profiles
      where id='71000000-0000-4000-8000-000000000002') is not null then
    raise exception 'migration did not clear hidden users previous presence';
  end if;
end
$privileges$;

select set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000001',false);
set role authenticated;

do $visible_heartbeat$
declare
  v_returned timestamptz;
  v_stored timestamptz;
  v_before timestamptz;
begin
  v_returned := public.rim_touch_own_presence();
  if v_returned is null then
    raise exception 'visible user''s heartbeat returned NULL';
  end if;
  select last_seen_at into v_stored from public.profiles
  where id=auth.uid();
  if v_stored is distinct from v_returned then
    raise exception 'RPC return value differs from stored server timestamp';
  end if;
  v_before := v_stored;

  begin
    update public.profiles
       set last_seen_at='2099-01-01T00:00:00Z'
     where id=auth.uid();
    raise exception 'authenticated user spoofed last_seen_at' using errcode='Z0001';
  exception when insufficient_privilege then
    null;
  end;

  select last_seen_at into v_stored from public.profiles
  where id=auth.uid();
  if v_stored is distinct from v_before then
    raise exception 'direct timestamp write changed stored presence';
  end if;

  update public.profiles set show_online=false where id=auth.uid();
  select last_seen_at into v_stored from public.profiles
  where id=auth.uid();
  if v_stored is not null then
    raise exception 'disabling online visibility did not clear last_seen_at';
  end if;
  if public.rim_touch_own_presence() is not null then
    raise exception 'hidden user received a presence heartbeat';
  end if;
end
$visible_heartbeat$;

select set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000002',false);
do $hidden_heartbeat$
begin
  if public.rim_touch_own_presence() is not null then
    raise exception 'hidden user''s heartbeat must return NULL';
  end if;
  if (select last_seen_at from public.profiles where id=auth.uid()) is not null then
    raise exception 'hidden user''s last_seen_at was repopulated';
  end if;
end
$hidden_heartbeat$;

reset role;
select set_config('request.jwt.claim.sub','',false);
do $anonymous_heartbeat$
begin
  begin
    perform public.rim_touch_own_presence();
    raise exception 'unauthenticated heartbeat unexpectedly succeeded' using errcode='Z0001';
  exception when sqlstate '28000' then
    null;
  end;
end
$anonymous_heartbeat$;

\echo 'Server-authoritative presence integration assertions passed'
