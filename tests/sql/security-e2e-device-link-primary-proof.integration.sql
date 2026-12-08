\set ON_ERROR_STOP on

create schema if not exists auth;
create or replace function auth.role()
returns text
language sql
stable
as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;

do $roles$
begin
  create role anon nologin;
exception when duplicate_object then null;
end
$roles$;

do $roles$
begin
  create role authenticated nologin;
exception when duplicate_object then null;
end
$roles$;

do $service_role$
begin
  create role service_role nologin;
exception when duplicate_object then null;
end
$service_role$;

create table public.rim_e2e_relay_devices (
  user_id uuid not null,
  device_id smallint not null check (device_id between 1 and 5),
  device_type text not null default 'web' check (device_type in ('mobile','desktop','tablet','web')),
  encrypted_device_name text,
  registration_id integer not null default 0 check (registration_id between 0 and 65535),
  status text not null check (status in ('active','revoked')),
  enabled boolean not null,
  registered boolean not null,
  created_at timestamptz not null default now(),
  linked_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  protocol_profile text not null default 'OPEN-E2EE-SP1' check (protocol_profile='OPEN-E2EE-SP1'),
  primary key (user_id,device_id)
);

create table public.rim_e2e_relay_identities (
  user_id uuid not null,
  identity_type text not null,
  identity jsonb not null,
  commitment text not null default 'fixture-commitment',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,identity_type)
);

create table public.rim_e2e_device_link_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  device_id smallint not null check (device_id between 2 and 5),
  address text not null check (address ~ '^[A-Za-z0-9_-]{22}$'),
  x25519_public_key text not null check (char_length(x25519_public_key) <= 64),
  kem_public_key text not null check (char_length(kem_public_key) <= 2048),
  state text not null check (state in ('pending','approved','redeemed','expired','cancelled')),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  envelope text check (envelope is null or char_length(envelope) <= 400000),
  link_token_hash text check (link_token_hash is null or char_length(link_token_hash)=64),
  approval_signature text,
  approved_at timestamptz,
  redeemed_at timestamptz,
  unique(address)
);

-- Model the currently deployed V1 RPC signatures so the candidate migration
-- proves it removes the old contract before installing the V2 signatures.
create function public.rim_e2e_relay_begin_device_link(uuid,text,text,text)
returns jsonb language sql security definer set search_path=pg_catalog,public
as $$ select '{}'::jsonb $$;
create function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
returns jsonb language sql security definer set search_path=pg_catalog,public
as $$ select '{}'::jsonb $$;
create function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
returns smallint language sql security definer set search_path=pg_catalog,public
as $$ select 1::smallint $$;
create function public.rim_e2e_relay_get_device_link_request(uuid,text)
returns jsonb language sql security definer set search_path=pg_catalog,public
as $$ select '{}'::jsonb $$;
revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text) from public,anon,authenticated;
revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text) from public,anon,authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text) to service_role;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text) to service_role;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text) to service_role;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text) to service_role;
\echo 'Applying device-bound primary approval migration'
\i supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql

select set_config('request.jwt.claim.role','service_role',false);

insert into public.rim_e2e_relay_devices(user_id,device_id,device_type,status,enabled,registered)
values ('10000000-0000-4000-8000-000000000001',1,'web','active',true,true);
insert into public.rim_e2e_relay_identities(user_id,identity_type,identity)
values ('10000000-0000-4000-8000-000000000001','aci','{"ed25519PublicKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}');

do $primary_enrollment$
declare
  v_result jsonb;
begin
  v_result := public.rim_e2e_relay_set_primary_device_link_key(
    '10000000-0000-4000-8000-000000000001',
    repeat('A',43)
  );
  if v_result->>'device_id' <> '1' or v_result->>'public_key' <> repeat('A',43) then
    raise exception 'primary approval key enrollment returned unexpected result';
  end if;

  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000001',
      repeat('B',43)
    );
    raise exception 'primary approval key replacement unexpectedly succeeded';
  exception when others then
    if sqlerrm <> 'primary_device_approval_key_already_bound' then raise; end if;
  end;
