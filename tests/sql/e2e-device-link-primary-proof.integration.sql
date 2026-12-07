\set ON_ERROR_STOP on

create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.role()
returns text language sql stable
as $$ select current_setting('request.jwt.claim.role', true) $$;

do $$
begin
  if not exists(select 1 from pg_roles where rolname='service_role') then
    create role service_role nologin;
  end if;
end $$;

create table public.rim_e2e_relay_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id smallint not null check(device_id between 1 and 5),
  device_type text not null default 'web',
  encrypted_device_name text,
  status text not null default 'active',
  enabled boolean not null default true,
  registered boolean not null default false,
  linked_at timestamptz,
  device_link_approval_public_key text,
  primary key(user_id,device_id)
);

create table public.rim_e2e_relay_identities (
  user_id uuid not null references auth.users(id) on delete cascade,
  identity_type text not null,
  identity jsonb not null,
  primary key(user_id,identity_type)
);

create table public.rim_e2e_device_link_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id smallint not null check(device_id between 2 and 5),
  address text not null unique,
  x25519_public_key text not null,
  kem_public_key text not null,
  envelope text,
  link_token_hash text,
  approval_signature text,
  state text not null default 'pending',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '10 minutes',
  approved_at timestamptz,
  redeemed_at timestamptz
);

\echo 'Apply staged device-bound primary approval migration'
\i supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql

insert into auth.users(id) values
('10000000-0000-4000-8000-000000000001'),
('10000000-0000-4000-8000-000000000002');

insert into public.rim_e2e_relay_devices(user_id,device_id,device_type,status,enabled,registered)
values ('10000000-0000-4000-8000-000000000001',1,'web','active',true,true);

insert into public.rim_e2e_relay_identities(user_id,identity_type,identity)
values ('10000000-0000-4000-8000-000000000001','aci','{"version":1,"ed25519PublicKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}');

select set_config('request.jwt.claim.role','service_role',false);

\echo 'Enroll a primary-only approval key once'
select public.rim_e2e_relay_set_primary_device_link_key(
  '10000000-0000-4000-8000-000000000001',
  repeat('A',43),
  repeat('B',86)
);

do $primary_rebind$
begin
  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000001',repeat('C',43),repeat('B',86)
    );
    raise exception 'primary approval key was silently replaced' using errcode='Z0001';
  exception when unique_violation then
    null;
  end;
end
$primary_rebind$;

\echo 'Begin binds the secondary approval public key and reserves unique pending slots'
select public.rim_e2e_relay_begin_device_link(
  '10000000-0000-4000-8000-000000000001',
  'AAAAAAAAAAAAAAAAAAAAAA',
  repeat('B',43),
  repeat('C',1580),
  repeat('D',43)
);
do $slot_reservation$
declare v_result jsonb;
begin
  v_result := public.rim_e2e_relay_begin_device_link(
    '10000000-0000-4000-8000-000000000001','BBBBBBBBBBBBBBBBBBBBBB',
    repeat('B',43),repeat('C',1580),repeat('E',43)
  );
  if (v_result->>'device_id')::integer <> 3 then
    raise exception 'parallel pending device link did not reserve a distinct slot';
  end if;
end
$slot_reservation$;

do $begin_without_primary_key$
begin
  update public.rim_e2e_relay_devices set device_link_approval_public_key=null
  where user_id='10000000-0000-4000-8000-000000000001' and device_id=1;
  begin
    perform public.rim_e2e_relay_begin_device_link(
      '10000000-0000-4000-8000-000000000001',
      'BBBBBBBBBBBBBBBBBBBBBB',repeat('B',43),repeat('C',1580),repeat('D',43)
    );
    raise exception 'device link began without a primary approval key' using errcode='Z0001';
  exception when insufficient_privilege then
    null;
  end;
  update public.rim_e2e_relay_devices set device_link_approval_public_key=repeat('A',43)
  where user_id='10000000-0000-4000-8000-000000000001' and device_id=1;
end
$begin_without_primary_key$;

