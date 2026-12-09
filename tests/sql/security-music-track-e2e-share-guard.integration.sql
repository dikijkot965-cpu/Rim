\set ON_ERROR_STOP on

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end
$roles$;

create schema if not exists auth;
create schema if not exists private;
create schema if not exists storage;
create table storage.buckets (id text primary key, public boolean not null default false);
insert into storage.buckets(id,public) values ('music-library',false);


create or replace function auth.uid()
returns uuid
language sql
stable
as $function$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$function$;

create table auth.users (id uuid primary key);

create or replace function storage.foldername(name text)
returns text[] language sql immutable
as $function$
  select case
    when strpos(name, '/') = 0 then '{}'::text[]
    else string_to_array(
      substr(name, 1, length(name) - length(split_part(name, '/', array_length(string_to_array(name, '/'), 1))) - 1),
      '/'
    )
  end
$function$;

create or replace function private.rim_seed_session_authorized()
returns boolean
language sql
stable
as $function$
  select auth.uid() is not null
$function$;

grant usage on schema auth, private to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function private.rim_seed_session_authorized() to authenticated;

create table public.conversations (
  id uuid primary key,
  is_secret boolean not null default false,
  e2e_mode text not null default 'off'
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (conversation_id, user_id)
);

create table public.music_tracks (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  visibility text not null default 'private',
  file_path text not null unique
);

create table public.music_track_access (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.music_tracks(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  granted_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint music_access_target_check check (
    (user_id is not null and conversation_id is null)
    or (user_id is null and conversation_id is not null)
  )
);

alter table public.music_tracks enable row level security;
alter table public.music_track_access enable row level security;

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null unique
);
alter table storage.objects enable row level security;

grant select on public.conversations, public.conversation_members, public.music_tracks to authenticated;
grant usage on schema storage to authenticated;
grant execute on function storage.foldername(text) to authenticated;
grant select on storage.objects to authenticated;
grant select, insert, delete on public.music_track_access to authenticated;

-- Install the current permissive behavior first, then apply the staged patch.
create or replace function public.can_access_music_track(target_track uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $function$
  select exists (
    select 1
    from public.music_tracks t
    where t.id = target_track
      and (
        t.user_id = auth.uid()
        or t.visibility = 'public'
        or exists (
          select 1
          from public.music_track_access a
          where a.track_id = t.id
            and (
              a.user_id = auth.uid()
              or exists (
                select 1
                from public.conversation_members cm
                where cm.conversation_id = a.conversation_id
                  and cm.user_id = auth.uid()
              )
            )
        )
      )
  );
$function$;

grant execute on function public.can_access_music_track(uuid) to authenticated;

create policy music_tracks_read_public_or_owner
on public.music_tracks for select to authenticated
using (visibility = 'public' or user_id = auth.uid());

create policy music_tracks_shared_read
on public.music_tracks for select to authenticated
using (public.can_access_music_track(id));

create policy music_access_owner_add
on public.music_track_access for insert to authenticated
with check (
  granted_by = auth.uid()
  and exists (
    select 1 from public.music_tracks t
    where t.id = music_track_access.track_id and t.user_id = auth.uid()
  )
);

create policy music_access_read
on public.music_track_access for select to authenticated
using (
  granted_by = auth.uid()
  or user_id = auth.uid()
  or exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = music_track_access.conversation_id
      and cm.user_id = auth.uid()
  )
);

create policy music_files_read_public_or_owner
on storage.objects for select to authenticated
using (
  bucket_id = 'music-library'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (
      select 1 from public.music_tracks t
      where t.file_path = storage.objects.name and t.visibility = 'public'
    )
  )
);

create policy music_access_owner_remove
on public.music_track_access for delete to authenticated
using (
  exists (
    select 1 from public.music_tracks t
    where t.id = music_track_access.track_id and t.user_id = auth.uid()
  )
);

create policy rim_seed_only_session_gate
on public.music_tracks as restrictive for all to authenticated
using (private.rim_seed_session_authorized())
with check (private.rim_seed_session_authorized());

create policy rim_seed_only_session_gate
on storage.objects as restrictive for all to authenticated
using (private.rim_seed_session_authorized())
with check (private.rim_seed_session_authorized());

create policy rim_seed_only_session_gate
on public.music_track_access as restrictive for all to authenticated
using (private.rim_seed_session_authorized())
with check (private.rim_seed_session_authorized());

\echo 'Apply timestamped music-track E2E/secret-conversation migration'
\i supabase/archive/unapplied/20261208191600_rim_music_track_e2e_share_guard.sql

