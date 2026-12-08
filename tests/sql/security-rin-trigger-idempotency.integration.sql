\set ON_ERROR_STOP on

-- Isolated PostgreSQL 17 fixture for RIN trigger claims, consent revocation,
-- lease expiry, fencing-token ownership, and least-privilege grants.
do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end
$roles$;

create schema if not exists auth;
create schema if not exists private;
create table auth.users (id uuid primary key);

create table public.conversations (
  id uuid primary key,
  type text not null default 'group',
  direct_key text,
  is_secret boolean not null default false,
  e2e_mode text not null default 'off'
);
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id),
  sender_id uuid not null,
  body text not null default '',
  created_at timestamptz not null default now()
);
create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id),
  user_id uuid not null,
  primary key (conversation_id, user_id)
);
create table public.rim_rin_installs (
  user_id uuid not null,
  conversation_id uuid not null,
  state text not null
);
create table public.rim_rin_bot_registry (
  id boolean primary key default true check (id),
  bot_user_id uuid not null,
  is_active boolean not null default true
);
create table public.rim_rin_chat_consents (
  conversation_id uuid not null,
  user_id uuid not null,
  read_enabled boolean not null default false,
  write_enabled boolean not null default false,
  trigger_enabled boolean not null default false,
  primary key (conversation_id, user_id)
);

insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');

insert into public.conversations(id, type, direct_key, is_secret, e2e_mode) values
  ('10000000-0000-4000-8000-000000000001', 'group', null, false, 'off'),
  ('10000000-0000-4000-8000-000000000002', 'direct', '00000000-0000-4000-8000-000000000001_00000000-0000-4000-8000-000000000003', false, 'off'),
  ('10000000-0000-4000-8000-000000000003', 'direct', null, false, 'required'),
  ('10000000-0000-4000-8000-000000000004', 'direct', '00000000-0000-4000-8000-000000000001_00000000-0000-4000-8000-000000000002', false, 'off');

insert into public.conversation_members(conversation_id, user_id) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000003');

insert into public.rim_rin_installs(user_id, conversation_id, state)
values ('00000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'active');

insert into public.rim_rin_bot_registry(id, bot_user_id, is_active)
values (true, '00000000-0000-4000-8000-000000000003', true);

insert into public.rim_rin_chat_consents(conversation_id, user_id, read_enabled, write_enabled, trigger_enabled) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', true, true, true),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', true, true, false);