end
$primary_enrollment$;

do $canonical_alias_rejection$
begin
  -- Different Base64URL strings with non-zero unused bits decode to the same bytes.
  if decode(translate(repeat('A',42)||'B','-_','+/')||'=', 'base64')
     <> decode(translate(repeat('A',43),'-_','+/')||'=', 'base64') then
    raise exception 'test vectors are not equivalent byte strings';
  end if;

  begin
    update public.rim_e2e_relay_devices
    set device_link_approval_public_key=repeat('A',42)||'B'
    where user_id='10000000-0000-4000-8000-000000000001' and device_id=1;
    raise exception 'non-canonical primary approval key was accepted';
  exception when check_violation then
    null;
  end;
end
$canonical_alias_rejection$;

do $begin_link$
declare
  v_result jsonb;
  v_request jsonb;
begin
  v_result := public.rim_e2e_relay_begin_device_link(
    '10000000-0000-4000-8000-000000000001',
    repeat('B',22),
    repeat('C',43),
    repeat('D',1579),
    repeat('E',43)
  );
  if v_result->>'device_id' <> '2' then
    raise exception 'secondary slot allocator did not choose slot 2';
  end if;

  begin
    update public.rim_e2e_device_link_requests
    set device_link_approval_public_key=repeat('E',42)||'F'
    where user_id='10000000-0000-4000-8000-000000000001' and address=repeat('B',22);
    raise exception 'non-canonical secondary approval key was accepted';
  exception when check_violation then
    null;
  end;

  -- A second pending request must reserve a different slot even though no
  -- device row has been redeemed yet.
  v_result := public.rim_e2e_relay_begin_device_link(
    '10000000-0000-4000-8000-000000000001',
    repeat('C',22),repeat('F',43),repeat('G',1579),repeat('I',43)
  );
  if v_result->>'device_id' <> '3' then
    raise exception 'parallel pending request reused an already reserved slot';
  end if;

  v_request := public.rim_e2e_relay_get_device_link_request(
    '10000000-0000-4000-8000-000000000001',
    repeat('B',22)
  );
  if v_request->>'device_link_approval_public_key' <> repeat('E',43) then
    raise exception 'new device approval key was not persisted in the link request';
  end if;

  perform public.rim_e2e_relay_approve_device_link(
    '10000000-0000-4000-8000-000000000001',
    repeat('B',22),
    'opaque-ciphertext',
    repeat('f',64),
    repeat('g',86),
    1::smallint,
    repeat('A',43)
  );

  if public.rim_e2e_relay_register_linked_device(
    '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('E',43)
  ) <> 2 then
    raise exception 'linked device redemption returned the wrong slot';
  end if;

  -- The exact same token and redeemed request must return the same slot after
  -- a lost HTTP response, rather than failing on the second attempt.
  if public.rim_e2e_relay_register_linked_device(
    '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('E',43)
  ) <> 2 then
    raise exception 'idempotent linked device retry returned the wrong slot';
  end if;

  begin
    perform public.rim_e2e_relay_register_linked_device(
      '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('X',43)
    );
    raise exception 'wrong new-device public key was accepted for redemption';
  exception when others then
    if sqlerrm <> 'linked_device_approval_key_mismatch' then raise; end if;
  end;

  if not exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id='10000000-0000-4000-8000-000000000001'
      and device_id=2
      and device_link_approval_public_key=repeat('E',43)
      and registered=false
      and status='active'
  ) then
    raise exception 'linked device approval key was not copied or device was prematurely marked registered';
  end if;
end
$begin_link$;

update public.rim_e2e_relay_devices
set status='revoked',enabled=false
where user_id='10000000-0000-4000-8000-000000000001' and device_id=2;