do $privileges$
begin
  if has_function_privilege('anon', 'public.can_access_music_track(uuid)', 'EXECUTE') then
    raise exception 'anonymous role can execute music access helper';
  end if;
  if not has_function_privilege('authenticated', 'public.can_access_music_track(uuid)', 'EXECUTE') then
    raise exception 'authenticated role cannot execute RLS music access helper';
  end if;

  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_secret_e2e_scope_select_guard' and permissive='RESTRICTIVE' and cmd='SELECT') then
    raise exception 'restrictive music access SELECT scope guard is missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_secret_e2e_scope_insert_guard' and permissive='RESTRICTIVE' and cmd='INSERT') then
    raise exception 'restrictive music access INSERT scope guard is missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='music_files_secret_e2e_scope_guard' and permissive='RESTRICTIVE' and cmd='SELECT') then
    raise exception 'restrictive music Storage SELECT scope guard is missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='music_files_read_public_or_owner' and permissive='PERMISSIVE') then
    raise exception 'existing permissive music Storage policy was not preserved';
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='music_files_shared_track_read' and permissive='PERMISSIVE' and cmd='SELECT') then
    raise exception 'permissive music Storage share policy is missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_owner_add' and permissive='PERMISSIVE')
     or not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_read' and permissive='PERMISSIVE') then
    raise exception 'existing permissive music access policies were not preserved';
  end if;
end
$privileges$;

insert into auth.users(id) values
('61000000-0000-4000-8000-000000000001'),
('61000000-0000-4000-8000-000000000002');

insert into public.conversations(id,is_secret,e2e_mode) values
('62000000-0000-4000-8000-000000000001',false,'required'),
('62000000-0000-4000-8000-000000000002',true,'off'),
('62000000-0000-4000-8000-000000000003',false,'off');

insert into public.conversation_members(conversation_id,user_id) values
('62000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000002'),
('62000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000002'),
('62000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000002');

insert into public.music_tracks(id,user_id,visibility,file_path) values
('63000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001','private','61000000-0000-4000-8000-000000000001/track-1.mp3'),
('63000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000001','private','61000000-0000-4000-8000-000000000001/track-2.mp3'),
('63000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000001','private','61000000-0000-4000-8000-000000000001/track-3.mp3'),
('63000000-0000-4000-8000-000000000004','61000000-0000-4000-8000-000000000001','private','61000000-0000-4000-8000-000000000001/track-4.mp3'),
('63000000-0000-4000-8000-000000000005','61000000-0000-4000-8000-000000000001','private','61000000-0000-4000-8000-000000000001/track-5.mp3');

insert into storage.objects(bucket_id,name) values
('music-library','61000000-0000-4000-8000-000000000001/track-1.mp3'),
('music-library','61000000-0000-4000-8000-000000000001/track-2.mp3'),
('music-library','61000000-0000-4000-8000-000000000001/track-3.mp3'),
('music-library','61000000-0000-4000-8000-000000000001/track-4.mp3'),
('music-library','61000000-0000-4000-8000-000000000001/track-5.mp3'),
('music-library','61000000-0000-4000-8000-000000000001/orphaned-owner-file.mp3');

insert into public.music_track_access(track_id,user_id,conversation_id,granted_by) values
('63000000-0000-4000-8000-000000000001',null,'62000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001'),
('63000000-0000-4000-8000-000000000002',null,'62000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000001'),
('63000000-0000-4000-8000-000000000003',null,'62000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000001'),
('63000000-0000-4000-8000-000000000004','61000000-0000-4000-8000-000000000002',null,'61000000-0000-4000-8000-000000000001');

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000002',true);

do $read_checks$
declare
  v_count integer;
begin
  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000001';
  if v_count <> 0 then raise exception 'private track shared to E2E conversation was readable'; end if;

  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000002';
  if v_count <> 0 then raise exception 'private track shared to secret conversation was readable'; end if;

  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000003';
  if v_count <> 1 then raise exception 'normal group music share stopped working'; end if;

  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000004';
  if v_count <> 1 then raise exception 'direct user music share stopped working'; end if;

  select count(*) into v_count from public.music_track_access where track_id='63000000-0000-4000-8000-000000000001';
  if v_count <> 0 then raise exception 'E2E conversation member could read private music access metadata'; end if;

  select count(*) into v_count from public.music_track_access where track_id='63000000-0000-4000-8000-000000000002';
  if v_count <> 0 then raise exception 'secret conversation member could read private music access metadata'; end if;

  select count(*) into v_count from public.music_track_access where track_id='63000000-0000-4000-8000-000000000003';
  if v_count <> 1 then raise exception 'normal group member could not read music access metadata'; end if;

  select count(*) into v_count from storage.objects where name='61000000-0000-4000-8000-000000000001/track-1.mp3';
  if v_count <> 0 then raise exception 'E2E conversation member could read shared music bytes'; end if;
  select count(*) into v_count from storage.objects where name='61000000-0000-4000-8000-000000000001/track-2.mp3';
  if v_count <> 0 then raise exception 'secret conversation member could read shared music bytes'; end if;
  select count(*) into v_count from storage.objects where name='61000000-0000-4000-8000-000000000001/track-3.mp3';
  if v_count <> 1 then raise exception 'normal group music share did not grant Storage read'; end if;
  select count(*) into v_count from storage.objects where name='61000000-0000-4000-8000-000000000001/track-4.mp3';
  if v_count <> 1 then raise exception 'direct-user music share did not grant Storage read'; end if;
