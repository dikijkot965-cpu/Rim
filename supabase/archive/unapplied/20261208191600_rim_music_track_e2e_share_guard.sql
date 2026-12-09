-- RIM music-library access boundary for secret and E2E conversations.
-- Fail closed if the reviewed production table/policy contract has drifted.
do $preflight$
begin
  if to_regprocedure('public.rim_music_shared_tracks_ready()') is not null then
    raise exception 'music_track_e2e_guard_readiness_rpc_already_exists';
  end if;
  if to_regclass('public.music_tracks') is null or to_regclass('public.music_track_access') is null
     or to_regclass('public.conversations') is null or to_regclass('public.conversation_members') is null then
    raise exception 'music_track_e2e_guard_schema_missing';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='conversations' and column_name='is_secret' and data_type='boolean')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='conversations' and column_name='e2e_mode' and data_type='text') then
    raise exception 'music_track_e2e_guard_conversation_contract_mismatch';
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.music_track_access'::regclass and conname='music_access_target_check') then
    raise exception 'music_track_e2e_guard_target_constraint_missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_owner_add' and cmd='INSERT' and permissive='PERMISSIVE')
     or not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='music_access_read' and cmd='SELECT' and permissive='PERMISSIVE') then
    raise exception 'music_track_e2e_guard_expected_access_policies_missing';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='music_track_access' and policyname='rim_seed_only_session_gate' and cmd='ALL' and permissive='RESTRICTIVE') then
    raise exception 'music_track_e2e_guard_seed_session_gate_missing';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='music_tracks' and column_name='file_path' and data_type='text') then
    raise exception 'music_track_e2e_guard_file_path_contract_mismatch';
  end if;
  if to_regclass('storage.buckets') is null
     or not exists (select 1 from storage.buckets where id='music-library' and public is false) then
    raise exception 'music_track_e2e_guard_private_bucket_missing';
  end if;
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='storage' and c.relname='objects' and c.relrowsecurity
  ) then
    raise exception 'music_track_e2e_guard_storage_rls_disabled';
  end if;
  if to_regclass('storage.objects') is null
     or not exists (select 1 from information_schema.columns where table_schema='storage' and table_name='objects' and column_name='bucket_id' and data_type='text')
     or not exists (select 1 from information_schema.columns where table_schema='storage' and table_name='objects' and column_name='name' and data_type='text') then
    raise exception 'music_track_e2e_guard_storage_contract_mismatch';
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='music_files_read_public_or_owner' and cmd='SELECT' and permissive='PERMISSIVE') then
    raise exception 'music_track_e2e_guard_storage_read_policy_missing';
  end if;
end
$preflight$;

create or replace function public.can_access_music_track(target_track uuid)
returns boolean language sql stable security definer
set search_path = public set row_security = off
as $function$
  select exists (
    select 1 from public.music_tracks t
    where t.id = target_track
      and (
        t.user_id = auth.uid()
        or t.visibility = 'public'
        or exists (
          select 1 from public.music_track_access a
          where a.track_id = t.id
            and (
              a.conversation_id is null
              or exists (
                select 1 from public.conversations c
                where c.id = a.conversation_id
                  and c.is_secret is false and c.e2e_mode = 'off'
              )
            )
            and (
              a.user_id = auth.uid()
              or (
                a.conversation_id is not null
                and exists (
                  select 1 from public.conversation_members cm
                  where cm.conversation_id = a.conversation_id and cm.user_id = auth.uid()
                )
              )
            )
        )
      )
  );
$function$;

revoke all on function public.can_access_music_track(uuid) from public, anon;
grant execute on function public.can_access_music_track(uuid) to authenticated, service_role;

-- Runtime compatibility gate: clients must not query shared rows until this
-- migration has installed the secret/E2E-aware helper and Storage policies.
create function public.rim_music_shared_tracks_ready()
returns boolean
language sql
stable
security invoker
set search_path = public
as $function$
  select true;
$function$;
revoke all on function public.rim_music_shared_tracks_ready() from public, anon;
grant execute on function public.rim_music_shared_tracks_ready() to authenticated;

-- Restrictive policies are ANDed with every permissive policy. Existing
-- owner/grantor/direct-user/group semantics and the seed-only gate remain intact.
-- Add a permissive path for valid track grants. A restrictive policy alone can
-- only narrow access; it cannot grant recipients access beyond owner/public.
create policy music_files_shared_track_read
on storage.objects as permissive
for select to authenticated
using (
  bucket_id = 'music-library'
  and exists (
    select 1
    from public.music_tracks t
    where t.file_path = storage.objects.name
      and public.can_access_music_track(t.id)
  )
);

create policy music_access_secret_e2e_scope_select_guard
on public.music_track_access as restrictive
for select to authenticated
using (
  conversation_id is null
  or exists (
    select 1 from public.conversations c
    where c.id = music_track_access.conversation_id
      and c.is_secret is false and c.e2e_mode = 'off'
  )
);

create policy music_access_secret_e2e_scope_insert_guard
on public.music_track_access as restrictive
for insert to authenticated
with check (
  conversation_id is null
  or exists (
    select 1 from public.conversations c
    where c.id = music_track_access.conversation_id
      and c.is_secret is false and c.e2e_mode = 'off'
  )
);


-- Storage objects are the actual media bytes. Metadata RLS alone is insufficient:
-- the previous permissive policy exposed only owner/public files, so valid group
-- shares could never reach the audio object. This restrictive gate composes with
-- the existing owner/public policy and the seed-only session gate.
create policy music_files_secret_e2e_scope_guard
on storage.objects as restrictive
for select to authenticated
using (
  bucket_id <> 'music-library'
  or (storage.foldername(name))[1] = (select auth.uid())::text
  or exists (
    select 1
    from public.music_tracks t
    where t.file_path = storage.objects.name
      and public.can_access_music_track(t.id)
  )
);