insert into public.chat_messages(id, conversation_id, sender_id, body) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'РИН, ответь'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'РИН, второй вопрос'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Привет, РИН'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Нельзя отвечать в E2E'),
  -- A different direct conversation between two users must not inherit the RIN install.
  ('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'Привет, другой пользователь');

\echo 'Apply staged RIN trigger idempotency migration'
\i supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql

do $worker_tokens$
declare
  issued boolean;
  consumed_user uuid;
  remaining integer;
begin
  issued := public.rim_rin_issue_worker_token(
    repeat('a', 64),
    '00000000-0000-4000-8000-000000000001',
    60
  );
  if not issued then raise exception 'worker token was not issued'; end if;

  select user_id into consumed_user
    from public.rim_rin_consume_worker_token(repeat('a', 64), 'prepare_generation');
  if consumed_user <> '00000000-0000-4000-8000-000000000001' then
    raise exception 'prepare scope did not resolve the bound actor';
  end if;

  select user_id into consumed_user
    from public.rim_rin_consume_worker_token(repeat('a', 64), 'complete_generation');
  if consumed_user <> '00000000-0000-4000-8000-000000000001' then
    raise exception 'complete scope did not resolve the bound actor';
  end if;

  select count(*) into remaining
    from public.rim_rin_consume_worker_token(repeat('a', 64), 'complete_generation');
  if remaining <> 0 then raise exception 'worker token was reusable beyond its two scoped calls'; end if;

  begin
    perform public.rim_rin_issue_worker_token(
      repeat('c', 64),
      '00000000-0000-4000-8000-000000000001',
      241
    );
    raise exception 'worker token TTL above four minutes was accepted';
  exception when invalid_parameter_value then
    null;
  end;

  issued := public.rim_rin_issue_worker_token(
    repeat('b', 64),
    '00000000-0000-4000-8000-000000000001',
    60
  );
  update private.rim_rin_worker_tokens
     set expires_at = clock_timestamp() - interval '1 second'
   where token_hash = repeat('b', 64);
  select count(*) into remaining
    from public.rim_rin_consume_worker_token(repeat('b', 64), 'prepare_generation');
  if remaining <> 0 then raise exception 'expired worker token was accepted'; end if;

  select count(*) into remaining
    from public.rim_rin_consume_worker_token(repeat('a', 64), 'profile');
  if remaining <> 0 then raise exception 'unsupported scope was accepted'; end if;
end
$worker_tokens$;

do $authorization$
declare
  allowed boolean;
  completed boolean;
begin
  -- An install in a different direct conversation must not bypass unanimous
  -- consent in this shared conversation.
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001'
  );
  if allowed then raise exception 'shared chat bypassed missing participant consent'; end if;

  -- A malformed active-install row pointing directly at a group must not bypass
  -- unanimous consent, even though only service_role can write this table.
  update public.rim_rin_installs
     set conversation_id = '10000000-0000-4000-8000-000000000001'
   where user_id = '00000000-0000-4000-8000-000000000001';
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000009'
  );
  if allowed then raise exception 'malformed group install bypassed unanimous consent'; end if;

  -- A different direct chat (not the registered RIN bot DM) is not an install.
  update public.rim_rin_installs
     set conversation_id = '10000000-0000-4000-8000-000000000004'
   where user_id = '00000000-0000-4000-8000-000000000001';
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000006',
    '10000000-0000-4000-8000-000000000004',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000010'
  );
  if allowed then raise exception 'unrelated direct chat inherited the RIN install'; end if;

  -- Context and completion independently reject a forged group install row.
  update public.rim_rin_installs
     set conversation_id = '10000000-0000-4000-8000-000000000001'
   where user_id = '00000000-0000-4000-8000-000000000001';
  insert into public.rim_rin_trigger_jobs(message_id,conversation_id,actor_user_id,claim_token,status,lease_expires_at)
  values ('20000000-0000-4000-8000-000000000001',
          '10000000-0000-4000-8000-000000000001',
          '00000000-0000-4000-8000-000000000001',
          '30000000-0000-4000-8000-000000000011',
          'processing',clock_timestamp()+interval '5 minutes');
  if (select count(*) from public.rim_rin_get_trigger_context(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    '30000000-0000-4000-8000-000000000011'
  )) <> 0 then raise exception 'forged group install exposed trigger context'; end if;
  completed := public.rim_rin_complete_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    'Forged group install answer must not be inserted',
    '30000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000001'
  );
  if completed then raise exception 'forged group install completed a RIN response'; end if;
  delete from public.rim_rin_trigger_jobs where message_id = '20000000-0000-4000-8000-000000000001';

  -- Restore the real direct RIN conversation for the remaining positive test.
  update public.rim_rin_installs
     set conversation_id = '10000000-0000-4000-8000-000000000002'
   where user_id = '00000000-0000-4000-8000-000000000001';

  update public.rim_rin_chat_consents
     set trigger_enabled = true
   where conversation_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000002';

  -- Even unanimous consent is insufficient after the bot has been removed.
  delete from public.conversation_members
   where conversation_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000003';
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000012'
  );
  if allowed then raise exception 'RIN claimed a shared chat after bot membership was removed'; end if;
  insert into public.conversation_members(conversation_id,user_id)
  values ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003');

  -- A disabled bot cannot claim even when every member consented and the bot remains a member.
  update public.rim_rin_bot_registry set is_active = false where id = true;
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000014'
  );
  if allowed then raise exception 'inactive RIN bot claimed a shared message'; end if;
  update public.rim_rin_bot_registry set is_active = true where id = true;

  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000002'
  );
  if not allowed then raise exception 'fully consented shared chat was not claimed'; end if;
  if (select count(*) from public.rim_rin_get_trigger_context(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    '30000000-0000-4000-8000-000000000002'
  )) = 0 then raise exception 'consented context was not returned to the current claim'; end if;

  -- Revoke a participant while generation is in flight. Completion must fail.
  update public.rim_rin_chat_consents
     set trigger_enabled = false
   where conversation_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000002';

  if (select count(*) from public.rim_rin_get_trigger_context(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    '30000000-0000-4000-8000-000000000002'
  )) <> 0 then raise exception 'context was exposed after consent revocation'; end if;

  completed := public.rim_rin_complete_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    'Late answer must not be inserted',
    '30000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001'
  );
  if completed then raise exception 'completion succeeded after consent revocation'; end if;
  if exists (select 1 from public.chat_messages where body = 'Late answer must not be inserted') then
    raise exception 'late answer was inserted after consent revocation';
  end if;

  if not public.rim_rin_fail_trigger(
    '20000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000002'
  ) then raise exception 'owned claim could not be released after consent revocation'; end if;

  -- Re-enable consent and prove lease expiry invalidates the old token even
  -- before a replacement claimant arrives.
  update public.rim_rin_chat_consents
     set trigger_enabled = true
   where conversation_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000002';

  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000003'
  );
  if not allowed then raise exception 'retry claim after failed attempt was rejected'; end if;

  update public.rim_rin_trigger_jobs
     set lease_expires_at = now() - interval '1 second'
   where message_id = '20000000-0000-4000-8000-000000000001';

  completed := public.rim_rin_complete_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    'Expired lease answer must not be inserted',
    '30000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000001'
  );
  if completed then raise exception 'expired lease completed without a replacement claimant'; end if;

  -- A newer claimant gets a new fencing token; the old token cannot complete
  -- or release the replacement claim.
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000004'
  );
  if not allowed then raise exception 'expired lease was not reclaimable'; end if;

  completed := public.rim_rin_complete_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    'Stale worker answer must not be inserted',
    '30000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000001'
  );
  if completed then raise exception 'stale fencing token completed a reclaimed job'; end if;

  if public.rim_rin_fail_trigger(
    '20000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000003'
  ) then raise exception 'stale fencing token released a newer claim'; end if;

  completed := public.rim_rin_complete_trigger(
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000003',
    'Exactly one final answer',
    '30000000-0000-4000-8000-000000000004',
    '00000000-0000-4000-8000-000000000001'
  );
  if not completed then raise exception 'current fencing token could not complete'; end if;

  if (select count(*) from public.chat_messages where conversation_id = '10000000-0000-4000-8000-000000000001' and sender_id = '00000000-0000-4000-8000-000000000003') <> 1 then
    raise exception 'expected exactly one final RIN response';
  end if;

  -- Removing the bot from the installed direct chat must disable the install.
  delete from public.conversation_members
   where conversation_id = '10000000-0000-4000-8000-000000000002'
     and user_id = '00000000-0000-4000-8000-000000000003';
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000013'
  );
  if allowed then raise exception 'RIN direct install remained active after bot removal'; end if;
  insert into public.conversation_members(conversation_id,user_id)
  values ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003');

  -- The actor's own installed RIN direct chat does not require shared-chat
  -- participant consent.
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000005'
  );
  if not allowed then raise exception 'actor install did not authorize own RIN direct chat'; end if;

  completed := public.rim_rin_complete_trigger(
    '20000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000003',
    'Direct RIN answer',
    '30000000-0000-4000-8000-000000000005',
    '00000000-0000-4000-8000-000000000001'
  );
  if not completed then raise exception 'own RIN direct chat completion failed'; end if;

  -- Secret/E2E scopes are rejected before any claim is created.
  allowed := public.rim_rin_claim_trigger(
    '20000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000006'
  );
  if allowed then raise exception 'E2E scope accepted a RIN trigger claim'; end if;
