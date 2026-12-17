alter table public.rim_telegram_notification_outbox
  add column if not exists claimed_at timestamptz;

comment on column public.rim_telegram_notification_outbox.claimed_at
  is 'Lease timestamp for crash-safe Telegram notification claims.';

create index if not exists rim_telegram_notification_outbox_processing_lease_idx
  on public.rim_telegram_notification_outbox (claimed_at)
  where status = 'processing';

update public.rim_telegram_notification_outbox
set status = case when attempts >= 5 then 'failed' else 'pending' end,
    claimed_at = null,
    next_attempt_at = case when attempts >= 5 then next_attempt_at else now() end,
    last_error = case
      when attempts >= 5 then coalesce(last_error, 'notification_worker_lease_expired')
      else last_error
    end
where status = 'processing';

create or replace function public.rim_telegram_set_notifications(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  update public.rim_telegram_user_links
  set notifications_enabled = coalesce(p_enabled, false),
      updated_at = now()
  where user_id = v_user and is_active = true;

  get diagnostics v_count = row_count;

  if v_count = 1 and not coalesce(p_enabled, false) then
    delete from public.rim_telegram_notification_outbox
    where user_id = v_user and status in ('pending', 'processing');
  end if;

  return v_count = 1;
end;
$$;

revoke all on function public.rim_telegram_set_notifications(boolean) from public, anon, authenticated;
grant execute on function public.rim_telegram_set_notifications(boolean) to authenticated;

create or replace function public.rim_telegram_claim_notifications(p_limit integer default 10)
returns table(id uuid, telegram_chat_id bigint, body text, sender_name text, conversation_title text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  -- Recover work abandoned by a timed-out or crashed Edge Function invocation.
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

  -- Permanently retire rows whose account link or conversation scope is no longer eligible.
  update public.rim_telegram_notification_outbox o
  set status = 'failed',
      claimed_at = null,
      last_error = coalesce(o.last_error, 'telegram_notification_scope_no_longer_eligible')
  where o.status = 'pending'
    and (
      not exists (
        select 1
        from public.rim_telegram_user_links l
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
         coalesce(nullif(c.title, ''), 'RIM')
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

revoke all on function public.rim_telegram_claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.rim_telegram_claim_notifications(integer) to service_role;

create or replace function public.rim_telegram_finish_notification(
  p_id uuid,
  p_success boolean,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.rim_telegram_notification_outbox
  set status = case when p_success then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
      sent_at = case when p_success then now() else null end,
      claimed_at = null,
      next_attempt_at = case
        when p_success then next_attempt_at
        else now() + make_interval(secs => least(3600, 30 * (2 ^ least(attempts, 6))::integer))
      end,
      last_error = case when p_success then null else left(coalesce(p_error, 'delivery_failed'), 400) end
  where id = p_id and status = 'processing';

  return found;
end;
$$;

revoke all on function public.rim_telegram_finish_notification(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.rim_telegram_finish_notification(uuid, boolean, text) to service_role;

-- Re-schedule by the same name to replace the previous five-second timeout.
select cron.schedule(
  'rim-telegram-notification-dispatch',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'rim_telegram_project_url') || '/functions/v1/telegram-channel-bridge/dispatch',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-rim-telegram-dispatch-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'rim_telegram_dispatch_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 25000
    );
  $job$
);