end
$read_checks$;
commit;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000001',true);

do $write_checks$
declare
  v_rejected boolean;
begin
  v_rejected := false;
  begin
    insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
    values ('63000000-0000-4000-8000-000000000005',null,'62000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'owner could create a music share into an E2E conversation'; end if;

  v_rejected := false;
  begin
    insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
    values ('63000000-0000-4000-8000-000000000005',null,'62000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'owner could create a music share into a secret conversation'; end if;

  insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
  values ('63000000-0000-4000-8000-000000000005',null,'62000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000001');

  insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
  values ('63000000-0000-4000-8000-000000000005','61000000-0000-4000-8000-000000000002',null,'61000000-0000-4000-8000-000000000001');
end
$write_checks$;
commit;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000002',true);
do $post_write$
declare
  v_count integer;
begin
  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000005';
  if v_count <> 1 then raise exception 'allowed normal/direct music share did not become readable'; end if;
  select count(*) into v_count from storage.objects where name='61000000-0000-4000-8000-000000000001/track-5.mp3';
  if v_count <> 1 then raise exception 'new direct/group music share did not grant Storage read'; end if;
end
$post_write$;
commit;

\echo 'Music-track E2E/secret-conversation guard integration assertions passed'
, ''), '/')
    else '{}'::text[] end
$function$;

create or replace function private.rim_seed_session_authorized()
returns boolean
language sql
stable
as $function$
  select auth.uid() is not null
$function$;

grant usage on schema auth, private to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function private.rim_seed_session_authorized() to authenticated;

create table public.conversations (
  id uuid primary key,
  is_secret boolean not null default false,
  e2e_mode text not null default 'off'
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (conversation_id, user_id)
);

create table public.music_tracks (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  visibility text not null default 'private'
);

create table public.music_track_access (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.music_tracks(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  granted_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint music_access_target_check check (
    (user_id is not null and conversation_id is null)
    or (user_id is null and conversation_id is not null)
  )
);

alter table public.music_tracks enable row level security;
alter table public.music_track_access enable row level security;

grant select on public.conversations, public.conversation_members, public.music_tracks to authenticated;
grant select, insert, delete on public.music_track_access to authenticated;

-- Install the current permissive behavior first, then apply the staged patch.
create or replace function public.can_access_music_track(target_track uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $function$
  select exists (
    select 1
    from public.music_tracks t
    where t.id = target_track
      and (
        t.user_id = auth.uid()
        or t.visibility = 'public'
        or exists (
          select 1
          from public.music_track_access a
          where a.track_id = t.id
            and (
              a.user_id = auth.uid()
              or exists (
                select 1
                from public.conversation_members cm
                where cm.conversation_id = a.conversation_id
                  and cm.user_id = auth.uid()
              )
            )
        )
      )
  );
$function$;

grant execute on function public.can_access_music_track(uuid) to authenticated;

create policy music_tracks_read_public_or_owner
on public.music_tracks for select to authenticated
using (visibility = 'public' or user_id = auth.uid());

create policy music_tracks_shared_read
on public.music_tracks for select to authenticated
using (public.can_access_music_track(id));

create policy music_access_owner_add
on public.music_track_access for insert to authenticated
with check (
  granted_by = auth.uid()
  and exists (
    select 1 from public.music_tracks t
    where t.id = music_track_access.track_id and t.user_id = auth.uid()
  )
);

create policy music_access_read
on public.music_track_access for select to authenticated
using (
  granted_by = auth.uid()
  or user_id = auth.uid()
  or exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = music_track_access.conversation_id
      and cm.user_id = auth.uid()
  )
);

create policy music_access_owner_remove
on public.music_track_access for delete to authenticated
using (
  exists (
    select 1 from public.music_tracks t
    where t.id = music_track_access.track_id and t.user_id = auth.uid()
  )
);

create policy rim_seed_only_session_gate
on public.music_tracks as restrictive for all to authenticated
using (private.rim_seed_session_authorized())
with check (private.rim_seed_session_authorized());

create policy rim_seed_only_session_gate
on public.music_track_access as restrictive for all to authenticated
using (private.rim_seed_session_authorized())
with check (private.rim_seed_session_authorized());

\echo 'Apply timestamped music-track E2E/secret-conversation migration'
\i supabase/archive/unapplied/20261208191600_rim_music_track_e2e_share_guard.sql

do $privileges$
begin
  if has_function_privilege('anon', 'public.can_access_music_track(uuid)', 'EXECUTE') then
    raise exception 'anonymous role can execute music access helper';
  end if;
  if not has_function_privilege('authenticated', 'public.can_access_music_track(uuid)', 'EXECUTE') then
    raise exception 'authenticated role cannot execute RLS music access helper';
  end if;

  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_secret_e2e_scope_select_guard' and permissive='RESTRICTIVE' and cmd='SELECT') then
    raise exception 'restrictive music access SELECT scope guard is missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_secret_e2e_scope_insert_guard' and permissive='RESTRICTIVE' and cmd='INSERT') then
    raise exception 'restrictive music access INSERT scope guard is missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_owner_add' and permissive='PERMISSIVE')
     or not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_read' and permissive='PERMISSIVE') then
    raise exception 'existing permissive music access policies were not preserved';
  end if;
