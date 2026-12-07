\set ON_ERROR_STOP on

create schema auth;
create schema private;

create role anon nologin;
create role authenticated nologin;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create table public.channels (
  id uuid primary key,
  owner_id uuid not null,
  is_public boolean not null default false,
  e2e_mode text not null default 'off'
);

create table public.channel_members (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('subscriber', 'editor', 'admin')),
  primary key (channel_id, user_id)
);

create table public.conversations (
  id uuid primary key,
  type text not null,
  is_private boolean not null,
  is_secret boolean not null default false,
  created_by uuid,
  e2e_mode text not null default 'off',
  e2e_epoch bigint not null default 0,
  e2e_protocol text
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'member',
  primary key (conversation_id, user_id)
);

create table public.chat_messages (
  id uuid primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null,
  body text not null default '',
  encryption_version smallint,
  encrypted_payload jsonb
);

create table public.rim_e2e_relay_devices (
  user_id uuid not null,
  status text not null,
  enabled boolean not null default true,
  registered boolean not null default true,
  protocol_profile text not null
);

create table public.rim_e2e_relay_envelopes (
  id bigint generated always as identity primary key,
  sender_user_id uuid not null,
  target_user_id uuid not null,
  expires_at timestamptz not null default (now() + interval '1 day'),
  delivered_at timestamptz
);

create table public.rim_e2e_relay_prekey_fetch_limits (
  id bigint generated always as identity primary key,
  requester_user_id uuid not null,
  target_user_id uuid not null
);

-- Minimal isolated table contracts needed to compile and execute the staged
-- NULL-validation RPC replacements below.
create table auth.users (id uuid primary key);
create table public.profiles (id uuid primary key);
create table public.app_user_roles (
  user_id uuid primary key,
  role text not null,
  permissions jsonb not null default '{}'::jsonb
);
create table public.friend_requests (
  id uuid primary key,
  sender_id uuid not null,
  receiver_id uuid not null,
  status text not null,
  updated_at timestamptz
);
create table public.user_friends (user_id uuid not null, friend_id uuid not null);
create table public.channel_member_moderation (
  channel_id uuid not null,
  user_id uuid not null,
  action text not null,
  reason text,
  expires_at timestamptz,
  created_by uuid,
  created_at timestamptz default now(),
  updated_at timestamptz
);
create table public.channel_invite_links (
  id uuid primary key,
  channel_id uuid not null,
  invite_code text not null,
  revoked boolean not null default false,
  expires_at timestamptz,
  max_uses integer,
  uses_count integer not null default 0
);
create table public.rim_bots (
  id uuid primary key,
  owner_id uuid not null,
  is_active boolean not null default true
);
create table public.rim_bot_runtime_state (
  bot_id uuid primary key,
  owner_id uuid not null,
  desired_state text not null,
  actual_state text not null,
  updated_at timestamptz
);

\echo 'Applying production direct-invitation RPC contract'
\i supabase/migrations/20261128133411_rim_iteration_185_direct_e2e_invitation_and_peer_identity.sql

\echo 'Applying staged secret direct invitation consent guards'
\i supabase/archive/unapplied/20261207010000_rim_e2e_direct_invitation_consent_guard.sql

create trigger rim_e2e_relay_envelopes_scope_guard
before insert on public.rim_e2e_relay_envelopes
for each row execute function public.rim_e2e_assert_shared_scope_membership();
create trigger rim_e2e_relay_prekey_scope_guard
before insert on public.rim_e2e_relay_prekey_fetch_limits
for each row execute function public.rim_e2e_assert_shared_scope_membership();

do $invitation_rpc_privileges$
begin
  if has_function_privilege('authenticated', 'public.rim_e2e_users_share_scope(uuid,uuid)', 'EXECUTE') then
    raise exception 'internal scope-sharing helper was exposed to authenticated';
  end if;
  if has_function_privilege('authenticated', 'public.rim_e2e_assert_shared_scope_membership()', 'EXECUTE') then
    raise exception 'relay trigger function was exposed to authenticated';
  end if;
  if not has_function_privilege('authenticated', 'public.rim_e2e_get_scope_device_readiness(text,uuid)', 'EXECUTE') then
    raise exception 'authenticated cannot query accepted E2E device readiness';
  end if;
