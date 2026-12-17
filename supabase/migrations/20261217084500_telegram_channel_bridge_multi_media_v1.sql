-- Preserve all Telegram media attachments on channel posts and expose them through member-scoped Storage access.
alter table public.channel_posts
  add column if not exists media_items jsonb not null default '[]'::jsonb;

alter table public.channel_posts
  drop constraint if exists channel_posts_media_items_array_check;
alter table public.channel_posts
  add constraint channel_posts_media_items_array_check
  check (jsonb_typeof(media_items) = 'array' and jsonb_array_length(media_items) <= 10);

create or replace function public.rim_telegram_bridge_publish_post(
  p_bridge_id uuid,
  p_telegram_message_id bigint,
  p_body text,
  p_image_path text,
  p_is_edit boolean,
  p_media_group_id text,
  p_media_items jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = pg_catalog, public, auth
as $$
declare
  v_bridge public.rim_telegram_channel_bridges%rowtype;
  v_channel public.channels%rowtype;
  v_delivery public.rim_telegram_bridge_deliveries%rowtype;
  v_post_id uuid;
  v_media_prefix text;
begin
  if p_telegram_message_id is null or p_telegram_message_id <= 0
     or p_body is null or char_length(p_body) > 12000
     or (p_image_path is not null and char_length(p_image_path) > 1024)
     or (p_media_group_id is not null and char_length(p_media_group_id) > 64) then
    raise exception 'invalid_telegram_bridge_payload' using errcode = '22023';
  end if;

  if p_media_items is null or jsonb_typeof(p_media_items) <> 'array' then
    raise exception 'invalid_telegram_bridge_media_array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_media_items) > 10 or octet_length(p_media_items::text) > 65536 then
    raise exception 'telegram_bridge_media_limit_exceeded' using errcode = '22023';
  end if;

  select * into v_bridge
  from public.rim_telegram_channel_bridges
  where id = p_bridge_id and is_active = true
  for share;
  if not found then
    raise exception 'telegram_bridge_inactive' using errcode = 'P0002';
  end if;

  v_media_prefix := 'channels/' || v_bridge.rim_channel_id::text || '/telegram/';
  if exists (
    select 1
    from jsonb_array_elements(p_media_items) as media_item(value)
    where jsonb_typeof(media_item.value) <> 'object'
       or coalesce(media_item.value->>'path', '') = ''
       or left(media_item.value->>'path', length(v_media_prefix)) <> v_media_prefix
       or position('..' in media_item.value->>'path') > 0
       or char_length(coalesce(media_item.value->>'mime_type', '')) > 128
       or char_length(coalesce(media_item.value->>'kind', '')) > 32
       or char_length(coalesce(media_item.value->>'file_name', '')) > 255
  ) then
    raise exception 'invalid_telegram_bridge_media_metadata' using errcode = '22023';
  end if;

  if p_image_path is not null and not exists (
    select 1 from jsonb_array_elements(p_media_items) as media_item(value)
    where media_item.value->>'path' = p_image_path
  ) then
    raise exception 'telegram_image_path_not_in_media_items' using errcode = '22023';
  end if;

  select * into v_channel
  from public.channels
  where id = v_bridge.rim_channel_id
    and owner_id = v_bridge.owner_id
    and e2e_mode = 'off'
  for share;
  if not found then
    raise exception 'rim_channel_access_changed_or_e2e_enabled' using errcode = '42501';
  end if;

  insert into public.rim_telegram_bridge_deliveries (
    bridge_id, telegram_message_id, telegram_media_group_id, status
  ) values (
    p_bridge_id, p_telegram_message_id, p_media_group_id, 'pending'
  )
  on conflict (bridge_id, telegram_message_id) do nothing;

  select * into v_delivery
  from public.rim_telegram_bridge_deliveries
  where bridge_id = p_bridge_id and telegram_message_id = p_telegram_message_id
  for update;

  if v_delivery.rim_post_id is not null then
    v_post_id := v_delivery.rim_post_id;
    if p_is_edit then
      update public.channel_posts
      set body = p_body,
          image_path = p_image_path,
          media_items = p_media_items,
          edited_at = now()
      where id = v_post_id and channel_id = v_bridge.rim_channel_id;
      if not found then
        raise exception 'rim_post_missing_for_telegram_edit' using errcode = 'P0002';
      end if;
    end if;
  else
    insert into public.channel_posts(channel_id, author_id, body, image_path, media_items)
    values (v_bridge.rim_channel_id, v_bridge.owner_id, p_body, p_image_path, p_media_items)
    returning id into v_post_id;
  end if;

  update public.rim_telegram_bridge_deliveries
  set rim_post_id = v_post_id,
      status = 'published',
      telegram_media_group_id = p_media_group_id,
      last_error = null,
      updated_at = now()
  where id = v_delivery.id;

  return v_post_id;
end;
$$;

revoke all on function public.rim_telegram_bridge_publish_post(uuid,bigint,text,text,boolean,text,jsonb) from public, anon, authenticated;
grant execute on function public.rim_telegram_bridge_publish_post(uuid,bigint,text,text,boolean,text,jsonb) to service_role;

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
    where public.app_can_view_channel(p.channel_id)
      and (
        p.image_path = objects.name
        or exists (
          select 1
          from jsonb_array_elements(p.media_items) as media_item(value)
          where media_item.value->>'path' = objects.name
        )
      )
  )
);
