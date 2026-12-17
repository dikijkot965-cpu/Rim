-- Make Telegram mirror publication atomic with its idempotency ledger.
create or replace function public.rim_telegram_bridge_publish_post(
  p_bridge_id uuid,
  p_telegram_message_id bigint,
  p_body text,
  p_image_path text default null,
  p_is_edit boolean default false,
  p_media_group_id text default null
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
begin
  if p_telegram_message_id is null or p_telegram_message_id <= 0
     or p_body is null or char_length(p_body) > 12000
     or (p_image_path is not null and char_length(p_image_path) > 1024)
     or (p_media_group_id is not null and char_length(p_media_group_id) > 64) then
    raise exception 'invalid_telegram_bridge_payload' using errcode = '22023';
  end if;

  select * into v_bridge
  from public.rim_telegram_channel_bridges
  where id = p_bridge_id and is_active = true
  for share;
  if not found then
    raise exception 'telegram_bridge_inactive' using errcode = 'P0002';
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
          image_path = coalesce(p_image_path, image_path),
          edited_at = now()
      where id = v_post_id and channel_id = v_bridge.rim_channel_id;
      if not found then
        raise exception 'rim_post_missing_for_telegram_edit' using errcode = 'P0002';
      end if;
    end if;
  else
    insert into public.channel_posts(channel_id, author_id, body, image_path)
    values (v_bridge.rim_channel_id, v_bridge.owner_id, p_body, p_image_path)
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

revoke all on function public.rim_telegram_bridge_publish_post(uuid,bigint,text,text,boolean,text) from public, anon, authenticated;
grant execute on function public.rim_telegram_bridge_publish_post(uuid,bigint,text,text,boolean,text) to service_role;