end
$invitation_rpc_privileges$;

-- Direct secret invitation consent: no message, prekey, envelope, or device
-- readiness is permitted before the recipient records acceptance.
insert into auth.users(id) values
('21000000-0000-4000-8000-000000000001'),
('21000000-0000-4000-8000-000000000002'),
('21000000-0000-4000-8000-000000000003'),
('21000000-0000-4000-8000-000000000004'),
('21000000-0000-4000-8000-000000000005'),
('21000000-0000-4000-8000-000000000006'),
('21000000-0000-4000-8000-000000000007'),
('21000000-0000-4000-8000-000000000008'),
('21000000-0000-4000-8000-000000000009'),
('21000000-0000-4000-8000-000000000010');

insert into public.conversations(id,type,is_private,is_secret,created_by,e2e_mode,e2e_epoch,e2e_protocol)
values
('31000000-0000-4000-8000-000000000001','direct',true,true,'21000000-0000-4000-8000-000000000001','required',1,'OPEN-E2EE-SP1'),
('31000000-0000-4000-8000-000000000002','direct',true,true,'21000000-0000-4000-8000-000000000003','required',1,'OPEN-E2EE-SP1'),
('31000000-0000-4000-8000-000000000003','direct',true,true,'21000000-0000-4000-8000-000000000005','required',1,'OPEN-E2EE-SP1'),
('31000000-0000-4000-8000-000000000004','direct',true,true,'21000000-0000-4000-8000-000000000007','pending',1,'OPEN-E2EE-SP1'),
('31000000-0000-4000-8000-000000000005','direct',true,true,'21000000-0000-4000-8000-000000000007','off',1,'OPEN-E2EE-SP1'),
('31000000-0000-4000-8000-000000000006','direct',true,true,'21000000-0000-4000-8000-000000000009','required',1,'OPEN-E2EE-SP1');

insert into public.conversations(id,type,is_private,is_secret,created_by,e2e_mode,e2e_epoch,e2e_protocol)
values ('31000000-0000-4000-8000-000000000007','direct',true,true,'21000000-0000-4000-8000-000000000001','required',1,'OPEN-E2EE-SP1');

insert into public.conversation_members(conversation_id,user_id,role) values
('31000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','member'),
('31000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000002','member'),
('31000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000003','member'),
('31000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000004','member'),
('31000000-0000-4000-8000-000000000003','21000000-0000-4000-8000-000000000005','member'),
('31000000-0000-4000-8000-000000000003','21000000-0000-4000-8000-000000000006','member'),
('31000000-0000-4000-8000-000000000004','21000000-0000-4000-8000-000000000007','member'),
('31000000-0000-4000-8000-000000000004','21000000-0000-4000-8000-000000000008','member'),
('31000000-0000-4000-8000-000000000005','21000000-0000-4000-8000-000000000007','member'),
('31000000-0000-4000-8000-000000000005','21000000-0000-4000-8000-000000000008','member'),
('31000000-0000-4000-8000-000000000006','21000000-0000-4000-8000-000000000009','member'),
('31000000-0000-4000-8000-000000000006','21000000-0000-4000-8000-000000000010','member'),
('31000000-0000-4000-8000-000000000007','21000000-0000-4000-8000-000000000002','member'),
('31000000-0000-4000-8000-000000000007','21000000-0000-4000-8000-000000000003','member');

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000002',false);

do $pending_invitation$
declare
  v_message text;
  v_status jsonb;
