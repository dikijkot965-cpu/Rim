-- Private Telegram bot image transport.
-- Canonical chat_messages rows remain the single source of truth; image bytes live in chat-files.

create or replace function public.rim_telegram_bot_send_photo(
  p_telegram_user_id bigint,
  p_update_id bigint,
  p_text text,
  p_image_path text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid;
  v_chat uuid;
  v_id uuid;
  v_client_id text;
begin
  if p_telegram_user_id is null or p_telegram_user_id <= 0
     or p_update_id is null or p_update_id <= 0
     or p_image_path is null
     or char_length(coalesce(p_text, '')) > 4000 then
    raise exception 'invalid_telegram_photo_message' using errcode = '22023';
  end if;

  select user_id, selected_conversation_id
    into v_user, v_chat
  from public.rim_telegram_user_links
  where telegram_user_id = p_telegram_user_id
    and is_active = true
  for update;

  if v_user is null then
    raise exception 'telegram_bot_not_linked' using errcode = '42501';
  end if;
  if v_chat is null then
    raise exception 'no_selected_conversation' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.conversation_members
    where conversation_id = v_chat and user_id = v_user
  ) then
    raise exception 'conversation_membership_required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversations
    where id = v_chat and e2e_mode = 'off' and is_secret = false
  ) then
    raise exception 'e2e_conversation_not_supported' using errcode = '42501';
  end if;

  if p_image_path !~ (
    '^' || v_user::text || '/' || v_chat::text || '/telegram/' ||
    p_update_id::text || '\.(jpg|jpeg|png|webp|gif)$'
  ) then
    raise exception 'telegram_photo_path_invalid' using errcode = '22023';
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'chat-files' and name = p_image_path
  ) then
    raise exception 'telegram_photo_object_missing' using errcode = 'P0002';
  end if;

  v_client_id := 'telegram:' || p_telegram_user_id::text || ':' || p_update_id::text;
  insert into public.chat_messages(
    conversation_id, sender_id, body, image_path, client_message_id
  ) values (
    v_chat, v_user, btrim(coalesce(p_text, '')), p_image_path, v_client_id
  )
  on conflict (sender_id, client_message_id) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id
    from public.chat_messages
    where sender_id = v_user and client_message_id = v_client_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.rim_telegram_bot_send_photo(bigint, bigint, text, text) from public, anon, authenticated;
grant execute on function public.rim_telegram_bot_send_photo(bigint, bigint, text, text) to service_role;

create or replace function public.rim_telegram_claim_notifications_with_media(p_limit integer default 10)
returns table(
  id uuid,
  telegram_chat_id bigint,
  body text,
  sender_name text,
  conversation_title text,
  image_path text
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.rim_telegram_notification_outbox o
  set status = case when o.attempts >= 5 then 'failed' else 'pending' end,
      claimed_at = null,
      last_error = case
        when o.attempts >= 5 then coalesce(o.last_error, 'notification_worker_lease_expired')
        else o.last_error
      end,
      next_attempt_at = case when o.attempts >= 5 then o.next_attempt_at else now() end
  where o.status = 'processing'
    and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes');

  update public.rim_telegram_notification_outbox o
  set status = 'failed',
      claimed_at = null,
      last_error = coalesce(o.last_error, 'telegram_notification_scope_no_longer_eligible')
  where o.status = 'pending'
    and (
      not exists (
        select 1 from public.rim_telegram_user_links l
        where l.user_id = o.user_id
          and l.is_active = true
          and l.notifications_enabled = true
      )
      or not exists (
        select 1
        from public.chat_messages m
        join public.conversations c on c.id = m.conversation_id
        where m.id = o.message_id
          and c.e2e_mode = 'off'
          and c.is_secret = false
          and m.encryption_version is null
          and m.encrypted_payload is null
      )
    );

  return query
  with candidates as (
    select o.id
    from public.rim_telegram_notification_outbox o
    join public.rim_telegram_user_links l
      on l.user_id = o.user_id
     and l.is_active = true
     and l.notifications_enabled = true
    join public.chat_messages m
      on m.id = o.message_id
     and m.encryption_version is null
     and m.encrypted_payload is null
    join public.conversations c
      on c.id = m.conversation_id
     and c.e2e_mode = 'off'
     and c.is_secret = false
    where o.status = 'pending'
      and o.next_attempt_at <= now()
    order by o.created_at
    limit least(greatest(coalesce(p_limit, 10), 1), 10)
    for update of o skip locked
  ), claimed as (
    update public.rim_telegram_notification_outbox o
    set status = 'processing',
        attempts = o.attempts + 1,
        claimed_at = now()
    from candidates c
    where c.id = o.id
    returning o.id, o.user_id, o.message_id
  )
  select cl.id,
         l.telegram_chat_id,
         m.body,
         coalesce(sender.display_name, 'Пользователь RIM'),
         coalesce(nullif(c.title, ''), 'RIM'),
         m.image_path
  from claimed cl
  join public.rim_telegram_user_links l
    on l.user_id = cl.user_id
   and l.is_active = true
   and l.notifications_enabled = true
  join public.chat_messages m
    on m.id = cl.message_id
   and m.encryption_version is null
   and m.encrypted_payload is null
  join public.conversations c
    on c.id = m.conversation_id
   and c.e2e_mode = 'off'
   and c.is_secret = false
  left join public.profiles sender on sender.id = m.sender_id;
end;
$$;
revoke all on function public.rim_telegram_claim_notifications_with_media(integer) from public, anon, authenticated;
grant execute on function public.rim_telegram_claim_notifications_with_media(integer) to service_role;
