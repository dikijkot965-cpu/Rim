-- Cross-client idempotency for RIN chat triggers.
-- A single message can be observed by multiple consenting clients/devices.
create table if not exists public.rim_rin_trigger_jobs (
  message_id text primary key check (length(message_id) between 1 and 128),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  claim_token uuid not null,
  status text not null default 'processing' check (status in ('processing','completed','failed')),
  lease_expires_at timestamptz not null default (now() + interval '5 minutes'),
  attempts integer not null default 1 check (attempts between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_rin_trigger_jobs_lease_idx
  on public.rim_rin_trigger_jobs(status, lease_expires_at);

alter table public.rim_rin_trigger_jobs enable row level security;
revoke all on public.rim_rin_trigger_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.rim_rin_trigger_jobs to service_role;

create schema if not exists private;

create table if not exists private.rim_rin_worker_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid, p_claim_token uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare v_claimed text;
begin
  if p_message_id is null or length(p_message_id) not between 1 and 128
     or p_conversation_id is null or p_actor_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_claim' using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.rim_rin_trigger_jobs (
    message_id, conversation_id, actor_user_id, claim_token, status, lease_expires_at, attempts
  ) values (
    p_message_id, p_conversation_id, p_actor_user_id, p_claim_token, 'processing', now() + interval '5 minutes', 1
  )
  on conflict (message_id) do update
     set actor_user_id = excluded.actor_user_id,
         claim_token = excluded.claim_token,
         status = 'processing',
         lease_expires_at = clock_timestamp() + interval '5 minutes',
         attempts = public.rim_rin_trigger_jobs.attempts + 1,
         updated_at = now()
   where public.rim_rin_trigger_jobs.conversation_id = excluded.conversation_id
     and public.rim_rin_trigger_jobs.status <> 'completed'
     and (public.rim_rin_trigger_jobs.status = 'failed'
          or public.rim_rin_trigger_jobs.lease_expires_at <= clock_timestamp())
     and public.rim_rin_trigger_jobs.attempts < 5
  returning message_id into v_claimed;
  return v_claimed is not null;
end;
$$;

create or replace function public.rim_rin_get_trigger_context(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid,
  p_bot_user_id uuid, p_claim_token uuid
) returns table(sender_id uuid, body text, created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_registered_bot uuid;
begin
  if p_message_id is null or p_conversation_id is null or p_actor_user_id is null
     or p_bot_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_context' using errcode = '22023';
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    return;
  end if;

  -- Context is fetched only while the exact claim is current and consent remains valid.
  if not exists (
    select 1
      from public.rim_rin_trigger_jobs j
      join public.chat_messages m on m.id::text = j.message_id
      join public.conversations c on c.id = j.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where j.message_id = p_message_id
       and j.conversation_id = p_conversation_id
       and j.actor_user_id = p_actor_user_id
       and j.claim_token = p_claim_token
       and j.status = 'processing'
       and j.lease_expires_at > clock_timestamp()
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return; end if;

  return query
    select history.sender_id, history.body, history.created_at
      from (
        select m.sender_id, m.body, m.created_at
          from public.chat_messages m
         where m.conversation_id = p_conversation_id
         order by m.created_at desc
         limit 18
      ) history
     order by history.created_at asc;
end;
$$;

create or replace function public.rim_rin_fail_trigger(p_message_id text, p_claim_token uuid)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  update public.rim_rin_trigger_jobs
     set status = 'failed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id and claim_token = p_claim_token and status = 'processing';
  return found;
end;
$$;

drop function if exists public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid);

create or replace function public.rim_rin_complete_trigger(
  p_message_id text, p_conversation_id uuid, p_bot_user_id uuid, p_answer text,
  p_claim_token uuid, p_actor_user_id uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_status text;
  v_conversation_id uuid;
  v_registered_bot uuid;
  v_claim_token uuid;
  v_lease_expires_at timestamptz;
begin
  if p_message_id is null or p_conversation_id is null or p_bot_user_id is null
     or p_claim_token is null or p_actor_user_id is null
     or p_answer is null or length(btrim(p_answer)) not between 1 and 24000 then
    raise exception 'invalid_rin_trigger_completion' using errcode = '22023';
  end if;

  select status, conversation_id, claim_token, lease_expires_at
    into v_status, v_conversation_id, v_claim_token, v_lease_expires_at
    from public.rim_rin_trigger_jobs where message_id = p_message_id for update;
  if not found or v_status <> 'processing' or v_conversation_id <> p_conversation_id
     or v_claim_token <> p_claim_token or v_lease_expires_at <= clock_timestamp() then
    return false;
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    raise exception 'rin_bot_identity_mismatch' using errcode = '42501';
  end if;

  -- Consent and scope can change while the model is generating. Revalidate at
  -- the commit boundary so a revoked participant cannot receive a late reply.
  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.chat_messages (conversation_id, sender_id, body)
  values (p_conversation_id, p_bot_user_id, btrim(p_answer));

  update public.rim_rin_trigger_jobs
     set status = 'completed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id;
  return true;
end;
$$;

revoke all on function public.rim_rin_issue_worker_token(text,uuid,timestamptz) from public, anon, authenticated;
revoke all on function public.rim_rin_consume_worker_token(text,text) from public, anon, authenticated;
grant execute on function public.rim_rin_issue_worker_token(text,uuid,timestamptz) to service_role;
grant execute on function public.rim_rin_consume_worker_token(text,text) to service_role;
revoke all on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_fail_trigger(text,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_fail_trigger(text,uuid) to service_role;
grant execute on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) to service_role;
),
  user_id uuid not null references auth.users(id) on delete cascade,
  scopes text[] not null default array['prepare_generation','complete_generation'],
  expires_at timestamptz not null,
  uses_remaining smallint not null default 2 check (uses_remaining between 0 and 2),
  created_at timestamptz not null default clock_timestamp(),
  check (scopes <@ array['prepare_generation','complete_generation']::text[])
);
create index if not exists rim_rin_worker_tokens_expiry_idx
  on private.rim_rin_worker_tokens (expires_at);
alter table private.rim_rin_worker_tokens enable row level security;
revoke all on table private.rim_rin_worker_tokens from public, anon, authenticated, service_role;

create or replace function public.rim_rin_issue_worker_token(
  p_token_hash text, p_user_id uuid, p_expires_at timestamptz
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, private
as $
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid, p_claim_token uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare v_claimed text;
begin
  if p_message_id is null or length(p_message_id) not between 1 and 128
     or p_conversation_id is null or p_actor_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_claim' using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.rim_rin_trigger_jobs (
    message_id, conversation_id, actor_user_id, claim_token, status, lease_expires_at, attempts
  ) values (
    p_message_id, p_conversation_id, p_actor_user_id, p_claim_token, 'processing', now() + interval '5 minutes', 1
  )
  on conflict (message_id) do update
     set actor_user_id = excluded.actor_user_id,
         claim_token = excluded.claim_token,
         status = 'processing',
         lease_expires_at = clock_timestamp() + interval '5 minutes',
         attempts = public.rim_rin_trigger_jobs.attempts + 1,
         updated_at = now()
   where public.rim_rin_trigger_jobs.conversation_id = excluded.conversation_id
     and public.rim_rin_trigger_jobs.status <> 'completed'
     and (public.rim_rin_trigger_jobs.status = 'failed'
          or public.rim_rin_trigger_jobs.lease_expires_at <= clock_timestamp())
     and public.rim_rin_trigger_jobs.attempts < 5
  returning message_id into v_claimed;
  return v_claimed is not null;
end;
$$;

create or replace function public.rim_rin_get_trigger_context(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid,
  p_bot_user_id uuid, p_claim_token uuid
) returns table(sender_id uuid, body text, created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_registered_bot uuid;
begin
  if p_message_id is null or p_conversation_id is null or p_actor_user_id is null
     or p_bot_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_context' using errcode = '22023';
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    return;
  end if;

  -- Context is fetched only while the exact claim is current and consent remains valid.
  if not exists (
    select 1
      from public.rim_rin_trigger_jobs j
      join public.chat_messages m on m.id::text = j.message_id
      join public.conversations c on c.id = j.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where j.message_id = p_message_id
       and j.conversation_id = p_conversation_id
       and j.actor_user_id = p_actor_user_id
       and j.claim_token = p_claim_token
       and j.status = 'processing'
       and j.lease_expires_at > clock_timestamp()
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return; end if;

  return query
    select history.sender_id, history.body, history.created_at
      from (
        select m.sender_id, m.body, m.created_at
          from public.chat_messages m
         where m.conversation_id = p_conversation_id
         order by m.created_at desc
         limit 18
      ) history
     order by history.created_at asc;
end;
$$;

create or replace function public.rim_rin_fail_trigger(p_message_id text, p_claim_token uuid)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  update public.rim_rin_trigger_jobs
     set status = 'failed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id and claim_token = p_claim_token and status = 'processing';
  return found;
end;
$$;

drop function if exists public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid);

create or replace function public.rim_rin_complete_trigger(
  p_message_id text, p_conversation_id uuid, p_bot_user_id uuid, p_answer text,
  p_claim_token uuid, p_actor_user_id uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_status text;
  v_conversation_id uuid;
  v_registered_bot uuid;
  v_claim_token uuid;
  v_lease_expires_at timestamptz;
begin
  if p_message_id is null or p_conversation_id is null or p_bot_user_id is null
     or p_claim_token is null or p_actor_user_id is null
     or p_answer is null or length(btrim(p_answer)) not between 1 and 24000 then
    raise exception 'invalid_rin_trigger_completion' using errcode = '22023';
  end if;

  select status, conversation_id, claim_token, lease_expires_at
    into v_status, v_conversation_id, v_claim_token, v_lease_expires_at
    from public.rim_rin_trigger_jobs where message_id = p_message_id for update;
  if not found or v_status <> 'processing' or v_conversation_id <> p_conversation_id
     or v_claim_token <> p_claim_token or v_lease_expires_at <= clock_timestamp() then
    return false;
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    raise exception 'rin_bot_identity_mismatch' using errcode = '42501';
  end if;

  -- Consent and scope can change while the model is generating. Revalidate at
  -- the commit boundary so a revoked participant cannot receive a late reply.
  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.chat_messages (conversation_id, sender_id, body)
  values (p_conversation_id, p_bot_user_id, btrim(p_answer));

  update public.rim_rin_trigger_jobs
     set status = 'completed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id;
  return true;
end;
$$;

revoke all on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_fail_trigger(text,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_fail_trigger(text,uuid) to service_role;
grant execute on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) to service_role;

     or p_user_id is null
     or p_expires_at <= clock_timestamp()
     or p_expires_at > clock_timestamp() + interval '240 seconds' then
    raise exception 'invalid_rin_worker_token_issue' using errcode = '22023';
  end if;
  insert into private.rim_rin_worker_tokens(token_hash, user_id, scopes, expires_at, uses_remaining)
  values (
    p_token_hash, p_user_id,
    array['prepare_generation','complete_generation']::text[],
    p_expires_at, 2
  );
  return true;
end;
$;

create or replace function public.rim_rin_consume_worker_token(
  p_token_hash text, p_scope text
) returns table(user_id uuid)
language plpgsql security definer set search_path = pg_catalog, public, private
as $
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid, p_claim_token uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare v_claimed text;
begin
  if p_message_id is null or length(p_message_id) not between 1 and 128
     or p_conversation_id is null or p_actor_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_claim' using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.rim_rin_trigger_jobs (
    message_id, conversation_id, actor_user_id, claim_token, status, lease_expires_at, attempts
  ) values (
    p_message_id, p_conversation_id, p_actor_user_id, p_claim_token, 'processing', now() + interval '5 minutes', 1
  )
  on conflict (message_id) do update
     set actor_user_id = excluded.actor_user_id,
         claim_token = excluded.claim_token,
         status = 'processing',
         lease_expires_at = clock_timestamp() + interval '5 minutes',
         attempts = public.rim_rin_trigger_jobs.attempts + 1,
         updated_at = now()
   where public.rim_rin_trigger_jobs.conversation_id = excluded.conversation_id
     and public.rim_rin_trigger_jobs.status <> 'completed'
     and (public.rim_rin_trigger_jobs.status = 'failed'
          or public.rim_rin_trigger_jobs.lease_expires_at <= clock_timestamp())
     and public.rim_rin_trigger_jobs.attempts < 5
  returning message_id into v_claimed;
  return v_claimed is not null;
end;
$$;

create or replace function public.rim_rin_get_trigger_context(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid,
  p_bot_user_id uuid, p_claim_token uuid
) returns table(sender_id uuid, body text, created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_registered_bot uuid;
begin
  if p_message_id is null or p_conversation_id is null or p_actor_user_id is null
     or p_bot_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_context' using errcode = '22023';
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    return;
  end if;

  -- Context is fetched only while the exact claim is current and consent remains valid.
  if not exists (
    select 1
      from public.rim_rin_trigger_jobs j
      join public.chat_messages m on m.id::text = j.message_id
      join public.conversations c on c.id = j.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where j.message_id = p_message_id
       and j.conversation_id = p_conversation_id
       and j.actor_user_id = p_actor_user_id
       and j.claim_token = p_claim_token
       and j.status = 'processing'
       and j.lease_expires_at > clock_timestamp()
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return; end if;

  return query
    select history.sender_id, history.body, history.created_at
      from (
        select m.sender_id, m.body, m.created_at
          from public.chat_messages m
         where m.conversation_id = p_conversation_id
         order by m.created_at desc
         limit 18
      ) history
     order by history.created_at asc;
end;
$$;

create or replace function public.rim_rin_fail_trigger(p_message_id text, p_claim_token uuid)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  update public.rim_rin_trigger_jobs
     set status = 'failed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id and claim_token = p_claim_token and status = 'processing';
  return found;
end;
$$;

drop function if exists public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid);

create or replace function public.rim_rin_complete_trigger(
  p_message_id text, p_conversation_id uuid, p_bot_user_id uuid, p_answer text,
  p_claim_token uuid, p_actor_user_id uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_status text;
  v_conversation_id uuid;
  v_registered_bot uuid;
  v_claim_token uuid;
  v_lease_expires_at timestamptz;
begin
  if p_message_id is null or p_conversation_id is null or p_bot_user_id is null
     or p_claim_token is null or p_actor_user_id is null
     or p_answer is null or length(btrim(p_answer)) not between 1 and 24000 then
    raise exception 'invalid_rin_trigger_completion' using errcode = '22023';
  end if;

  select status, conversation_id, claim_token, lease_expires_at
    into v_status, v_conversation_id, v_claim_token, v_lease_expires_at
    from public.rim_rin_trigger_jobs where message_id = p_message_id for update;
  if not found or v_status <> 'processing' or v_conversation_id <> p_conversation_id
     or v_claim_token <> p_claim_token or v_lease_expires_at <= clock_timestamp() then
    return false;
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    raise exception 'rin_bot_identity_mismatch' using errcode = '42501';
  end if;

  -- Consent and scope can change while the model is generating. Revalidate at
  -- the commit boundary so a revoked participant cannot receive a late reply.
  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.chat_messages (conversation_id, sender_id, body)
  values (p_conversation_id, p_bot_user_id, btrim(p_answer));

  update public.rim_rin_trigger_jobs
     set status = 'completed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id;
  return true;
end;
$$;

revoke all on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_fail_trigger(text,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_fail_trigger(text,uuid) to service_role;
grant execute on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) to service_role;

     or p_scope not in ('prepare_generation','complete_generation') then
    return;
  end if;
  return query
    update private.rim_rin_worker_tokens token
       set uses_remaining = token.uses_remaining - 1
     where token.token_hash = p_token_hash
       and p_scope = any(token.scopes)
       and token.expires_at > clock_timestamp()
       and token.uses_remaining > 0
     returning token.user_id;
end;
$;

create or replace function public.rim_rin_claim_trigger(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid, p_claim_token uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare v_claimed text;
begin
  if p_message_id is null or length(p_message_id) not between 1 and 128
     or p_conversation_id is null or p_actor_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_claim' using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.rim_rin_trigger_jobs (
    message_id, conversation_id, actor_user_id, claim_token, status, lease_expires_at, attempts
  ) values (
    p_message_id, p_conversation_id, p_actor_user_id, p_claim_token, 'processing', now() + interval '5 minutes', 1
  )
  on conflict (message_id) do update
     set actor_user_id = excluded.actor_user_id,
         claim_token = excluded.claim_token,
         status = 'processing',
         lease_expires_at = clock_timestamp() + interval '5 minutes',
         attempts = public.rim_rin_trigger_jobs.attempts + 1,
         updated_at = now()
   where public.rim_rin_trigger_jobs.conversation_id = excluded.conversation_id
     and public.rim_rin_trigger_jobs.status <> 'completed'
     and (public.rim_rin_trigger_jobs.status = 'failed'
          or public.rim_rin_trigger_jobs.lease_expires_at <= clock_timestamp())
     and public.rim_rin_trigger_jobs.attempts < 5
  returning message_id into v_claimed;
  return v_claimed is not null;
end;
$$;

create or replace function public.rim_rin_get_trigger_context(
  p_message_id text, p_conversation_id uuid, p_actor_user_id uuid,
  p_bot_user_id uuid, p_claim_token uuid
) returns table(sender_id uuid, body text, created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_registered_bot uuid;
begin
  if p_message_id is null or p_conversation_id is null or p_actor_user_id is null
     or p_bot_user_id is null or p_claim_token is null then
    raise exception 'invalid_rin_trigger_context' using errcode = '22023';
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    return;
  end if;

  -- Context is fetched only while the exact claim is current and consent remains valid.
  if not exists (
    select 1
      from public.rim_rin_trigger_jobs j
      join public.chat_messages m on m.id::text = j.message_id
      join public.conversations c on c.id = j.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where j.message_id = p_message_id
       and j.conversation_id = p_conversation_id
       and j.actor_user_id = p_actor_user_id
       and j.claim_token = p_claim_token
       and j.status = 'processing'
       and j.lease_expires_at > clock_timestamp()
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return; end if;

  return query
    select history.sender_id, history.body, history.created_at
      from (
        select m.sender_id, m.body, m.created_at
          from public.chat_messages m
         where m.conversation_id = p_conversation_id
         order by m.created_at desc
         limit 18
      ) history
     order by history.created_at asc;
end;
$$;

create or replace function public.rim_rin_fail_trigger(p_message_id text, p_claim_token uuid)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  update public.rim_rin_trigger_jobs
     set status = 'failed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id and claim_token = p_claim_token and status = 'processing';
  return found;
end;
$$;

drop function if exists public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid);

create or replace function public.rim_rin_complete_trigger(
  p_message_id text, p_conversation_id uuid, p_bot_user_id uuid, p_answer text,
  p_claim_token uuid, p_actor_user_id uuid
) returns boolean
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_status text;
  v_conversation_id uuid;
  v_registered_bot uuid;
  v_claim_token uuid;
  v_lease_expires_at timestamptz;
begin
  if p_message_id is null or p_conversation_id is null or p_bot_user_id is null
     or p_claim_token is null or p_actor_user_id is null
     or p_answer is null or length(btrim(p_answer)) not between 1 and 24000 then
    raise exception 'invalid_rin_trigger_completion' using errcode = '22023';
  end if;

  select status, conversation_id, claim_token, lease_expires_at
    into v_status, v_conversation_id, v_claim_token, v_lease_expires_at
    from public.rim_rin_trigger_jobs where message_id = p_message_id for update;
  if not found or v_status <> 'processing' or v_conversation_id <> p_conversation_id
     or v_claim_token <> p_claim_token or v_lease_expires_at <= clock_timestamp() then
    return false;
  end if;

  select bot_user_id into v_registered_bot
    from public.rim_rin_bot_registry where id = true and is_active = true;
  if v_registered_bot is null or v_registered_bot <> p_bot_user_id then
    raise exception 'rin_bot_identity_mismatch' using errcode = '42501';
  end if;

  -- Consent and scope can change while the model is generating. Revalidate at
  -- the commit boundary so a revoked participant cannot receive a late reply.
  if not exists (
    select 1
      from public.chat_messages m
      join public.conversations c on c.id = m.conversation_id
      join public.conversation_members cm on cm.conversation_id = c.id
     where m.id::text = p_message_id
       and m.conversation_id = p_conversation_id
       and m.sender_id is distinct from p_bot_user_id
       and cm.user_id = p_actor_user_id
       and coalesce(c.is_secret, false) = false
       and c.e2e_mode = 'off'
       and (
         exists (
           select 1 from public.rim_rin_installs i
            where i.user_id = p_actor_user_id
              and i.conversation_id = c.id
              and i.state = 'active'
         )
         or not exists (
           select 1
             from public.conversation_members participant
            where participant.conversation_id = c.id
              and participant.user_id is distinct from (
                select bot_user_id from public.rim_rin_bot_registry where id = true
              )
              and not exists (
                select 1 from public.rim_rin_chat_consents consent
                 where consent.conversation_id = c.id
                   and consent.user_id = participant.user_id
                   and consent.read_enabled is true
                   and consent.write_enabled is true
                   and consent.trigger_enabled is true
              )
         )
       )
  ) then return false; end if;

  insert into public.chat_messages (conversation_id, sender_id, body)
  values (p_conversation_id, p_bot_user_id, btrim(p_answer));

  update public.rim_rin_trigger_jobs
     set status = 'completed', lease_expires_at = clock_timestamp(), updated_at = now()
   where message_id = p_message_id;
  return true;
end;
$$;

revoke all on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_fail_trigger(text,uuid) from public, anon, authenticated;
revoke all on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.rim_rin_claim_trigger(text,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_fail_trigger(text,uuid) to service_role;
grant execute on function public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid) to service_role;
