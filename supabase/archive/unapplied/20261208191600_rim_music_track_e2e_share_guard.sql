-- RIM music-library access boundary for secret and E2E conversations.
-- Fail closed if the reviewed production table/policy contract has drifted.
do $preflight$
begin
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

-- Restrictive policies are ANDed with every permissive policy. Existing
-- owner/grantor/direct-user/group semantics and the seed-only gate remain intact.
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
