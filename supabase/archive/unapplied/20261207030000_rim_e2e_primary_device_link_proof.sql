-- Device-bound authorization for RIM E2E secondary-device linking.
-- Existing account-level identity signatures are not sufficient to prove that
-- approval came from primary device 1. This migration binds a distinct Ed25519
-- approval key to each device row and makes primary-device proof mandatory.

alter table public.rim_e2e_relay_devices
  add column if not exists device_link_approval_public_key text;

alter table public.rim_e2e_device_link_requests
  add column if not exists device_link_approval_public_key text;

alter table public.rim_e2e_relay_devices
  drop constraint if exists rim_e2e_relay_devices_link_approval_key_check;
alter table public.rim_e2e_relay_devices
  add constraint rim_e2e_relay_devices_link_approval_key_check
  check (
    device_link_approval_public_key is null
    or device_link_approval_public_key ~ '^[A-Za-z0-9_-]{43}$'
  );

alter table public.rim_e2e_device_link_requests
  drop constraint if exists rim_e2e_device_link_requests_approval_key_check;
alter table public.rim_e2e_device_link_requests
  add constraint rim_e2e_device_link_requests_approval_key_check
  check (
    device_link_approval_public_key is null
    or device_link_approval_public_key ~ '^[A-Za-z0-9_-]{43}$'
  );

create or replace function public.rim_e2e_relay_set_primary_device_link_key(
  p_user_id uuid,
  p_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_existing text;
  v_count integer;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_user_id is null or p_public_key is null or p_public_key !~ '^[A-Za-z0-9_-]{43}
    raise exception 'invalid_primary_device_approval_key' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select device_link_approval_public_key
    into v_existing
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and device_id = 1
    and status = 'active'
    and enabled = true
    and registered = true
  for update;

  if not found then
    raise exception 'primary_device_not_active' using errcode = '42501';
  end if;

  select count(*) into v_count
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and status = 'active'
    and enabled = true
    and registered = true;

  if v_count <> 1 then
    raise exception 'primary_device_key_enrollment_requires_single_device' using errcode = '42501';
  end if;

  if v_existing is not null and v_existing <> p_public_key then
    raise exception 'primary_device_approval_key_already_bound' using errcode = '23505';
  end if;

  update public.rim_e2e_relay_devices
  set device_link_approval_public_key = p_public_key
  where user_id = p_user_id and device_id = 1;

  return jsonb_build_object('device_id', 1, 'public_key', p_public_key);
end;
$function$;

revoke all on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  to service_role;

-- Replace the legacy begin RPC. It now requires the active primary device's
-- key to be enrolled and stores the new device's own approval public key.
drop function if exists public.rim_e2e_relay_begin_device_link(uuid,text,text,text);

create function public.rim_e2e_relay_begin_device_link(
  p_user_id uuid,
  p_address text,
  p_x25519_public_key text,
  p_kem_public_key text,
  p_device_link_approval_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_device smallint;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_user_id is null
     or p_address is null or p_address !~ '^[A-Za-z0-9_-]{22}
    raise exception 'invalid_device_link_request' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id
      and d.device_id = 1
      and d.status = 'active'
      and d.enabled = true
      and d.registered = true
      and d.device_link_approval_public_key is not null
  ) then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_identities i
    where i.user_id = p_user_id and i.identity_type = 'aci'
  ) then
    raise exception 'identity_not_found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select slot::smallint into v_device
  from generate_series(2,5) as slots(slot)
  where not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id and d.device_id = slots.slot
  )
  order by slot
  limit 1;

  if v_device is null then
    raise exception 'device_limit_reached' using errcode = '54000';
  end if;

  insert into public.rim_e2e_device_link_requests(
    user_id,device_id,address,x25519_public_key,kem_public_key,
    device_link_approval_public_key,state,created_at,expires_at
  ) values (
    p_user_id,v_device,p_address,p_x25519_public_key,p_kem_public_key,
    p_device_link_approval_public_key,'pending',now(),now()+interval '10 minutes'
  );

  return jsonb_build_object(
    'device_id',v_device,
    'expires_at',extract(epoch from now()+interval '10 minutes')*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  to service_role;

drop function if exists public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text);

