-- Telegram account linking, private bot relay, and opt-in message notifications.
-- Messages remain canonical in chat_messages; this integration stores only Telegram routing metadata.

create table if not exists public.rim_telegram_user_links (
  telegram_user_id bigint primary key,
  telegram_chat_id bigint not null,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  selected_conversation_id uuid references public.conversations(id) on delete set null,
  notifications_enabled boolean not null default false,
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_telegram_user_links_active_user_idx
  on public.rim_telegram_user_links(user_id) where is_active = true;

alter table public.rim_telegram_user_links enable row level security;
revoke all on public.rim_telegram_user_links from public, anon, authenticated;
grant all on public.rim_telegram_user_links to service_role;

create table if not exists public.rim_telegram_notification_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','processing','sent','failed')),
  attempts integer not null default 0 check (attempts between 0 and 20),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint rim_telegram_notification_outbox_message_user_key unique(message_id,user_id)
);
create index if not exists rim_telegram_notification_outbox_pending_idx
  on public.rim_telegram_notification_outbox(next_attempt_at,created_at)
  where status='pending';
alter table public.rim_telegram_notification_outbox enable row level security;
revoke all on public.rim_telegram_notification_outbox from public, anon, authenticated;
grant all on public.rim_telegram_notification_outbox to service_role;

create or replace function public.rim_telegram_get_settings()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_user uuid := auth.uid(); v_link public.rim_telegram_user_links%rowtype; v_identity boolean;
begin
  if v_user is null then raise exception 'authentication_required' using errcode='42501'; end if;
  select exists(select 1 from public.rim_auth_identities where provider='telegram' and user_id=v_user and status='active') into v_identity;
  select * into v_link from public.rim_telegram_user_links where user_id=v_user;
  return jsonb_build_object(
    'account_linked', coalesce(v_identity,false),
    'bot_chat_linked', coalesce(v_link.is_active,false),
    'notifications_enabled', coalesce(v_link.notifications_enabled,false)
  );
end;
$$;
revoke all on function public.rim_telegram_get_settings() from public, anon;
grant execute on function public.rim_telegram_get_settings() to authenticated;

create or replace function public.rim_telegram_set_notifications(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_user uuid := auth.uid(); v_count integer;
begin
  if v_user is null then raise exception 'authentication_required' using errcode='42501'; end if;
  update public.rim_telegram_user_links
    set notifications_enabled = coalesce(p_enabled,false), updated_at=now()
    where user_id=v_user and is_active=true;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
revoke all on function public.rim_telegram_set_notifications(boolean) from public, anon;
grant execute on function public.rim_telegram_set_notifications(boolean) to authenticated;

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
    and c.e2e_mode='off'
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
  if not exists(select 1 from public.conversations where id=p_conversation_id and e2e_mode='off') then return false; end if;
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
  if not exists(select 1 from public.conversations where id=v_chat and e2e_mode='off') then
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
    and c.e2e_mode='off'
  on conflict(message_id,user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.rim_telegram_enqueue_notifications() from public, anon, authenticated;
drop trigger if exists rim_telegram_enqueue_notifications on public.chat_messages;
create trigger rim_telegram_enqueue_notifications
after insert on public.chat_messages
for each row execute function public.rim_telegram_enqueue_notifications();

create or replace function public.rim_telegram_claim_notifications(p_limit integer default 40)
returns table(id uuid,telegram_chat_id bigint,body text,sender_name text,conversation_title text)
language sql
security definer
set search_path = pg_catalog, public
as $$
  with candidates as (
    select o.id
    from public.rim_telegram_notification_outbox o
    where o.status='pending' and o.next_attempt_at<=now()
    order by o.created_at
    for update skip locked
    limit least(greatest(coalesce(p_limit,40),1),100)
  ), claimed as (
    update public.rim_telegram_notification_outbox o
      set status='processing',attempts=o.attempts+1
    from candidates c where c.id=o.id
    returning o.id,o.user_id,o.message_id,o.attempts
  )
  select cl.id,l.telegram_chat_id,m.body,
         coalesce(sender.display_name,'Пользователь RIM'),
         coalesce(nullif(c.title,''),'RIM')
  from claimed cl
  join public.rim_telegram_user_links l on l.user_id=cl.user_id and l.is_active=true and l.notifications_enabled=true
  join public.chat_messages m on m.id=cl.message_id
  join public.conversations c on c.id=m.conversation_id and c.e2e_mode='off'
  left join public.profiles sender on sender.id=m.sender_id;
$$;
revoke all on function public.rim_telegram_claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.rim_telegram_claim_notifications(integer) to service_role;

create or replace function public.rim_telegram_finish_notification(p_id uuid,p_success boolean,p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.rim_telegram_notification_outbox
  set status=case when p_success then 'sent' when attempts>=5 then 'failed' else 'pending' end,
      sent_at=case when p_success then now() else null end,
      next_attempt_at=case when p_success then next_attempt_at else now()+make_interval(secs=>least(3600,30*(2^least(attempts,6))::integer)) end,
      last_error=case when p_success then null else left(coalesce(p_error,'delivery_failed'),400) end
  where id=p_id and status='processing';
  return found;
end;
$$;
revoke all on function public.rim_telegram_finish_notification(uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.rim_telegram_finish_notification(uuid,boolean,text) to service_role;

do $$
begin
  if not exists(select 1 from vault.secrets where name='rim_telegram_project_url') then
    perform vault.create_secret('https://xxvcsaomkyknudoaixbs.supabase.co','rim_telegram_project_url');
  end if;
  if not exists(select 1 from vault.secrets where name='rim_telegram_dispatch_secret') then
    perform vault.create_secret(encode(gen_random_bytes(32),'hex'),'rim_telegram_dispatch_secret');
  end if;
  if not exists(select 1 from cron.job where jobname='rim-telegram-notification-dispatch') then
    perform cron.schedule('rim-telegram-notification-dispatch','* * * * *',$job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name='rim_telegram_project_url') || '/functions/v1/telegram-channel-bridge/dispatch',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'x-rim-telegram-dispatch-secret',(select decrypted_secret from vault.decrypted_secrets where name='rim_telegram_dispatch_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 5000
      );
    $job$);
  end if;
end;
$$;
