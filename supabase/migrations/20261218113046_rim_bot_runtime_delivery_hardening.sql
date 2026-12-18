-- Iteration: durable, leased bot update delivery and E2E boundary enforcement.
-- The runtime service uses service_role only; browser/API roles cannot claim or finish queue items.

alter table public.rim_bot_updates
  add column if not exists attempt_count integer not null default 0,
  add column if not exists available_at timestamptz not null default now(),
  add column if not exists claimed_by text,
  add column if not exists claim_expires_at timestamptz,
  add column if not exists last_error text,
  add column if not exists dead_lettered_at timestamptz;

alter table public.rim_bot_updates
  add constraint rim_bot_updates_attempt_count_nonnegative
  check (attempt_count >= 0);

create index if not exists rim_bot_updates_claimable_idx
  on public.rim_bot_updates (bot_id, available_at, id)
  where consumed_at is null and dead_lettered_at is null;

create or replace function public.rim_bot_claim_updates(
  p_bot_id uuid,
  p_runtime_instance text,
  p_limit integer default 10
)
returns table(update_id bigint, payload jsonb, attempt_count integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if p_runtime_instance is null or length(btrim(p_runtime_instance)) not between 1 and 128 then
    raise exception 'invalid_runtime_instance' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid_claim_limit' using errcode = '22023';
  end if;
  if not exists (select 1 from public.rim_bots b where b.id = p_bot_id and b.is_active is true) then
    raise exception 'bot_not_active' using errcode = 'P0002';
  end if;

  return query
  with picked as (
    select u.id
    from public.rim_bot_updates u
    where u.bot_id = p_bot_id
      and u.consumed_at is null
      and u.dead_lettered_at is null
      and u.available_at <= now()
      and (u.claim_expires_at is null or u.claim_expires_at <= now())
    order by u.id
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update public.rim_bot_updates u
    set claimed_by = p_runtime_instance,
        claim_expires_at = now() + interval '90 seconds',
        attempt_count = u.attempt_count + 1
    from picked p
    where u.id = p.id
    returning u.id, u.payload, u.attempt_count
  )
  select c.id, c.payload, c.attempt_count from claimed c order by c.id;
end;
$function$;

create or replace function public.rim_bot_finish_update(
  p_bot_id uuid,
  p_update_id bigint,
  p_runtime_instance text,
  p_success boolean,
  p_error text default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_attempt_count integer;
begin
  if p_runtime_instance is null or length(btrim(p_runtime_instance)) not between 1 and 128 then
    raise exception 'invalid_runtime_instance' using errcode = '22023';
  end if;
  if p_success is null then
    raise exception 'invalid_success_flag' using errcode = '22023';
  end if;

  select u.attempt_count
  into v_attempt_count
  from public.rim_bot_updates u
  where u.id = p_update_id
    and u.bot_id = p_bot_id
    and u.claimed_by = p_runtime_instance
    and u.claim_expires_at > now()
    and u.consumed_at is null
    and u.dead_lettered_at is null
  for update;

  if not found then
    return 'claim_lost';
  end if;

  if p_success then
    update public.rim_bot_updates
    set consumed_at = now(),
        claimed_by = null,
        claim_expires_at = null,
        last_error = null
    where id = p_update_id and bot_id = p_bot_id;
    return 'consumed';
  end if;

  if v_attempt_count >= 5 then
    update public.rim_bot_updates
    set dead_lettered_at = now(),
        claimed_by = null,
        claim_expires_at = null,
        last_error = left(coalesce(nullif(btrim(p_error), ''), 'handler_failed'), 1000)
    where id = p_update_id and bot_id = p_bot_id;
    return 'dead_lettered';
  end if;

  update public.rim_bot_updates
  set available_at = now() + make_interval(secs => least(300, power(2, least(v_attempt_count, 8))::integer)),
      claimed_by = null,
      claim_expires_at = null,
      last_error = left(coalesce(nullif(btrim(p_error), ''), 'handler_failed'), 1000)
  where id = p_update_id and bot_id = p_bot_id;
  return 'retry_scheduled';
end;
$function$;

revoke all on function public.rim_bot_claim_updates(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.rim_bot_claim_updates(uuid, text, integer) to service_role;
revoke all on function public.rim_bot_finish_update(uuid, bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function public.rim_bot_finish_update(uuid, bigint, text, boolean, text) to service_role;

create or replace function public.rim_bot_send_message(p_bot_id uuid, p_chat_id uuid, p_text text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_bot public.rim_bots%rowtype;
  v_conversation public.conversations%rowtype;
  v_message_id uuid;
begin
  select * into v_bot
  from public.rim_bots
  where id = p_bot_id and is_active is true;
  if not found then raise exception 'bot_not_active'; end if;

  select * into v_conversation
  from public.conversations
  where id = p_chat_id;
  if not found then raise exception 'conversation_not_found'; end if;
  if coalesce(v_conversation.e2e_mode, 'off') <> 'off' or coalesce(v_conversation.is_secret, false) then
    raise exception 'bot_e2e_scope_forbidden';
  end if;

  if p_text is null or length(btrim(p_text)) = 0 or length(p_text) > 4096 then
    raise exception 'invalid_message_text';
  end if;
  if not exists (
    select 1 from public.conversation_members
    where conversation_id = p_chat_id and user_id = v_bot.bot_user_id
  ) then
    raise exception 'bot_is_not_a_chat_member';
  end if;

  insert into public.chat_messages(conversation_id, sender_id, body, client_message_id)
  values (p_chat_id, v_bot.bot_user_id, p_text, 'bot:' || p_bot_id::text || ':' || gen_random_uuid()::text)
  returning id into v_message_id;

  update public.conversations set last_message_at = now() where id = p_chat_id;
  return v_message_id;
end;
$function$;

revoke all on function public.rim_bot_send_message(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rim_bot_send_message(uuid, uuid, text) to service_role;

create or replace function private.rim_capture_bot_message()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_bot record;
  v_update_id bigint;
begin
  if not exists (
    select 1 from public.conversations c
    where c.id = new.conversation_id
      and coalesce(c.e2e_mode, 'off') = 'off'
      and coalesce(c.is_secret, false) is false
  ) then
    return new;
  end if;

  for v_bot in
    select b.id
    from public.rim_bots b
    join public.conversation_members cm
      on cm.user_id = b.bot_user_id and cm.conversation_id = new.conversation_id
    where b.is_active is true
      and b.bot_user_id <> new.sender_id
      and not exists (
        select 1 from public.rim_bots sender_bot where sender_bot.bot_user_id = new.sender_id
      )
  loop
    insert into public.rim_bot_updates(bot_id, update_type, payload)
    values (
      v_bot.id,
      'message',
      jsonb_build_object(
        'message',
        jsonb_build_object(
          'message_id', new.id,
          'chat_id', new.conversation_id,
          'from_user_id', new.sender_id,
          'text', new.body,
          'date', new.created_at
        )
      )
    )
    returning id into v_update_id;

    update public.rim_bot_updates
    set payload = jsonb_set(payload, '{update_id}', to_jsonb(v_update_id), true)
    where id = v_update_id;
  end loop;

  return new;
end;
$function$;

revoke all on function private.rim_capture_bot_message() from public, anon, authenticated;
