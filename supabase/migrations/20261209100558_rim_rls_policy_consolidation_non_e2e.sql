-- Consolidate equivalent permissive RLS predicates without changing row visibility.
-- This migration is deliberately limited to non-E2E application tables.
-- Restrictive seed-session gates are preserved unchanged.

begin;

-- Read-only visibility policies: PostgreSQL ORs permissive policies for the
-- same role/action. Replacing equivalent policies with one OR predicate keeps
-- authorization semantics while avoiding repeated policy evaluation.

drop policy if exists app_channels_read on public.channels;
drop policy if exists channel_catalog_read on public.channels;
create policy channels_read_access
on public.channels
for select to authenticated
using (
  is_public = true
  or owner_id = (select auth.uid())
  or public.app_is_channel_member(id)
  or public.app_is_imperator()
  or catalog_visible = true
  or public.app_can_view_channel(id)
);

drop policy if exists "Members can view conversations" on public.conversations;
drop policy if exists "Public groups are discoverable" on public.conversations;
drop policy if exists conversations_group_creator_read on public.conversations;
create policy conversations_read_access
on public.conversations
for select to authenticated
using (
  public.is_conversation_member(id)
  or (type = 'group' and is_private = false)
  or (type = 'group' and created_by = (select auth.uid()))
);

drop policy if exists conversation_read_state_read on public.conversation_read_state;
drop policy if exists direct_chat_members_can_view_peer_read_state on public.conversation_read_state;
create policy conversation_read_state_read_access
on public.conversation_read_state
for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1
    from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id
    where cm.conversation_id = conversation_read_state.conversation_id
      and cm.user_id = (select auth.uid())
      and c.type = 'direct'
  )
);

drop policy if exists music_tracks_read_public_or_owner on public.music_tracks;
drop policy if exists music_tracks_shared_read on public.music_tracks;
create policy music_tracks_read_access
on public.music_tracks
for select to authenticated
using (
  visibility = 'public'
  or user_id = (select auth.uid())
  or public.can_access_music_track(id)
);

drop policy if exists storage_usage_admin_read on public.user_storage_usage;
drop policy if exists storage_usage_read_own on public.user_storage_usage;
create policy user_storage_usage_read_access
on public.user_storage_usage
for select to authenticated
using (
  public.app_is_imperator()
  or user_id = (select auth.uid())
);

-- FOR ALL write policies also participated in SELECT's permissive OR. Split
-- their write actions explicitly and retain the exact former read visibility.

drop policy if exists achievements_admin on public.achievements;
create policy achievements_admin_insert
on public.achievements for insert to authenticated
with check (public.app_is_imperator());
create policy achievements_admin_update
on public.achievements for update to authenticated
using (public.app_is_imperator())
with check (public.app_is_imperator());
create policy achievements_admin_delete
on public.achievements for delete to authenticated
using (public.app_is_imperator());

drop policy if exists user_achievements_admin on public.user_achievements;
create policy user_achievements_admin_insert
on public.user_achievements for insert to authenticated
with check (public.app_is_imperator());
create policy user_achievements_admin_update
on public.user_achievements for update to authenticated
using (public.app_is_imperator())
with check (public.app_is_imperator());
create policy user_achievements_admin_delete
on public.user_achievements for delete to authenticated
using (public.app_is_imperator());

drop policy if exists channel_wallpapers_manage on public.channel_wallpapers;
drop policy if exists channel_wallpapers_read_visible on public.channel_wallpapers;
create policy channel_wallpapers_read_access
on public.channel_wallpapers for select to authenticated
using (
  public.app_can_manage_channel(channel_id)
  or public.app_can_view_channel(channel_id)
);
create policy channel_wallpapers_insert
on public.channel_wallpapers for insert to authenticated
with check (
  public.app_can_manage_channel(channel_id)
  and updated_by = (select auth.uid())
);
create policy channel_wallpapers_update
on public.channel_wallpapers for update to authenticated
using (public.app_can_manage_channel(channel_id))
with check (
  public.app_can_manage_channel(channel_id)
  and updated_by = (select auth.uid())
);
create policy channel_wallpapers_delete
on public.channel_wallpapers for delete to authenticated
using (public.app_can_manage_channel(channel_id));

drop policy if exists playlists_owner_manage on public.music_playlists;
create policy playlists_owner_insert
on public.music_playlists for insert to authenticated
with check (owner_id = (select auth.uid()));
create policy playlists_owner_update
on public.music_playlists for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));
create policy playlists_owner_delete
on public.music_playlists for delete to authenticated
using (owner_id = (select auth.uid()));

drop policy if exists playlist_items_owner_manage on public.music_playlist_items;
create policy playlist_items_owner_insert
on public.music_playlist_items for insert to authenticated
with check (
  exists (
    select 1 from public.music_playlists p
    where p.id = music_playlist_items.playlist_id
      and p.owner_id = (select auth.uid())
  )
);
create policy playlist_items_owner_update
on public.music_playlist_items for update to authenticated
using (
  exists (
    select 1 from public.music_playlists p
    where p.id = music_playlist_items.playlist_id
      and p.owner_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.music_playlists p
    where p.id = music_playlist_items.playlist_id
      and p.owner_id = (select auth.uid())
  )
);
create policy playlist_items_owner_delete
on public.music_playlist_items for delete to authenticated
using (
  exists (
    select 1 from public.music_playlists p
    where p.id = music_playlist_items.playlist_id
      and p.owner_id = (select auth.uid())
  )
);

drop policy if exists "Users manage own private profile details" on public.profile_private_details;
create policy profile_private_details_insert
on public.profile_private_details for insert to authenticated
with check (user_id = (select auth.uid()));
create policy profile_private_details_update
on public.profile_private_details for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));
create policy profile_private_details_delete
on public.profile_private_details for delete to authenticated
using (user_id = (select auth.uid()));

drop policy if exists profile_privacy_owner_manage on public.profile_section_privacy;
create policy profile_privacy_owner_insert
on public.profile_section_privacy for insert to authenticated
with check (user_id = (select auth.uid()));
create policy profile_privacy_owner_update
on public.profile_section_privacy for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));
create policy profile_privacy_owner_delete
on public.profile_section_privacy for delete to authenticated
using (user_id = (select auth.uid()));

drop policy if exists moderation_actions_admin_manage on public.user_moderation_actions;
create policy moderation_actions_admin_insert
on public.user_moderation_actions for insert to authenticated
with check (public.app_is_imperator());
create policy moderation_actions_admin_update
on public.user_moderation_actions for update to authenticated
using (public.app_is_imperator())
with check (public.app_is_imperator());
create policy moderation_actions_admin_delete
on public.user_moderation_actions for delete to authenticated
using (public.app_is_imperator());

commit;