create function public.rim_e2e_relay_approve_device_link(
  p_user_id uuid,
  p_address text,
  p_envelope text,
  p_link_token_hash text,
  p_approval_signature text,
  p_approval_device_id smallint,
  p_approval_device_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
  v_primary_key text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_approval_device_id <> 1
     or p_approval_device_public_key !~ '^[A-Za-z0-9_-]{43}

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or p_envelope is null or length(p_envelope) > 400000
     or p_link_token_hash is null or length(p_link_token_hash) <> 64
     or p_approval_signature is null or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_user_id is null or p_device_type is null or p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if p_user_id is null or p_address is null or not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_proof' using errcode = '42501';
  end if;

  select d.device_link_approval_public_key
    into v_primary_key
  from public.rim_e2e_relay_devices d
  where d.user_id = p_user_id
    and d.device_id = 1
    and d.status = 'active'
    and d.enabled = true
    and d.registered = true
  for share;

  if not found or v_primary_key is null then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;
  if v_primary_key is distinct from p_approval_device_public_key then
    raise exception 'primary_device_approval_key_mismatch' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_key' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select device_link_approval_public_key
    into v_existing
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and device_id = 1
    and status = 'active'
    and enabled = true
    and registered = true
  for update;

  if not found then
    raise exception 'primary_device_not_active' using errcode = '42501';
  end if;

  select count(*) into v_count
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and status = 'active'
    and enabled = true
    and registered = true;

  if v_count <> 1 then
    raise exception 'primary_device_key_enrollment_requires_single_device' using errcode = '42501';
  end if;

  if v_existing is not null and v_existing <> p_public_key then
    raise exception 'primary_device_approval_key_already_bound' using errcode = '23505';
  end if;

  update public.rim_e2e_relay_devices
  set device_link_approval_public_key = p_public_key
  where user_id = p_user_id and device_id = 1;

  return jsonb_build_object('device_id', 1, 'public_key', p_public_key);
end;
$function$;

revoke all on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  to service_role;

-- Replace the legacy begin RPC. It now requires the active primary device's
-- key to be enrolled and stores the new device's own approval public key.
drop function if exists public.rim_e2e_relay_begin_device_link(uuid,text,text,text);

create function public.rim_e2e_relay_begin_device_link(
  p_user_id uuid,
  p_address text,
  p_x25519_public_key text,
  p_kem_public_key text,
  p_device_link_approval_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_device smallint;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_user_id is null
     or p_address !~ '^[A-Za-z0-9_-]{22}$'
     or length(p_x25519_public_key) > 64
     or length(p_kem_public_key) > 2048
     or p_device_link_approval_public_key !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid_device_link_request' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id
      and d.device_id = 1
      and d.status = 'active'
      and d.enabled = true
      and d.registered = true
      and d.device_link_approval_public_key is not null
  ) then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_identities i
    where i.user_id = p_user_id and i.identity_type = 'aci'
  ) then
    raise exception 'identity_not_found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select slot::smallint into v_device
  from generate_series(2,5) as slots(slot)
  where not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id and d.device_id = slots.slot
  )
  order by slot
  limit 1;

  if v_device is null then
    raise exception 'device_limit_reached' using errcode = '54000';
  end if;

  insert into public.rim_e2e_device_link_requests(
    user_id,device_id,address,x25519_public_key,kem_public_key,
    device_link_approval_public_key,state,created_at,expires_at
  ) values (
    p_user_id,v_device,p_address,p_x25519_public_key,p_kem_public_key,
    p_device_link_approval_public_key,'pending',now(),now()+interval '10 minutes'
  );

  return jsonb_build_object(
    'device_id',v_device,
    'expires_at',extract(epoch from now()+interval '10 minutes')*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  to service_role;

drop function if exists public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text);

create function public.rim_e2e_relay_approve_device_link(
  p_user_id uuid,
  p_address text,
  p_envelope text,
  p_link_token_hash text,
  p_approval_signature text,
  p_approval_device_id smallint,
  p_approval_device_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
  v_primary_key text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_approval_device_id <> 1
     or p_approval_device_public_key !~ '^[A-Za-z0-9_-]{43}

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_proof' using errcode = '42501';
  end if;

  select d.device_link_approval_public_key
    into v_primary_key
  from public.rim_e2e_relay_devices d
  where d.user_id = p_user_id
    and d.device_id = 1
    and d.status = 'active'
    and d.enabled = true
    and d.registered = true
  for share;

  if not found or v_primary_key is null then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;
  if v_primary_key <> p_approval_device_public_key then
    raise exception 'primary_device_approval_key_mismatch' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;

     or p_x25519_public_key is null or length(p_x25519_public_key) > 64
     or p_kem_public_key is null or length(p_kem_public_key) > 2048
     or p_device_link_approval_public_key is null
     or p_device_link_approval_public_key !~ '^[A-Za-z0-9_-]{43}
    raise exception 'invalid_device_link_request' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id
      and d.device_id = 1
      and d.status = 'active'
      and d.enabled = true
      and d.registered = true
      and d.device_link_approval_public_key is not null
  ) then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_identities i
    where i.user_id = p_user_id and i.identity_type = 'aci'
  ) then
    raise exception 'identity_not_found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select slot::smallint into v_device
  from generate_series(2,5) as slots(slot)
  where not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id and d.device_id = slots.slot
  )
  order by slot
  limit 1;

  if v_device is null then
    raise exception 'device_limit_reached' using errcode = '54000';
  end if;

  insert into public.rim_e2e_device_link_requests(
    user_id,device_id,address,x25519_public_key,kem_public_key,
    device_link_approval_public_key,state,created_at,expires_at
  ) values (
    p_user_id,v_device,p_address,p_x25519_public_key,p_kem_public_key,
    p_device_link_approval_public_key,'pending',now(),now()+interval '10 minutes'
  );

  return jsonb_build_object(
    'device_id',v_device,
    'expires_at',extract(epoch from now()+interval '10 minutes')*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  to service_role;

drop function if exists public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text);