do $revoked_retry$
begin
  begin
    perform public.rim_e2e_relay_register_linked_device(
      '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('E',43)
    );
    raise exception 'idempotent retry reactivated a revoked device slot';
  exception when others then
    if sqlerrm <> 'device_slot_already_used' then raise; end if;
  end;
end
$revoked_retry$;

insert into public.rim_e2e_relay_devices(user_id,device_id,device_type,status,enabled,registered)
values
 ('10000000-0000-4000-8000-000000000002',1,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000002',2,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000003',1,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000004',1,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000004',2,'web','revoked',false,false);

do $fail_closed$
begin
  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000002',
      repeat('H',43)
    );
    raise exception 'multi-device account claimed an unbound primary approval key';
  exception when others then
    if sqlerrm <> 'primary_device_key_enrollment_requires_single_device' then raise; end if;
  end;

  begin
    perform public.rim_e2e_relay_begin_device_link(
      '10000000-0000-4000-8000-000000000003',
      repeat('I',22),repeat('J',43),repeat('K',1579),repeat('L',43)
    );
    raise exception 'device link began without primary approval key';
  exception when others then
    if sqlerrm <> 'primary_device_approval_key_required' then raise; end if;
  end;

  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000004',
      repeat('M',43)
    );
    raise exception 'account with a revoked secondary slot claimed a new primary key';
  exception when others then
    if sqlerrm <> 'primary_device_key_enrollment_requires_single_device' then raise; end if;
  end;
end
$fail_closed$;

do $acl$
begin
  if to_regprocedure('public.rim_e2e_relay_begin_device_link(uuid,text,text,text)') is not null then
    raise exception 'legacy device-link begin RPC remains callable';
  end if;
  if to_regprocedure('public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)') is not null then
    raise exception 'legacy account-identity approval RPC remains callable';
  end if;
  if to_regprocedure('public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)') is null then
    raise exception 'versioned primary-device approval RPC is missing';
  end if;
  if to_regprocedure('public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)') is not null then
    raise exception 'legacy registration RPC remains callable';
  end if;
  if to_regprocedure('public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text,text)') is null then
    raise exception 'new-device proof registration RPC is missing';
  end if;
  if has_function_privilege('authenticated','public.rim_e2e_relay_set_primary_device_link_key(uuid,text)','EXECUTE') then
    raise exception 'authenticated unexpectedly has direct primary-key RPC execution';
  end if;
  if not has_function_privilege('service_role','public.rim_e2e_relay_set_primary_device_link_key(uuid,text)','EXECUTE') then
    raise exception 'service_role cannot execute primary-key RPC';
  end if;
  if has_function_privilege('authenticated','public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)','EXECUTE')
     or has_function_privilege('authenticated','public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)','EXECUTE') then
    raise exception 'authenticated unexpectedly has direct device-link RPC execution';
  end if;
  if not has_function_privilege('service_role','public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)','EXECUTE')
     or not has_function_privilege('service_role','public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)','EXECUTE') then
    raise exception 'service_role is missing device-link RPC execution';
  end if;
end
$acl$;

\echo 'Device-bound primary approval SQL integration passed'
),
  x25519_public_key text not null check (char_length(x25519_public_key) <= 64),
  kem_public_key text not null check (char_length(kem_public_key) <= 2048),
  state text not null check (state in ('pending','approved','redeemed','expired','cancelled')),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  envelope text check (envelope is null or char_length(envelope) <= 400000),
  link_token_hash text check (link_token_hash is null or char_length(link_token_hash)=64),
  approval_signature text,
  approved_at timestamptz,
  redeemed_at timestamptz,
  unique(address)
);

\echo 'Applying device-bound primary approval migration'
\i supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql

select set_config('request.jwt.claim.role','service_role',false);

