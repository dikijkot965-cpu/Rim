-- STAGED ONLY. This is a reviewed SQL patch, not a deployable migration.
-- Generate a timestamped migration with the Supabase CLI, replay on PostgreSQL 17,
-- compare against the live schema, then deploy only through the approved migration path.
-- Prevent private music-track grants from crossing secret or E2E conversation boundaries.

begin;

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
              a.conversation_id is null
              or exists (
                select 1
                from public.conversations c
                where c.id = a.conversation_id
                  and c.is_secret is false
                  and c.e2e_mode = 'off'
              )
            )
            and (
              a.user_id = auth.uid()
              or (
                a.conversation_id is not null
                and exists (
                  select 1
                  from public.conversation_members cm
                  where cm.conversation_id = a.conversation_id
                    and cm.user_id = auth.uid()
                )
              )
            )
        )
      )
  );
$function$;

revoke all on function public.can_access_music_track(uuid) from public, anon;
grant execute on function public.can_access_music_track(uuid) to authenticated, service_role;

drop policy if exists music_access_owner_add on public.music_track_access;
create policy music_access_owner_add
on public.music_track_access
for insert
to authenticated
with check (
  granted_by = auth.uid()
  and exists (
    select 1
    from public.music_tracks t
    where t.id = music_track_access.track_id
      and t.user_id = auth.uid()
  )
  and (
    conversation_id is null
    or exists (
      select 1
      from public.conversations c
      where c.id = music_track_access.conversation_id
        and c.is_secret is false
        and c.e2e_mode = 'off'
    )
  )
);

drop policy if exists music_access_read on public.music_track_access;
create policy music_access_read
on public.music_track_access
for select
to authenticated
using (
  granted_by = auth.uid()
  or user_id = auth.uid()
  or (
    conversation_id is not null
    and exists (
      select 1
      from public.conversations c
      where c.id = music_track_access.conversation_id
        and c.is_secret is false
        and c.e2e_mode = 'off'
    )
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = music_track_access.conversation_id
        and cm.user_id = auth.uid()
    )
  )
);

commit;