create function public.rim_e2e_relay_approve_device_link(
  p_user_id uuid,
  p_address text,
  p_envelope text,
  p_link_token_hash text,
  p_approval_signature text,
  p_approval_device_id smallint,
  p_approval_device_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
  v_primary_key text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_approval_device_id <> 1
     or p_approval_device_public_key !~ '^[A-Za-z0-9_-]{43}

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_proof' using errcode = '42501';
  end if;

  select d.device_link_approval_public_key
    into v_primary_key
  from public.rim_e2e_relay_devices d
  where d.user_id = p_user_id
    and d.device_id = 1
    and d.status = 'active'
    and d.enabled = true
    and d.registered = true
  for share;

  if not found or v_primary_key is null then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;
  if v_primary_key <> p_approval_device_public_key then
    raise exception 'primary_device_approval_key_mismatch' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_key' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select device_link_approval_public_key
    into v_existing
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and device_id = 1
    and status = 'active'
    and enabled = true
    and registered = true
  for update;

  if not found then
    raise exception 'primary_device_not_active' using errcode = '42501';
  end if;

  select count(*) into v_count
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and status = 'active'
    and enabled = true
    and registered = true;

  if v_count <> 1 then
    raise exception 'primary_device_key_enrollment_requires_single_device' using errcode = '42501';
  end if;

  if v_existing is not null and v_existing <> p_public_key then
    raise exception 'primary_device_approval_key_already_bound' using errcode = '23505';
  end if;

  update public.rim_e2e_relay_devices
  set device_link_approval_public_key = p_public_key
  where user_id = p_user_id and device_id = 1;

  return jsonb_build_object('device_id', 1, 'public_key', p_public_key);
end;
$function$;

revoke all on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  to service_role;

-- Replace the legacy begin RPC. It now requires the active primary device's
-- key to be enrolled and stores the new device's own approval public key.
drop function if exists public.rim_e2e_relay_begin_device_link(uuid,text,text,text);

create function public.rim_e2e_relay_begin_device_link(
  p_user_id uuid,
  p_address text,
  p_x25519_public_key text,
  p_kem_public_key text,
  p_device_link_approval_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_device smallint;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_user_id is null
     or p_address !~ '^[A-Za-z0-9_-]{22}$'
     or length(p_x25519_public_key) > 64
     or length(p_kem_public_key) > 2048
     or p_device_link_approval_public_key !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid_device_link_request' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id
      and d.device_id = 1
      and d.status = 'active'
      and d.enabled = true
      and d.registered = true
      and d.device_link_approval_public_key is not null
  ) then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_identities i
    where i.user_id = p_user_id and i.identity_type = 'aci'
  ) then
    raise exception 'identity_not_found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select slot::smallint into v_device
  from generate_series(2,5) as slots(slot)
  where not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id and d.device_id = slots.slot
  )
  order by slot
  limit 1;

  if v_device is null then
    raise exception 'device_limit_reached' using errcode = '54000';
  end if;

  insert into public.rim_e2e_device_link_requests(
    user_id,device_id,address,x25519_public_key,kem_public_key,
    device_link_approval_public_key,state,created_at,expires_at
  ) values (
    p_user_id,v_device,p_address,p_x25519_public_key,p_kem_public_key,
    p_device_link_approval_public_key,'pending',now(),now()+interval '10 minutes'
  );

  return jsonb_build_object(
    'device_id',v_device,
    'expires_at',extract(epoch from now()+interval '10 minutes')*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  to service_role;

drop function if exists public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text);