end
$authorization$;

-- Exercise two independent PostgreSQL sessions claiming the same source
-- message concurrently. Exactly one claim must win the unique-key race.
create extension if not exists dblink;
insert into public.chat_messages(id, conversation_id, sender_id, body)
values (
  '20000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'РИН, одновременный вызов'
);

do $concurrency$
declare
  query_text text;
  first_result boolean;
  second_result boolean;
begin
  perform dblink_connect('rin_claim_a', 'dbname=' || current_database());
  perform dblink_connect('rin_claim_b', 'dbname=' || current_database());

  query_text := format(
    'select public.rim_rin_claim_trigger(%L,%L::uuid,%L::uuid,%L::uuid)',
    '20000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000007'
  );
  if dblink_send_query('rin_claim_a', query_text) <> 1 then
    raise exception 'first concurrent claim query was not dispatched';
  end if;

  query_text := format(
    'select public.rim_rin_claim_trigger(%L,%L::uuid,%L::uuid,%L::uuid)',
    '20000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000008'
  );
  if dblink_send_query('rin_claim_b', query_text) <> 1 then
    raise exception 'second concurrent claim query was not dispatched';
  end if;

  select allowed into first_result
    from dblink_get_result('rin_claim_a') as result(allowed boolean);
  perform * from dblink_get_result('rin_claim_a') as result(allowed boolean);

  select allowed into second_result
    from dblink_get_result('rin_claim_b') as result(allowed boolean);
  perform * from dblink_get_result('rin_claim_b') as result(allowed boolean);

  if first_result is not distinct from second_result then
    raise exception 'concurrent claims did not produce exactly one winner: %, %', first_result, second_result;
  end if;

  if (select count(*) from public.rim_rin_trigger_jobs
      where message_id = '20000000-0000-4000-8000-000000000005'
        and status = 'processing') <> 1 then
    raise exception 'concurrent claim did not leave exactly one processing job';
  end if;

  perform dblink_disconnect('rin_claim_a');
  perform dblink_disconnect('rin_claim_b');