insert into public.rim_e2e_relay_devices(user_id,device_id,device_type,status,enabled,registered)
values ('10000000-0000-4000-8000-000000000001',1,'web','active',true,true);
insert into public.rim_e2e_relay_identities(user_id,identity_type,identity)
values ('10000000-0000-4000-8000-000000000001','aci','{"ed25519PublicKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}');

do $primary_enrollment$
declare
  v_result jsonb;
begin
  v_result := public.rim_e2e_relay_set_primary_device_link_key(
    '10000000-0000-4000-8000-000000000001',
    repeat('A',43)
  );
  if v_result->>'device_id' <> '1' or v_result->>'public_key' <> repeat('A',43) then
    raise exception 'primary approval key enrollment returned unexpected result';
  end if;

  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000001',
      repeat('B',43)
    );
    raise exception 'primary approval key replacement unexpectedly succeeded';
  exception when others then
    if sqlerrm <> 'primary_device_approval_key_already_bound' then raise; end if;
  end;
end
$primary_enrollment$;

do $canonical_alias_rejection$
begin
  -- Different Base64URL strings with non-zero unused bits decode to the same bytes.
  if decode(translate(repeat('A',42)||'B','-_','+/')||'=', 'base64')
     <> decode(translate(repeat('A',43),'-_','+/')||'=', 'base64') then
    raise exception 'test vectors are not equivalent byte strings';
  end if;

  begin
    update public.rim_e2e_relay_devices
    set device_link_approval_public_key=repeat('A',42)||'B'
    where user_id='10000000-0000-4000-8000-000000000001' and device_id=1;
    raise exception 'non-canonical primary approval key was accepted';
  exception when check_violation then
    null;
  end;
end
$canonical_alias_rejection$;

do $begin_link$
declare
  v_result jsonb;
  v_request jsonb;
begin
  v_result := public.rim_e2e_relay_begin_device_link(
    '10000000-0000-4000-8000-000000000001',
    repeat('B',22),
    repeat('C',43),
    repeat('D',1579),
    repeat('E',43)
  );
  if v_result->>'device_id' <> '2' then
    raise exception 'secondary slot allocator did not choose slot 2';
  end if;

  begin
    update public.rim_e2e_device_link_requests
    set device_link_approval_public_key=repeat('E',42)||'F'
    where user_id='10000000-0000-4000-8000-000000000001' and address=repeat('B',22);
    raise exception 'non-canonical secondary approval key was accepted';
  exception when check_violation then
    null;
  end;

  -- A second pending request must reserve a different slot even though no
  -- device row has been redeemed yet.
  v_result := public.rim_e2e_relay_begin_device_link(
    '10000000-0000-4000-8000-000000000001',
    repeat('C',22),repeat('F',43),repeat('G',1579),repeat('I',43)
  );
  if v_result->>'device_id' <> '3' then
    raise exception 'parallel pending request reused an already reserved slot';
  end if;

  v_request := public.rim_e2e_relay_get_device_link_request(
    '10000000-0000-4000-8000-000000000001',
    repeat('B',22)
  );
  if v_request->>'device_link_approval_public_key' <> repeat('E',43) then
    raise exception 'new device approval key was not persisted in the link request';
  end if;

  perform public.rim_e2e_relay_approve_device_link(
    '10000000-0000-4000-8000-000000000001',
    repeat('B',22),
    'opaque-ciphertext',
    repeat('f',64),
    repeat('g',86),
    1::smallint,
    repeat('A',43)
  );

  if public.rim_e2e_relay_register_linked_device(
    '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('E',43)
  ) <> 2 then
    raise exception 'linked device redemption returned the wrong slot';
  end if;

  -- The exact same token and redeemed request must return the same slot after
  -- a lost HTTP response, rather than failing on the second attempt.
  if public.rim_e2e_relay_register_linked_device(
    '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('E',43)
  ) <> 2 then
    raise exception 'idempotent linked device retry returned the wrong slot';
  end if;

  begin
    perform public.rim_e2e_relay_register_linked_device(
      '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('X',43)
    );
    raise exception 'wrong new-device public key was accepted for redemption';
  exception when others then
    if sqlerrm <> 'linked_device_approval_key_mismatch' then raise; end if;
  end;

  if not exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id='10000000-0000-4000-8000-000000000001'
      and device_id=2
      and device_link_approval_public_key=repeat('E',43)
      and registered=false
      and status='active'
  ) then
    raise exception 'linked device approval key was not copied or device was prematurely marked registered';
  end if;