create function public.rim_e2e_relay_approve_device_link(
  p_user_id uuid,
  p_address text,
  p_envelope text,
  p_link_token_hash text,
  p_approval_signature text,
  p_approval_device_id smallint,
  p_approval_device_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
  v_primary_key text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_approval_device_id <> 1
     or p_approval_device_public_key !~ '^[A-Za-z0-9_-]{43}

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_proof' using errcode = '42501';
  end if;

  select d.device_link_approval_public_key
    into v_primary_key
  from public.rim_e2e_relay_devices d
  where d.user_id = p_user_id
    and d.device_id = 1
    and d.status = 'active'
    and d.enabled = true
    and d.registered = true
  for share;

  if not found or v_primary_key is null then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;
  if v_primary_key <> p_approval_device_public_key then
    raise exception 'primary_device_approval_key_mismatch' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_device_link_request' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id
      and d.device_id = 1
      and d.status = 'active'
      and d.enabled = true
      and d.registered = true
      and d.device_link_approval_public_key is not null
  ) then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_identities i
    where i.user_id = p_user_id and i.identity_type = 'aci'
  ) then
    raise exception 'identity_not_found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select slot::smallint into v_device
  from generate_series(2,5) as slots(slot)
  where not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id and d.device_id = slots.slot
  )
  order by slot
  limit 1;

  if v_device is null then
    raise exception 'device_limit_reached' using errcode = '54000';
  end if;

  insert into public.rim_e2e_device_link_requests(
    user_id,device_id,address,x25519_public_key,kem_public_key,
    device_link_approval_public_key,state,created_at,expires_at
  ) values (
    p_user_id,v_device,p_address,p_x25519_public_key,p_kem_public_key,
    p_device_link_approval_public_key,'pending',now(),now()+interval '10 minutes'
  );

  return jsonb_build_object(
    'device_id',v_device,
    'expires_at',extract(epoch from now()+interval '10 minutes')*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  to service_role;

drop function if exists public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text);

create function public.rim_e2e_relay_approve_device_link(
  p_user_id uuid,
  p_address text,
  p_envelope text,
  p_link_token_hash text,
  p_approval_signature text,
  p_approval_device_id smallint,
  p_approval_device_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
  v_primary_key text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_approval_device_id <> 1
     or p_approval_device_public_key !~ '^[A-Za-z0-9_-]{43}

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_proof' using errcode = '42501';
  end if;

  select d.device_link_approval_public_key
    into v_primary_key
  from public.rim_e2e_relay_devices d
  where d.user_id = p_user_id
    and d.device_id = 1
    and d.status = 'active'
    and d.enabled = true
    and d.registered = true
  for share;

  if not found or v_primary_key is null then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;
  if v_primary_key <> p_approval_device_public_key then
    raise exception 'primary_device_approval_key_mismatch' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_key' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select device_link_approval_public_key
    into v_existing
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and device_id = 1
    and status = 'active'
    and enabled = true
    and registered = true
  for update;

  if not found then
    raise exception 'primary_device_not_active' using errcode = '42501';
  end if;

  select count(*) into v_count
  from public.rim_e2e_relay_devices
  where user_id = p_user_id
    and status = 'active'
    and enabled = true
    and registered = true;

  if v_count <> 1 then
    raise exception 'primary_device_key_enrollment_requires_single_device' using errcode = '42501';
  end if;

  if v_existing is not null and v_existing <> p_public_key then
    raise exception 'primary_device_approval_key_already_bound' using errcode = '23505';
  end if;

  update public.rim_e2e_relay_devices
  set device_link_approval_public_key = p_public_key
  where user_id = p_user_id and device_id = 1;

  return jsonb_build_object('device_id', 1, 'public_key', p_public_key);
end;
$function$;

revoke all on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_set_primary_device_link_key(uuid,text)
  to service_role;

-- Replace the legacy begin RPC. It now requires the active primary device's
-- key to be enrolled and stores the new device's own approval public key.
drop function if exists public.rim_e2e_relay_begin_device_link(uuid,text,text,text);

create function public.rim_e2e_relay_begin_device_link(
  p_user_id uuid,
  p_address text,
  p_x25519_public_key text,
  p_kem_public_key text,
  p_device_link_approval_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_device smallint;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_user_id is null
     or p_address !~ '^[A-Za-z0-9_-]{22}$'
     or length(p_x25519_public_key) > 64
     or length(p_kem_public_key) > 2048
     or p_device_link_approval_public_key !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid_device_link_request' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id
      and d.device_id = 1
      and d.status = 'active'
      and d.enabled = true
      and d.registered = true
      and d.device_link_approval_public_key is not null
  ) then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.rim_e2e_relay_identities i
    where i.user_id = p_user_id and i.identity_type = 'aci'
  ) then
    raise exception 'identity_not_found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select slot::smallint into v_device
  from generate_series(2,5) as slots(slot)
  where not exists (
    select 1 from public.rim_e2e_relay_devices d
    where d.user_id = p_user_id and d.device_id = slots.slot
  )
  order by slot
  limit 1;

  if v_device is null then
    raise exception 'device_limit_reached' using errcode = '54000';
  end if;

  insert into public.rim_e2e_device_link_requests(
    user_id,device_id,address,x25519_public_key,kem_public_key,
    device_link_approval_public_key,state,created_at,expires_at
  ) values (
    p_user_id,v_device,p_address,p_x25519_public_key,p_kem_public_key,
    p_device_link_approval_public_key,'pending',now(),now()+interval '10 minutes'
  );

  return jsonb_build_object(
    'device_id',v_device,
    'expires_at',extract(epoch from now()+interval '10 minutes')*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text,text)
  to service_role;

