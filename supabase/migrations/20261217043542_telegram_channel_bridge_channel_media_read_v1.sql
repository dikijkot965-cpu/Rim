-- Allow authenticated members who can view a channel to read only media referenced by its posts.
drop policy if exists "channel_post_media_visible_to_channel_members" on storage.objects;
create policy "channel_post_media_visible_to_channel_members"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chat-files'
  and exists (
    select 1
    from public.channel_posts p
    where p.image_path = objects.name
      and public.app_can_view_channel(p.channel_id)
  )
);