end
$privileges$;

insert into auth.users(id) values
('61000000-0000-4000-8000-000000000001'),
('61000000-0000-4000-8000-000000000002');

insert into public.conversations(id,is_secret,e2e_mode) values
('62000000-0000-4000-8000-000000000001',false,'required'),
('62000000-0000-4000-8000-000000000002',true,'off'),
('62000000-0000-4000-8000-000000000003',false,'off');

insert into public.conversation_members(conversation_id,user_id) values
('62000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000002'),
('62000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000002'),
('62000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000002');

insert into public.music_tracks(id,user_id,visibility) values
('63000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001','private'),
('63000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000001','private'),
('63000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000001','private'),
('63000000-0000-4000-8000-000000000004','61000000-0000-4000-8000-000000000001','private'),
('63000000-0000-4000-8000-000000000005','61000000-0000-4000-8000-000000000001','private');

insert into public.music_track_access(track_id,user_id,conversation_id,granted_by) values
('63000000-0000-4000-8000-000000000001',null,'62000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001'),
('63000000-0000-4000-8000-000000000002',null,'62000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000001'),
('63000000-0000-4000-8000-000000000003',null,'62000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000001'),
('63000000-0000-4000-8000-000000000004','61000000-0000-4000-8000-000000000002',null,'61000000-0000-4000-8000-000000000001');

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000002',true);

do $read_checks$
declare
  v_count integer;
begin
  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000001';
  if v_count <> 0 then raise exception 'private track shared to E2E conversation was readable'; end if;

  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000002';
  if v_count <> 0 then raise exception 'private track shared to secret conversation was readable'; end if;

  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000003';
  if v_count <> 1 then raise exception 'normal group music share stopped working'; end if;

  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000004';
  if v_count <> 1 then raise exception 'direct user music share stopped working'; end if;

  select count(*) into v_count from public.music_track_access where track_id='63000000-0000-4000-8000-000000000001';
  if v_count <> 0 then raise exception 'E2E conversation member could read private music access metadata'; end if;

  select count(*) into v_count from public.music_track_access where track_id='63000000-0000-4000-8000-000000000002';
  if v_count <> 0 then raise exception 'secret conversation member could read private music access metadata'; end if;

  select count(*) into v_count from public.music_track_access where track_id='63000000-0000-4000-8000-000000000003';
  if v_count <> 1 then raise exception 'normal group member could not read music access metadata'; end if;
end
$read_checks$;
commit;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000001',true);

do $write_checks$
declare
  v_rejected boolean;
begin
  v_rejected := false;
  begin
    insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
    values ('63000000-0000-4000-8000-000000000005',null,'62000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'owner could create a music share into an E2E conversation'; end if;

  v_rejected := false;
  begin
    insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
    values ('63000000-0000-4000-8000-000000000005',null,'62000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'owner could create a music share into a secret conversation'; end if;

  insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
  values ('63000000-0000-4000-8000-000000000005',null,'62000000-0000-4000-8000-000000000003','61000000-0000-4000-8000-000000000001');

  insert into public.music_track_access(track_id,user_id,conversation_id,granted_by)
  values ('63000000-0000-4000-8000-000000000005','61000000-0000-4000-8000-000000000002',null,'61000000-0000-4000-8000-000000000001');
end
$write_checks$;
commit;

begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000002',true);
do $post_write$
declare
  v_count integer;
begin
  select count(*) into v_count from public.music_tracks where id='63000000-0000-4000-8000-000000000005';
  if v_count <> 1 then raise exception 'allowed normal/direct music share did not become readable'; end if;
end
$post_write$;
commit;

\echo 'Music-track E2E/secret-conversation guard integration assertions passed'