drop function if exists public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text);

create function public.rim_e2e_relay_approve_device_link(
  p_user_id uuid,
  p_address text,
  p_envelope text,
  p_link_token_hash text,
  p_approval_signature text,
  p_approval_device_id smallint,
  p_approval_device_public_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
  v_primary_key text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_approval_device_id <> 1
     or p_approval_device_public_key !~ '^[A-Za-z0-9_-]{43}

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text,smallint,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
 then
    raise exception 'invalid_primary_device_approval_proof' using errcode = '42501';
  end if;

  select d.device_link_approval_public_key
    into v_primary_key
  from public.rim_e2e_relay_devices d
  where d.user_id = p_user_id
    and d.device_id = 1
    and d.status = 'active'
    and d.enabled = true
    and d.registered = true
  for share;

  if not found or v_primary_key is null then
    raise exception 'primary_device_approval_key_required' using errcode = '42501';
  end if;
  if v_primary_key <> p_approval_device_public_key then
    raise exception 'primary_device_approval_key_mismatch' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address
  for update;

  if not found or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'device_link_request_expired' using errcode = 'P0002';
  end if;

  if v_row.device_link_approval_public_key is null
     or length(p_envelope) > 400000
     or length(p_link_token_hash) <> 64
     or length(p_approval_signature) <> 86 then
    raise exception 'invalid_device_link_approval' using errcode = '22023';
  end if;

  update public.rim_e2e_device_link_requests
  set envelope = p_envelope,
      link_token_hash = p_link_token_hash,
      approval_signature = p_approval_signature,
      state = 'approved',
      approved_at = now()
  where id = v_row.id;

  return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end;
$function$;

revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
  p_user_id uuid,
  p_requested_device_id smallint,
  p_device_type text,
  p_encrypted_device_name text,
  p_link_token_hash text
) returns smallint
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_link public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if p_device_type not in ('mobile','desktop','tablet','web') then
    raise exception 'invalid_device_type' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  select * into v_link
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id
    and device_id = p_requested_device_id
    and state = 'approved'
    and expires_at > now()
    and link_token_hash = p_link_token_hash
  for update;

  if not found then
    raise exception 'secondary_device_requires_link_approval' using errcode = '42501';
  end if;
  if v_link.device_link_approval_public_key is null then
    raise exception 'linked_device_approval_key_missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.rim_e2e_relay_devices
    where user_id = p_user_id and device_id = p_requested_device_id
  ) then
    raise exception 'device_slot_already_used' using errcode = '23505';
  end if;

  insert into public.rim_e2e_relay_devices(
    user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at,
    registered,device_link_approval_public_key
  ) values (
    p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now(),
    false,v_link.device_link_approval_public_key
  );

  update public.rim_e2e_device_link_requests
  set state = 'redeemed', redeemed_at = now()
  where id = v_link.id;

  return p_requested_device_id;
end;
$function$;

revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text)
  to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(
  p_user_id uuid,
  p_address text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_row public.rim_e2e_device_link_requests%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;

  select * into v_row
  from public.rim_e2e_device_link_requests
  where user_id = p_user_id and address = p_address;

  if not found or v_row.expires_at <= now() or v_row.state not in ('pending','approved') then
    raise exception 'device_link_request_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'device_id',v_row.device_id,
    'address',v_row.address,
    'x25519_public_key',v_row.x25519_public_key,
    'kem_public_key',v_row.kem_public_key,
    'device_link_approval_public_key',v_row.device_link_approval_public_key,
    'envelope',v_row.envelope,
    'state',v_row.state,
    'expires_at',extract(epoch from v_row.expires_at)*1000
  );
end;
$function$;

revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  from public, anon, authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text)
  to service_role;