end
$begin_link$;

update public.rim_e2e_relay_devices
set status='revoked',enabled=false
where user_id='10000000-0000-4000-8000-000000000001' and device_id=2;

do $revoked_retry$
begin
  begin
    perform public.rim_e2e_relay_register_linked_device(
      '10000000-0000-4000-8000-000000000001',2::smallint,'web',null,repeat('f',64),repeat('E',43)
    );
    raise exception 'idempotent retry reactivated a revoked device slot';
  exception when others then
    if sqlerrm <> 'device_slot_already_used' then raise; end if;
  end;
end
$revoked_retry$;

insert into public.rim_e2e_relay_devices(user_id,device_id,device_type,status,enabled,registered)
values
 ('10000000-0000-4000-8000-000000000002',1,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000002',2,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000003',1,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000004',1,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000004',2,'web','revoked',false,false);

do $fail_closed$
begin
  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000002',
      repeat('H',43)
    );
    raise exception 'multi-device account claimed an unbound primary approval key';
  exception when others then
    if sqlerrm <> 'primary_device_key_enrollment_requires_single_device' then raise; end if;
  end;

  begin
    perform public.rim_e2e_relay_begin_device_link(
      '10000000-0000-4000-8000-000000000003',
      repeat('I',22),repeat('J',43),repeat('K',1579),repeat('L',43)
    );
    raise exception 'device link began without primary approval key';
  exception when others then
    if sqlerrm <> 'primary_device_approval_key_required' then raise; end if;
  end;

  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000004',
      repeat('M',43)
    );
    raise exception 'account with a revoked secondary slot claimed a new primary key';
  exception when others then
    if sqlerrm <> 'primary_device_key_enrollment_requires_single_device' then raise; end if;
  end;
end
$fail_closed$;

do $acl$
begin
  if to_regprocedure('public.rim_e2e_relay_begin_device_link(uuid,text,text,text)') is not null then
    raise exception 'legacy device-link begin RPC remains callable';
  end if;
  if to_regprocedure('public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)') is not null then
    raise exception 'legacy account-identity approval RPC remains callable';
  end if;
  if to_regprocedure('public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)') is null then
    raise exception 'versioned primary-device approval RPC is missing';
  end if;
  if to_regprocedure('public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)') is not null then
    raise exception 'legacy registration RPC remains callable';
  end if;
  if to_regprocedure('public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text,text)') is null then
    raise exception 'new-device proof registration RPC is missing';
  end if;
  if has_function_privilege('authenticated','public.rim_e2e_relay_set_primary_device_link_key(uuid,text)','EXECUTE') then
    raise exception 'authenticated unexpectedly has direct primary-key RPC execution';
  end if;
  if not has_function_privilege('service_role','public.rim_e2e_relay_set_primary_device_link_key(uuid,text)','EXECUTE') then
    raise exception 'service_role cannot execute primary-key RPC';
  end if;
  if has_function_privilege('authenticated','public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)','EXECUTE')
     or has_function_privilege('authenticated','public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)','EXECUTE') then
    raise exception 'authenticated unexpectedly has direct device-link RPC execution';
  end if;
  if not has_function_privilege('service_role','public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)','EXECUTE')
     or not has_function_privilege('service_role','public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)','EXECUTE') then
    raise exception 'service_role is missing device-link RPC execution';
  end if;
end
$acl$;

\echo 'Device-bound primary approval SQL integration passed'
