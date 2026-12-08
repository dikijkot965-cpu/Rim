-- RIN trigger runtime and short-lived internal worker capabilities.
-- All message-body reads happen inside guarded SECURITY DEFINER RPCs, after consent checks.
create table if not exists public.rim_rin_worker_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  allowed_actions text[] not null default array['prepare_generation','complete_generation']::text[],
  remaining_uses smallint not null default 2 check (remaining_uses between 0 and 2),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists rim_rin_worker_tokens_expiry_idx
  on public.rim_rin_worker_tokens(expires_at);

create table if not exists public.rim_rin_trigger_jobs (
  message_id uuid primary key references public.chat_messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  claim_token uuid not null,
  status text not null check (status in ('processing','done','failed')),
  lease_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_rin_trigger_jobs_expiry_idx
  on public.rim_rin_trigger_jobs(status, lease_expires_at);

alter table public.rim_rin_worker_tokens enable row level security;
alter table public.rim_rin_trigger_jobs enable row level security;
revoke all on public.rim_rin_worker_tokens, public.rim_rin_trigger_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.rim_rin_worker_tokens, public.rim_rin_trigger_jobs to service_role;

create or replace function public.rim_rin_issue_worker_token(
  p_token_hash text,
  p_user_id uuid,
  p_ttl_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_user_id is null or p_ttl_seconds is null
     or p_ttl_seconds < 30 or p_ttl_seconds > 600 then
    raise exception 'invalid_rin_worker_token_request' using errcode='22023';
  end if;
  delete from public.rim_rin_worker_tokens where expires_at <= now();
  insert into public.rim_rin_worker_tokens(token_hash,user_id,allowed_actions,remaining_uses,expires_at)
  values(p_token_hash,p_user_id,array['prepare_generation','complete_generation']::text[],2,now()+make_interval(secs=>p_ttl_seconds));
  return true;
end;
$$;

create or replace function public.rim_rin_consume_worker_token(
  p_token_hash text,
  p_scope text
) returns table(user_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_scope not in ('prepare_generation','complete_generation') then
    return;
  end if;
  return query
    update public.rim_rin_worker_tokens t
       set remaining_uses = t.remaining_uses - 1
     where t.token_hash = p_token_hash
       and t.expires_at > now()
       and t.remaining_uses > 0
       and p_scope = any(t.allowed_actions)
    returning t.user_id;
end;
$$;

-- This helper is the single source of truth for conversation-level access.
-- The personal RIN direct chat is allowed because the user deliberately opens it;
-- all other chats require every non-RIN participant to grant all three permissions.
create or replace function public.rim_rin_trigger_access_allowed(
  p_conversation_id uuid,
  p_actor_user_id uuid,
  p_bot_user_id uuid
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_conversation public.conversations%rowtype;
  v_direct boolean := false;
  v_member_count integer := 0;
  v_consented_count integer := 0;
  v_expected_direct_key text;
begin
  if p_conversation_id is null or p_actor_user_id is null or p_bot_user_id is null then
    return false;
  end if;
  select * into v_conversation
    from public.conversations
   where id = p_conversation_id;
  if not found or v_conversation.is_secret is true or v_conversation.e2e_mode <> 'off'
     or v_conversation.type not in ('direct','group') then
    return false;
  end if;
  if not exists (
    select 1 from public.conversation_members
     where conversation_id=p_conversation_id and user_id=p_actor_user_id
  ) or not exists (
    select 1 from public.conversation_members
     where conversation_id=p_conversation_id and user_id=p_bot_user_id
  ) then
    return false;
  end if;
  if not exists (
    select 1 from public.rim_rin_bot_registry
     where id=true and bot_user_id=p_bot_user_id and is_active=true
  ) then
    return false;
  end if;

  v_expected_direct_key := least(p_actor_user_id::text,p_bot_user_id::text)
                           || '_' || greatest(p_actor_user_id::text,p_bot_user_id::text);
  select exists (
    select 1
      from public.rim_rin_installs i
     where i.user_id=p_actor_user_id
       and i.conversation_id=p_conversation_id
       and i.state='active'
       and v_conversation.type='direct'
       and v_conversation.direct_key=v_expected_direct_key
  ) into v_direct;
  if v_direct then
    return true;
  end if;

  select count(*) into v_member_count
    from public.conversation_members m
   where m.conversation_id=p_conversation_id
     and m.user_id <> p_bot_user_id;
  if v_member_count = 0 then return false; end if;

  select count(*) into v_consented_count
    from public.conversation_members m
    join public.rim_rin_chat_consents c
      on c.conversation_id=m.conversation_id and c.user_id=m.user_id
   where m.conversation_id=p_conversation_id
     and m.user_id <> p_bot_user_id
     and c.read_enabled is true
     and c.write_enabled is true
     and c.trigger_enabled is true;
  return v_member_count = v_consented_count;
end;
$$;

create or replace function public.rim_rin_claim_trigger(
  p_message_id uuid,
  p_conversation_id uuid,
  p_actor_user_id uuid,
  p_claim_token uuid
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_bot_user_id uuid;
  v_sender_id uuid;
  v_claimed uuid;
begin
  if p_message_id is null or p_conversation_id is null
     or p_actor_user_id is null or p_claim_token is null then
    return false;
  end if;
  select bot_user_id into v_bot_user_id
    from public.rim_rin_bot_registry where id=true and is_active=true;
  if v_bot_user_id is null or not public.rim_rin_trigger_access_allowed(
    p_conversation_id,p_actor_user_id,v_bot_user_id
  ) then
    return false;
  end if;
  -- Read metadata only at claim time; message body is not selected before consent.
  select sender_id into v_sender_id
    from public.chat_messages
   where id=p_message_id and conversation_id=p_conversation_id
     and encryption_version is null and encrypted_payload is null;
  if not found or v_sender_id=v_bot_user_id then return false; end if;

  insert into public.rim_rin_trigger_jobs(
    message_id,conversation_id,actor_user_id,claim_token,status,lease_expires_at,updated_at
  ) values (
    p_message_id,p_conversation_id,p_actor_user_id,p_claim_token,'processing',now()+interval '3 minutes',now()
  )
  on conflict(message_id) do update
     set conversation_id=excluded.conversation_id,
         actor_user_id=excluded.actor_user_id,
         claim_token=excluded.claim_token,
         status='processing',
         lease_expires_at=excluded.lease_expires_at,
         updated_at=now()
   where public.rim_rin_trigger_jobs.status <> 'done'
     and (public.rim_rin_trigger_jobs.status <> 'processing'
          or public.rim_rin_trigger_jobs.lease_expires_at <= now())
  returning message_id into v_claimed;
  return v_claimed is not null;
end;
$$;

create or replace function public.rim_rin_get_trigger_context(
  p_message_id uuid,
  p_conversation_id uuid,
  p_actor_user_id uuid,
  p_bot_user_id uuid,
  p_claim_token uuid
) returns table(sender_id uuid, body text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_target_created_at timestamptz;
  v_sender_id uuid;
begin
  if not public.rim_rin_trigger_access_allowed(p_conversation_id,p_actor_user_id,p_bot_user_id)
     or not exists (
       select 1 from public.rim_rin_trigger_jobs j
        where j.message_id=p_message_id
          and j.conversation_id=p_conversation_id
          and j.actor_user_id=p_actor_user_id
          and j.claim_token=p_claim_token
          and j.status='processing'
          and j.lease_expires_at > now()
     ) then
    return;
  end if;
  select m.created_at,m.sender_id into v_target_created_at,v_sender_id
    from public.chat_messages m
   where m.id=p_message_id and m.conversation_id=p_conversation_id
     and m.encryption_version is null and m.encrypted_payload is null;
  if not found or v_sender_id=p_bot_user_id then return; end if;

  return query
    with recent as (
      select m.sender_id,m.body,m.created_at,m.id
        from public.chat_messages m
       where m.conversation_id=p_conversation_id
         and m.created_at <= v_target_created_at
         and m.encryption_version is null
         and m.encrypted_payload is null
       order by m.created_at desc,m.id desc
       limit 20
    )
    select recent.sender_id,left(recent.body,6000)
      from recent
     order by recent.created_at asc,recent.id asc;
end;
$$;

create or replace function public.rim_rin_complete_trigger(
  p_message_id uuid,
  p_conversation_id uuid,
  p_bot_user_id uuid,
  p_answer text,
  p_claim_token uuid,
  p_actor_user_id uuid
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_sender_id uuid;
begin
  if p_answer is null or length(btrim(p_answer))=0 or length(p_answer)>24000
     or not public.rim_rin_trigger_access_allowed(p_conversation_id,p_actor_user_id,p_bot_user_id)
     or not exists (
       select 1 from public.rim_rin_trigger_jobs j
        where j.message_id=p_message_id
          and j.conversation_id=p_conversation_id
          and j.actor_user_id=p_actor_user_id
          and j.claim_token=p_claim_token
          and j.status='processing'
          and j.lease_expires_at > now()
     ) then
    return false;
  end if;
  select sender_id into v_sender_id
    from public.chat_messages
   where id=p_message_id and conversation_id=p_conversation_id
     and encryption_version is null and encrypted_payload is null;
  if not found or v_sender_id=p_bot_user_id then return false; end if;
  insert into public.chat_messages(conversation_id,sender_id,body)
  values(p_conversation_id,p_bot_user_id,btrim(p_answer));
  update public.conversations set last_message_at=now() where id=p_conversation_id;
  update public.rim_rin_trigger_jobs
     set status='done',updated_at=now(),lease_expires_at=now()
   where message_id=p_message_id and claim_token=p_claim_token and status='processing';
  return found;
end;
$$;

create or replace function public.rim_rin_fail_trigger(
  p_message_id uuid,
  p_claim_token uuid
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.rim_rin_trigger_jobs
     set status='failed',updated_at=now(),lease_expires_at=now()
   where message_id=p_message_id and claim_token=p_claim_token and status='processing';
  return found;
end;
$$;

revoke all on function public.rim_rin_issue_worker_token(text,uuid,integer) from public,anon,authenticated;
revoke all on function public.rim_rin_consume_worker_token(text,text) from public,anon,authenticated;
revoke all on function public.rim_rin_trigger_access_allowed(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.rim_rin_claim_trigger(uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.rim_rin_get_trigger_context(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.rim_rin_complete_trigger(uuid,uuid,uuid,text,uuid,uuid) from public,anon,authenticated;
revoke all on function public.rim_rin_fail_trigger(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rim_rin_issue_worker_token(text,uuid,integer) to service_role;
grant execute on function public.rim_rin_consume_worker_token(text,text) to service_role;
grant execute on function public.rim_rin_trigger_access_allowed(uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_claim_trigger(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_get_trigger_context(uuid,uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.rim_rin_complete_trigger(uuid,uuid,uuid,text,uuid,uuid) to service_role;
grant execute on function public.rim_rin_fail_trigger(uuid,uuid) to service_role;