begin
  perform set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000001',false);
  v_status := public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000001');
  if v_status->>'can_cancel' <> 'true'
     or v_status->>'can_decline' <> 'false'
     or v_status->>'can_accept' <> 'false' then
    raise exception 'creator invitation capabilities are incorrect';
  end if;

  perform set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000002',false);
  v_status := public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000001');
  if v_status->>'can_accept' <> 'true'
     or v_status->>'can_decline' <> 'true'
     or v_status->>'can_cancel' <> 'false' then
    raise exception 'recipient invitation capabilities are incorrect';
  end if;

  if public.rim_e2e_users_share_scope(
    '21000000-0000-4000-8000-000000000001',
    '21000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'pending secret invitation was treated as a shared E2E scope';
  end if;

  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values ('41000000-0000-4000-8000-000000000001',
      '31000000-0000-4000-8000-000000000001',
      '21000000-0000-4000-8000-000000000002','pending');
    raise exception 'pending secret invitation accepted a chat message' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'secret_direct_invitation_pending' then raise; end if;
  end;

  begin
    insert into public.rim_e2e_relay_envelopes(sender_user_id,target_user_id)
    values ('21000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000001');
    raise exception 'pending secret invitation accepted an E2E envelope' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'shared_e2e_enabled_scope_required' then raise; end if;
  end;

  begin
    insert into public.rim_e2e_relay_prekey_fetch_limits(requester_user_id,target_user_id)
    values ('21000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000001');
    raise exception 'pending secret invitation accepted a prekey fetch' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'shared_e2e_enabled_scope_required' then raise; end if;
  end;

  begin
    perform 1 from public.rim_e2e_get_scope_device_readiness(
      'direct','31000000-0000-4000-8000-000000000001'
    );
    raise exception 'pending secret invitation exposed device readiness' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'direct_e2e_invitation_pending' then raise; end if;
  end;
end
$pending_invitation$;

-- A secret invitation whose creator is absent from the member set is corrupt.
select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000002',false);
do $invalid_creator_membership$
declare
  v_message text;
begin
  begin
    perform public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000007');
    raise exception 'invitation status accepted a conversation without its creator as a member' using errcode='Z0001';
  exception when sqlstate '22023' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'secret_direct_membership_invalid' then raise; end if;
  end;
end
$invalid_creator_membership$;

-- Secret direct conversations with off/pending E2E modes are corrupt
-- states, not legacy plaintext chats. They must fail closed as well.
select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000008',false);
do $invalid_secret_mode$
declare
  v_message text;
begin
  if public.rim_e2e_users_share_scope(
    '21000000-0000-4000-8000-000000000007',
    '21000000-0000-4000-8000-000000000008'
  ) then
    raise exception 'misconfigured secret direct chat was treated as an E2E scope';
  end if;

  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values ('41000000-0000-4000-8000-000000000003',
      '31000000-0000-4000-8000-000000000004',
      '21000000-0000-4000-8000-000000000008','pending mode');
    raise exception 'secret direct chat with pending mode accepted a message' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'secret_direct_e2e_mode_invalid' then raise; end if;
  end;

  begin
    perform 1 from public.rim_e2e_get_scope_device_readiness(
      'direct','31000000-0000-4000-8000-000000000004'
    );
    raise exception 'secret direct chat with pending mode exposed readiness' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'secret_direct_e2e_mode_invalid' then raise; end if;
  end;

  begin
    insert into public.chat_messages(id,conversation_id,sender_id,body)
    values ('41000000-0000-4000-8000-000000000004',
      '31000000-0000-4000-8000-000000000005',
      '21000000-0000-4000-8000-000000000008','off mode');
    raise exception 'secret direct chat with off mode accepted a message' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'secret_direct_e2e_mode_invalid' then raise; end if;
  end;
end
$invalid_secret_mode$;

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000002',false);

-- Existing pair-scoped relay envelopes have no conversation_id. Do not
-- delete or orphan them during invitation cancellation/decline. The controls
-- remain disabled until all such envelopes expire.
alter table public.rim_e2e_relay_envelopes disable trigger rim_e2e_relay_envelopes_scope_guard;
insert into public.rim_e2e_relay_envelopes(sender_user_id,target_user_id,expires_at)
values ('21000000-0000-4000-8000-000000000009',
        '21000000-0000-4000-8000-000000000010',
        now() + interval '1 day');
alter table public.rim_e2e_relay_envelopes enable trigger rim_e2e_relay_envelopes_scope_guard;

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000009',false);
do $relay_envelope_blocks_cancel$
declare
  v_status jsonb;
  v_message text;
begin
  v_status := public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000006');
  if v_status->>'has_unexpired_pair_relay_envelopes' <> 'true'
     or v_status->>'can_cancel' <> 'false' then
    raise exception 'creator was offered cancellation while pair relay envelopes remain';
  end if;
  begin
    perform public.rim_e2e_cancel_direct_invitation('31000000-0000-4000-8000-000000000006');
    raise exception 'creator cancelled invitation with non-expired relay envelopes' using errcode='Z0001';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'direct_e2e_invitation_has_relay_envelopes' then raise; end if;
  end;
end
$relay_envelope_blocks_cancel$;

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000010',false);
do $relay_envelope_blocks_decline$
declare
  v_status jsonb;
  v_message text;
begin
  v_status := public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000006');
  if v_status->>'can_accept' <> 'true'
     or v_status->>'can_decline' <> 'false' then
    raise exception 'recipient invitation capabilities ignored queued relay envelopes';
  end if;
  begin
    perform public.rim_e2e_decline_direct_invitation('31000000-0000-4000-8000-000000000006');
    raise exception 'recipient declined invitation with non-expired relay envelopes' using errcode='Z0001';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'direct_e2e_invitation_has_relay_envelopes' then raise; end if;
  end;
end
$relay_envelope_blocks_decline$;

update public.rim_e2e_relay_envelopes
set expires_at = now() - interval '1 second'
where sender_user_id = '21000000-0000-4000-8000-000000000009'
  and target_user_id = '21000000-0000-4000-8000-000000000010';

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000009',false);
select public.rim_e2e_cancel_direct_invitation('31000000-0000-4000-8000-000000000006');

do $relay_expiry_allows_cleanup$
begin
  if exists (select 1 from public.conversations where id='31000000-0000-4000-8000-000000000006') then
    raise exception 'expired relay envelopes continued to block invitation cancellation';
  end if;
end
$relay_expiry_allows_cleanup$;

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000002',false);

-- Only the recipient can accept; acceptance unlocks the message, relay,
-- prekey, and readiness paths without weakening E2E requirements.
select public.rim_e2e_accept_direct_invitation('31000000-0000-4000-8000-000000000001');

do $accepted_invitation$
declare
  v_status jsonb;
  v_device_count integer;
begin
  v_status := public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000001');
  if v_status->>'accepted' <> 'true' then
    raise exception 'recipient acceptance was not persisted';
  end if;
  if v_status->>'can_accept' <> 'false'
     or v_status->>'can_cancel' <> 'false'
     or v_status->>'can_decline' <> 'false' then
    raise exception 'accepted invitation still exposes pending actions';
  end if;
  if not public.rim_e2e_users_share_scope(
    '21000000-0000-4000-8000-000000000001',
    '21000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'accepted secret direct chat was not recognized as a shared scope';
  end if;
  select count(*) into v_device_count
  from public.rim_e2e_get_scope_device_readiness('direct','31000000-0000-4000-8000-000000000001');
  if v_device_count <> 2 then
    raise exception 'accepted direct chat device readiness did not return both members';
  end if;
end
$accepted_invitation$;

insert into public.chat_messages(id,conversation_id,sender_id,body)
values ('41000000-0000-4000-8000-000000000002',
  '31000000-0000-4000-8000-000000000001',
  '21000000-0000-4000-8000-000000000002','accepted');

-- A pre-existing message can outlive the introduction of the consent guard.
-- The status RPC must not advertise cancellation/decline when cleanup is forbidden.
delete from public.rim_e2e_direct_invitation_acceptances
where conversation_id='31000000-0000-4000-8000-000000000001'
  and user_id='21000000-0000-4000-8000-000000000002';

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000001',false);
do $legacy_message_blocks_cancel$
declare
  v_status jsonb;
  v_message text;
begin
  v_status := public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000001');
  if v_status->>'has_messages' <> 'true'
     or v_status->>'can_cancel' <> 'false' then
    raise exception 'status advertised cancellation for an invitation with existing messages';
  end if;
  begin
    update public.chat_messages set body='mutated while pending'
    where id='41000000-0000-4000-8000-000000000002';
    raise exception 'pending invitation allowed an existing message to be edited' using errcode='Z0001';
  exception when sqlstate '42501' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'secret_direct_invitation_pending' then raise; end if;
  end;
  begin
    perform public.rim_e2e_cancel_direct_invitation('31000000-0000-4000-8000-000000000001');
    raise exception 'creator cancelled invitation containing existing messages' using errcode='Z0001';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'direct_e2e_invitation_has_messages' then raise; end if;
  end;
end
$legacy_message_blocks_cancel$;

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000002',false);
do $legacy_message_blocks_decline$
declare
  v_status jsonb;
  v_message text;
begin
  v_status := public.rim_e2e_get_direct_invitation_status('31000000-0000-4000-8000-000000000001');
  if v_status->>'has_messages' <> 'true'
     or v_status->>'can_decline' <> 'false' then
    raise exception 'status advertised decline for an invitation with existing messages';
  end if;
  begin
    perform public.rim_e2e_decline_direct_invitation('31000000-0000-4000-8000-000000000001');
    raise exception 'recipient declined invitation containing existing messages' using errcode='Z0001';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'direct_e2e_invitation_has_messages' then raise; end if;
  end;
end
$legacy_message_blocks_decline$;

select public.rim_e2e_accept_direct_invitation('31000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000002',false);
insert into public.rim_e2e_relay_envelopes(sender_user_id,target_user_id)
values ('21000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000001');
insert into public.rim_e2e_relay_prekey_fetch_limits(requester_user_id,target_user_id)
values ('21000000-0000-4000-8000-000000000002','21000000-0000-4000-8000-000000000001');

-- A creator may cancel only a still-pending invitation. The recipient may
-- decline only their own still-pending invitation. Both operations cascade
-- away an empty pending conversation; neither downgrades it to plaintext.
select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000003',false);
select public.rim_e2e_cancel_direct_invitation('31000000-0000-4000-8000-000000000002');
select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000006',false);
select public.rim_e2e_decline_direct_invitation('31000000-0000-4000-8000-000000000003');

do $invitation_cleanup$
begin
  if exists (select 1 from public.conversations where id in (
    '31000000-0000-4000-8000-000000000002',
    '31000000-0000-4000-8000-000000000003'
  )) then
    raise exception 'cancel or decline did not remove the pending invitation';
  end if;
  if not exists (select 1 from public.conversations where id='31000000-0000-4000-8000-000000000001') then
    raise exception 'accepted secret conversation was unexpectedly deleted';
  end if;
end
$invitation_cleanup$;

select set_config('request.jwt.claim.sub','21000000-0000-4000-8000-000000000001',false);
do $accepted_cannot_cancel$
declare
  v_message text;
begin
  begin
    perform public.rim_e2e_cancel_direct_invitation('31000000-0000-4000-8000-000000000001');
    raise exception 'accepted invitation was unexpectedly cancellable' using errcode='Z0001';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'direct_e2e_invitation_already_accepted' then raise; end if;
  end;
end
$accepted_cannot_cancel$;

\echo 'Applying staged NULL-safe RPC replacements'
\i supabase/archive/unapplied/20261206_rpc_null_input_validation_followup.sql
\i supabase/archive/unapplied/20261206235000_rim_rpc_null_action_validation.sql

\echo 'Applying staged channel-membership identity guard'
\i supabase/archive/unapplied/20261207_channel_membership_identity_guard.sql

create trigger rim_guard_e2e_channel_member_add
before insert or update of channel_id, user_id
on public.channel_members
for each row
execute function private.rim_guard_e2e_channel_member_add();

-- Reproduce the production channel_members UPDATE policy contract and execute
-- the manager path as a real non-owner database role.
grant usage on schema public, auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant select, update on public.channel_members to authenticated;
create or replace function public.app_can_manage_channel(target_channel uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $manager_fn$
  select exists (
    select 1 from public.channels c
    where c.id = target_channel and c.owner_id = auth.uid()
  )
$manager_fn$;
grant execute on function public.app_can_manage_channel(uuid) to authenticated;
alter table public.channel_members enable row level security;
create policy app_channel_members_read
on public.channel_members
for select
to authenticated
using (
  user_id = (select auth.uid())
  or public.app_can_manage_channel(channel_id)
);

create policy app_channel_members_update
on public.channel_members
for update
to authenticated
using (
  user_id = (select auth.uid())
  or public.app_can_manage_channel(channel_id)
)
with check (
  (user_id = (select auth.uid()) and role = 'subscriber')
  or public.app_can_manage_channel(channel_id)
);

\echo 'Applying staged E2E group privacy invariant'
\i supabase/archive/unapplied/20261207_e2e_group_privacy_invariant.sql

insert into public.channels(id, owner_id, e2e_mode) values
('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','off'),
('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','off'),
('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000003','pending');

insert into public.channel_members(channel_id,user_id,role) values
('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000010','subscriber');

select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
set role authenticated;
-- Prove the manager branch of the synthetic production-equivalent RLS policy
-- allows an ordinary role update before testing the identity trigger.
update public.channel_members
   set role='editor'
 where channel_id='10000000-0000-4000-8000-000000000001'
   and user_id='20000000-0000-4000-8000-000000000010';
update public.channel_members
   set role='subscriber'
 where channel_id='10000000-0000-4000-8000-000000000001'
   and user_id='20000000-0000-4000-8000-000000000010';

do $manager_update$
begin
  begin
    update public.channel_members
       set user_id='20000000-0000-4000-8000-000000000013'
     where channel_id='10000000-0000-4000-8000-000000000001'
       and user_id='20000000-0000-4000-8000-000000000010';
    raise exception 'manager reassigned membership identity despite trigger' using errcode='Z0001';
  exception when sqlstate '42501' then
    null;
  end;
end
$manager_update$;
reset role;

do $channel_identity$
begin
  begin
    update public.channel_members
       set channel_id='10000000-0000-4000-8000-000000000002'
     where channel_id='10000000-0000-4000-8000-000000000001'
       and user_id='20000000-0000-4000-8000-000000000010';
    raise exception 'channel_id reassignment unexpectedly succeeded';
  exception when sqlstate '42501' then
    null;
  end;

  begin
    update public.channel_members
       set user_id='20000000-0000-4000-8000-000000000011'
     where channel_id='10000000-0000-4000-8000-000000000001'
       and user_id='20000000-0000-4000-8000-000000000010';
    raise exception 'user_id reassignment unexpectedly succeeded';
  exception when sqlstate '42501' then
    null;
  end;

  if not exists (
    select 1 from public.channel_members
    where channel_id='10000000-0000-4000-8000-000000000001'
      and user_id='20000000-0000-4000-8000-000000000010'
  ) then
    raise exception 'membership row changed despite immutable identity guard';
  end if;
end
$channel_identity$;

-- The E2E channel owner may bootstrap the first membership; later additions
-- must use the device-verification path.
insert into public.channel_members(channel_id,user_id,role)
values ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000003','admin');

do $e2e_member_test$
begin
  begin
    insert into public.channel_members(channel_id,user_id,role)
    values ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000012','subscriber');
    raise exception 'unverified E2E member insertion unexpectedly succeeded';
  exception when sqlstate '42501' then
    null;
  end;

  if exists (
    select 1 from public.channel_members
    where channel_id='10000000-0000-4000-8000-000000000003'
      and user_id='20000000-0000-4000-8000-000000000012'
  ) then
    raise exception 'unverified E2E member row was persisted';
  end if;
end
$e2e_member_test$;

-- The invitation RPC itself must reject a pending E2E channel before
-- consuming the bearer code or inserting a membership row.
insert into public.channel_invite_links(
  id,channel_id,invite_code,revoked,max_uses,uses_count
) values (
  '60000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000003',
  'pending-e2e-invite',false,5,0
);
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000014',false);
do $invite_test$
begin
  begin
    perform public.rim_channel_join_invite('pending-e2e-invite');
    raise exception 'pending E2E invite unexpectedly succeeded' using errcode='Z0001';
  exception when sqlstate '42501' then
    null;
  end;

  if (select uses_count from public.channel_invite_links
      where invite_code='pending-e2e-invite') <> 0
     or exists (
       select 1 from public.channel_members
       where channel_id='10000000-0000-4000-8000-000000000003'
         and user_id='20000000-0000-4000-8000-000000000014'
     ) then
    raise exception 'pending E2E invite consumed or created membership';
  end if;
end
$invite_test$;

-- A regular non-E2E invite remains functional and is consumed exactly once.
insert into public.channel_invite_links(
  id,channel_id,invite_code,revoked,max_uses,uses_count
) values (
  '60000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000001',
  'regular-invite',false,1,0
);
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000015',false);
do $regular_invite$
begin
  perform public.rim_channel_join_invite('regular-invite');
  if (select uses_count from public.channel_invite_links
      where invite_code='regular-invite') <> 1
     or not exists (
       select 1 from public.channel_members
       where channel_id='10000000-0000-4000-8000-000000000001'
         and user_id='20000000-0000-4000-8000-000000000015'
     ) then
    raise exception 'regular invite did not create exactly one membership';
  end if;
end
$regular_invite$;

insert into public.conversations(id,type,is_private,e2e_mode)
values ('30000000-0000-4000-8000-000000000001','group',true,'pending');

do $$
begin
  begin
    update public.conversations set is_private=false
    where id='30000000-0000-4000-8000-000000000001';
    raise exception 'pending E2E group became public';
  exception when sqlstate '23514' then
    null;
  end;

  begin
    update public.conversations
       set e2e_mode='off', is_private=false
     where id='30000000-0000-4000-8000-000000000001';
    raise exception 'same-statement E2E downgrade and publication succeeded';
  exception when sqlstate '23514' then
    null;
  end;

  begin
    update public.conversations
       set type='direct', is_private=true
     where id='30000000-0000-4000-8000-000000000001';
    raise exception 'active E2E group changed type';
  exception when sqlstate '23514' then
    null;
  end;

  update public.conversations
     set e2e_mode='off'
   where id='30000000-0000-4000-8000-000000000001';

  if not exists (
    select 1 from public.conversations
    where id='30000000-0000-4000-8000-000000000001'
      and type='group' and is_private is true and e2e_mode='off'
  ) then
    raise exception 'private E2E downgrade to off did not persist';
  end if;
end
$$;

insert into public.conversations(id,type,is_private,e2e_mode)
values ('30000000-0000-4000-8000-000000000002','group',false,'off');

do $$
begin
  begin
    insert into public.conversations(id,type,is_private,e2e_mode)
    values ('30000000-0000-4000-8000-000000000003','group',false,'required');
    raise exception 'new public required-E2E group unexpectedly inserted';
  exception when sqlstate '23514' then
    null;
  end;
end
$$;


-- Exercise the actual PL/pgSQL NULL guards, not just their source text.
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000099',false);
insert into public.app_user_roles(user_id,role)
values ('20000000-0000-4000-8000-000000000099','superadmin');

do $rpc_test$
declare
  v_message text;
begin
  begin
    perform public.rim_admin_update_user_role(
      '20000000-0000-4000-8000-000000000098', null
    );
    raise exception 'admin NULL role unexpectedly accepted' using errcode='Z0001';
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'Недопустимая роль' then raise; end if;
  end;

  begin
    perform public.rim_channel_set_member_role(
      '10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000098',
      null
    );
    raise exception 'channel NULL role unexpectedly accepted' using errcode='Z0001';
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'Недопустимая роль' then raise; end if;
  end;

  begin
    perform public.rim_bot_request_runtime(
      '40000000-0000-4000-8000-000000000001', null
    );
    raise exception 'bot NULL desired state unexpectedly accepted' using errcode='Z0001';
  exception when sqlstate '22023' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'invalid_state' then raise; end if;
  end;

  begin
    perform public.app_respond_friend_request(
      '50000000-0000-4000-8000-000000000001', null
    );
    raise exception 'friend request NULL action unexpectedly accepted' using errcode='Z0001';
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'Недопустимое действие' then raise; end if;
  end;

  begin
    perform public.rim_channel_moderate_member(
      '10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000098',
      null,
      null,
      null
    );
    raise exception 'channel moderation NULL action unexpectedly accepted' using errcode='Z0001';
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'Неизвестное действие модерации' then raise; end if;
  end;

  if (select count(*) from public.friend_requests) <> 0
     or (select count(*) from public.user_friends) <> 0
     or (select count(*) from public.channel_member_moderation) <> 0
     or (select count(*) from public.rim_bot_runtime_state) <> 0
     or (select count(*) from public.app_user_roles) <> 1 then
    raise exception 'NULL RPC calls unexpectedly mutated application rows';
  end if;
end
$rpc_test$;

\echo 'PostgreSQL trigger integration assertions passed'
