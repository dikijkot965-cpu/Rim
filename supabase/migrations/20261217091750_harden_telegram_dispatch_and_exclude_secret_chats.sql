create or replace function public.rim_telegram_dispatch_authorized(p_secret text)
returns boolean
language sql
security definer
set search_path = pg_catalog, vault
as $$
  select coalesce(
    p_secret is not null
    and char_length(p_secret) >= 32
    and p_secret = (select decrypted_secret from vault.decrypted_secrets where name='rim_telegram_dispatch_secret'),
    false
  );
$$;
revoke all on function public.rim_telegram_dispatch_authorized(text) from public, anon, authenticated;
grant execute on function public.rim_telegram_dispatch_authorized(text) to service_role;

create or replace function public.rim_telegram_bot_list_chats(p_telegram_user_id bigint)
returns table(conversation_id uuid, title text, last_message_at timestamptz, is_selected boolean)
language sql
security definer
set search_path = pg_catalog, public
as $$
  select c.id,
         coalesce(nullif(c.title,''), nullif(other_members.names,''), 'Беседа') as title,
         c.last_message_at,
         l.selected_conversation_id = c.id
  from public.rim_telegram_user_links l
  join public.conversation_members mine on mine.user_id=l.user_id
  join public.conversations c on c.id=mine.conversation_id
  left join lateral (
    select string_agg(p.display_name, ', ' order by p.display_name) as names
    from public.conversation_members cm
    join public.profiles p on p.id=cm.user_id
    where cm.conversation_id=c.id and cm.user_id<>l.user_id
  ) other_members on true
  where l.telegram_user_id=p_telegram_user_id and l.is_active=true
    and c.e2e_mode='off' and c.is_secret=false
  order by c.last_message_at desc nulls last, c.created_at desc
  limit 30;
$$;
revoke all on function public.rim_telegram_bot_list_chats(bigint) from public, anon, authenticated;
grant execute on function public.rim_telegram_bot_list_chats(bigint) to service_role;

create or replace function public.rim_telegram_bot_select_chat(p_telegram_user_id bigint,p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_user uuid;
begin
  select user_id into v_user from public.rim_telegram_user_links
    where telegram_user_id=p_telegram_user_id and is_active=true;
  if v_user is null then return false; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=p_conversation_id and user_id=v_user) then return false; end if;
  if not exists(select 1 from public.conversations where id=p_conversation_id and e2e_mode='off' and is_secret=false) then return false; end if;
  update public.rim_telegram_user_links set selected_conversation_id=p_conversation_id,updated_at=now()
    where telegram_user_id=p_telegram_user_id and user_id=v_user and is_active=true;
  return found;
end;
$$;
revoke all on function public.rim_telegram_bot_select_chat(bigint,uuid) from public, anon, authenticated;
grant execute on function public.rim_telegram_bot_select_chat(bigint,uuid) to service_role;

create or replace function public.rim_telegram_bot_send_message(p_telegram_user_id bigint,p_update_id bigint,p_text text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_user uuid; v_chat uuid; v_id uuid; v_client_id text;
begin
  if p_update_id is null or p_update_id <= 0 or p_text is null or char_length(btrim(p_text))=0 or char_length(p_text)>4096 then
    raise exception 'invalid_telegram_message' using errcode='22023';
  end if;
  select user_id,selected_conversation_id into v_user,v_chat from public.rim_telegram_user_links
    where telegram_user_id=p_telegram_user_id and is_active=true;
  if v_user is null then raise exception 'telegram_bot_not_linked' using errcode='42501'; end if;
  if v_chat is null then raise exception 'no_selected_conversation' using errcode='P0001'; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=v_chat and user_id=v_user) then
    raise exception 'conversation_membership_required' using errcode='42501';
  end if;
  if not exists(select 1 from public.conversations where id=v_chat and e2e_mode='off' and is_secret=false) then
    raise exception 'e2e_conversation_not_supported' using errcode='42501';
  end if;
  v_client_id := 'telegram:'||p_telegram_user_id::text||':'||p_update_id::text;
  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
    values(v_chat,v_user,btrim(p_text),v_client_id)
    on conflict (sender_id,client_message_id) do nothing
    returning id into v_id;
  if v_id is null then
    select id into v_id from public.chat_messages where sender_id=v_user and client_message_id=v_client_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.rim_telegram_bot_send_message(bigint,bigint,text) from public, anon, authenticated;
grant execute on function public.rim_telegram_bot_send_message(bigint,bigint,text) to service_role;

create or replace function public.rim_telegram_enqueue_notifications()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.encryption_version is not null or new.encrypted_payload is not null then return new; end if;
  insert into public.rim_telegram_notification_outbox(user_id,message_id)
  select l.user_id,new.id
  from public.conversation_members cm
  join public.rim_telegram_user_links l on l.user_id=cm.user_id
  join public.conversations c on c.id=cm.conversation_id
  where cm.conversation_id=new.conversation_id
    and cm.user_id<>new.sender_id
    and l.is_active=true and l.notifications_enabled=true
    and c.e2e_mode='off' and c.is_secret=false
  on conflict(message_id,user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.rim_telegram_enqueue_notifications() from public, anon, authenticated;
drop trigger if exists rim_telegram_enqueue_notifications on public.chat_messages;
create trigger rim_telegram_enqueue_notifications
after insert on public.chat_messages
for each row execute function public.rim_telegram_enqueue_notifications();