end
$concurrency$;

do $grants$
begin
  if has_table_privilege('authenticated', 'private.rim_rin_worker_tokens', 'SELECT')
     or has_table_privilege('service_role', 'private.rim_rin_worker_tokens', 'SELECT') then
    raise exception 'RIN worker token table has direct role grants';
  end if;
  if not has_function_privilege('service_role', 'public.rim_rin_issue_worker_token(text,uuid,integer)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.rim_rin_consume_worker_token(text,text)', 'EXECUTE') then
    raise exception 'service_role is missing scoped token RPC grants';
  end if;
  if has_function_privilege('authenticated', 'public.rim_rin_issue_worker_token(text,uuid,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.rim_rin_consume_worker_token(text,text)', 'EXECUTE') then
    raise exception 'authenticated role can issue or consume worker tokens';
  end if;
  if has_table_privilege('authenticated', 'public.rim_rin_trigger_jobs', 'SELECT') then
    raise exception 'authenticated role can read trigger job ledger';
  end if;
  if has_function_privilege('authenticated', 'public.rim_rin_claim_trigger(text,uuid,uuid,uuid)', 'EXECUTE') then
    raise exception 'authenticated role can execute claim RPC';
  end if;
  if not has_function_privilege('service_role', 'public.rim_rin_claim_trigger(text,uuid,uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.rim_rin_get_trigger_context(text,uuid,uuid,uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.rim_rin_complete_trigger(text,uuid,uuid,text,uuid,uuid)', 'EXECUTE') then
    raise exception 'service_role is missing required trigger RPC grants';
  end if;
end
$grants$;

\echo 'RIN trigger idempotency integration checks passed'