\echo 'Wrong approving device and wrong primary public key are rejected'
do $approval_guard$
begin
  begin
    perform public.rim_e2e_relay_approve_device_link(
      '10000000-0000-4000-8000-000000000001','AAAAAAAAAAAAAAAAAAAAAA','ciphertext',
      repeat('E',64),repeat('F',86),2,repeat('A',43)
    );
    raise exception 'secondary device approved a primary-only request' using errcode='Z0001';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.rim_e2e_relay_approve_device_link(
      '10000000-0000-4000-8000-000000000001','AAAAAAAAAAAAAAAAAAAAAA','ciphertext',
      repeat('E',64),repeat('F',86),1,repeat('Z',43)
    );
    raise exception 'mismatched primary approval key was accepted' using errcode='Z0001';
  exception when insufficient_privilege then
    null;
  end;
end
$approval_guard$;

\echo 'Valid primary approval and one-time redemption copy the new device key'
select public.rim_e2e_relay_approve_device_link(
  '10000000-0000-4000-8000-000000000001',
  'AAAAAAAAAAAAAAAAAAAAAA','opaque-ciphertext-envelope',
  repeat('E',64),repeat('F',86),1,repeat('A',43)
);
select public.rim_e2e_relay_register_linked_device(
  '10000000-0000-4000-8000-000000000001',2,'web',null,repeat('E',64)
);

do $redemption_assertions$
begin
  if not exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id='10000000-0000-4000-8000-000000000001'
      and device_id=2 and registered=false
      and device_link_approval_public_key=repeat('D',43)
  ) then
    raise exception 'secondary approval key was not copied to its allocated device slot';
  end if;
  begin
    perform public.rim_e2e_relay_register_linked_device(
      '10000000-0000-4000-8000-000000000001',2,'web',null,repeat('E',64)
    );
    raise exception 'one-time device link was redeemed twice' using errcode='Z0001';
  exception when insufficient_privilege then
    null;
  end;
end
$redemption_assertions$;

\echo 'Existing multi-device accounts cannot self-enroll a primary key'
insert into public.rim_e2e_relay_devices(user_id,device_id,device_type,status,enabled,registered)
values
 ('10000000-0000-4000-8000-000000000002',1,'web','active',true,true),
 ('10000000-0000-4000-8000-000000000002',2,'web','active',true,true);

do $multi_device_enrollment$
begin
  begin
    perform public.rim_e2e_relay_set_primary_device_link_key(
      '10000000-0000-4000-8000-000000000002',repeat('G',43),repeat('H',86)
    );
    raise exception 'multi-device account bypassed explicit recovery requirement' using errcode='Z0001';
  exception when insufficient_privilege then
    null;
  end;
end
$multi_device_enrollment$;

\echo 'Primary approval SQL integration assertions passed'

\echo 'Request metadata, NULL guards and least-privilege RPC ACLs are enforced'
do $request_metadata_acl$
declare v_request jsonb;
begin
  v_request := public.rim_e2e_relay_get_device_link_request(
    '10000000-0000-4000-8000-000000000001','BBBBBBBBBBBBBBBBBBBBBB'
  );
  if v_request->>'device_link_approval_public_key' is distinct from repeat('E',43) then
    raise exception 'request endpoint did not return the bound secondary approval key';
  end if;

  if to_regprocedure('public.rim_e2e_relay_begin_device_link(uuid,text,text,text)') is not null
     or to_regprocedure('public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)') is not null then
    raise exception 'legacy device-link RPC overload remains callable';
  end if;

  if has_function_privilege('authenticated',
       'public.rim_e2e_relay_set_primary_device_link_key(uuid,text,text)','EXECUTE')
     or has_function_privilege('authenticated',
       'public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)','EXECUTE')
     or not has_function_privilege('service_role',
       'public.rim_e2e_relay_set_primary_device_link_key(uuid,text,text)','EXECUTE') then
    raise exception 'device-link primary proof RPC ACL is not least-privilege';
  end if;

  begin
    perform public.rim_e2e_relay_begin_device_link(
      '10000000-0000-4000-8000-000000000001',
      'CCCCCCCCCCCCCCCCCCCCCC',repeat('B',43),repeat('C',1580),null
    );
    raise exception 'NULL secondary approval key unexpectedly accepted' using errcode='Z0001';
  exception when sqlstate '22023' then
    null;
  end;
end
$request_metadata_acl$;

