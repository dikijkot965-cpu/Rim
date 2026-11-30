-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create table if not exists public.rim_e2e_device_link_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id smallint not null check(device_id between 2 and 5),
  address text not null unique check(address ~ '^[A-Za-z0-9_-]{22}$'),
  x25519_public_key text not null,
  kem_public_key text not null,
  envelope text,
  link_token_hash text,
  approval_signature text,
  state text not null default 'pending' check(state in ('pending','approved','redeemed','expired','cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '10 minutes',
  approved_at timestamptz,
  redeemed_at timestamptz,
  check(char_length(x25519_public_key)<=64),
  check(char_length(kem_public_key)<=2048),
  check(envelope is null or char_length(envelope)<=400000),
  check(link_token_hash is null or char_length(link_token_hash)=64)
);
create index if not exists rim_e2e_device_link_user_recent_idx on public.rim_e2e_device_link_requests(user_id,created_at desc);
alter table public.rim_e2e_device_link_requests enable row level security;
revoke all on public.rim_e2e_device_link_requests from anon,authenticated;

create or replace function public.rim_e2e_relay_begin_device_link(
 p_user_id uuid,p_address text,p_x25519_public_key text,p_kem_public_key text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_device smallint;
begin
 if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501'; end if;
 if p_user_id is null or p_address !~ '^[A-Za-z0-9_-]{22}$' or length(p_x25519_public_key)>64 or length(p_kem_public_key)>2048 then
  raise exception 'invalid_device_link_request' using errcode='22023';
 end if;
 if not exists(select 1 from public.rim_e2e_relay_devices d where d.user_id=p_user_id and d.status='active' and d.enabled and d.registered) then
  raise exception 'active_registered_device_required' using errcode='42501';
 end if;
 if not exists(select 1 from public.rim_e2e_relay_identities i where i.user_id=p_user_id and i.identity_type='aci') then
  raise exception 'identity_not_found' using errcode='P0002';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,0));
 select slot::smallint into v_device from generate_series(2,5) as slots(slot)
 where not exists(select 1 from public.rim_e2e_relay_devices d where d.user_id=p_user_id and d.device_id=slots.slot)
 order by slot limit 1;
 if v_device is null then raise exception 'device_limit_reached' using errcode='54000'; end if;
 insert into public.rim_e2e_device_link_requests(user_id,device_id,address,x25519_public_key,kem_public_key,state,created_at,expires_at)
 values(p_user_id,v_device,p_address,p_x25519_public_key,p_kem_public_key,'pending',now(),now()+interval '10 minutes');
 return jsonb_build_object('device_id',v_device,'expires_at',extract(epoch from now()+interval '10 minutes')*1000);
end $$;
revoke all on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.rim_e2e_relay_begin_device_link(uuid,text,text,text) to service_role;

create or replace function public.rim_e2e_relay_approve_device_link(
 p_user_id uuid,p_address text,p_envelope text,p_link_token_hash text,p_approval_signature text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_row public.rim_e2e_device_link_requests%rowtype;
begin
 if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501'; end if;
 select * into v_row from public.rim_e2e_device_link_requests where user_id=p_user_id and address=p_address for update;
 if not found or v_row.state<>'pending' or v_row.expires_at<=now() then raise exception 'device_link_request_expired' using errcode='P0002'; end if;
 if length(p_envelope)>400000 or length(p_link_token_hash)<>64 or length(p_approval_signature)>128 then raise exception 'invalid_device_link_approval' using errcode='22023'; end if;
 update public.rim_e2e_device_link_requests set envelope=p_envelope,link_token_hash=p_link_token_hash,
  approval_signature=p_approval_signature,state='approved',approved_at=now()
 where id=v_row.id;
 return jsonb_build_object('device_id',v_row.device_id,'state','approved');
end $$;
revoke all on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.rim_e2e_relay_approve_device_link(uuid,text,text,text,text) to service_role;

create or replace function public.rim_e2e_relay_register_linked_device(
 p_user_id uuid,p_requested_device_id smallint,p_device_type text,p_encrypted_device_name text,p_link_token_hash text
) returns smallint language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_link public.rim_e2e_device_link_requests%rowtype;
begin
 if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501'; end if;
 if p_device_type not in ('mobile','desktop','tablet','web') then raise exception 'invalid_device_type' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,0));
 select * into v_link from public.rim_e2e_device_link_requests
  where user_id=p_user_id and device_id=p_requested_device_id and state='approved'
    and expires_at>now() and link_token_hash=p_link_token_hash
  for update;
 if not found then raise exception 'secondary_device_requires_link_approval' using errcode='42501'; end if;
 if exists(select 1 from public.rim_e2e_relay_devices where user_id=p_user_id and device_id=p_requested_device_id) then
  raise exception 'device_slot_already_used' using errcode='23505';
 end if;
 insert into public.rim_e2e_relay_devices(user_id,device_id,device_type,encrypted_device_name,status,enabled,linked_at)
 values(p_user_id,p_requested_device_id,p_device_type,p_encrypted_device_name,'active',true,now());
 update public.rim_e2e_device_link_requests set state='redeemed',redeemed_at=now() where id=v_link.id;
 return p_requested_device_id;
end $$;
revoke all on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text) from public,anon,authenticated;
grant execute on function public.rim_e2e_relay_register_linked_device(uuid,smallint,text,text,text) to service_role;

create or replace function public.rim_e2e_relay_get_device_link_request(p_user_id uuid,p_address text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_row public.rim_e2e_device_link_requests%rowtype;
begin
 if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501'; end if;
 select * into v_row from public.rim_e2e_device_link_requests where user_id=p_user_id and address=p_address;
 if not found or v_row.expires_at<=now() or v_row.state not in ('pending','approved') then raise exception 'device_link_request_not_found' using errcode='P0002'; end if;
 return jsonb_build_object('device_id',v_row.device_id,'address',v_row.address,'x25519_public_key',v_row.x25519_public_key,'kem_public_key',v_row.kem_public_key,'envelope',v_row.envelope,'state',v_row.state,'expires_at',extract(epoch from v_row.expires_at)*1000);
end $$;
revoke all on function public.rim_e2e_relay_get_device_link_request(uuid,text) from public,anon,authenticated;
grant execute on function public.rim_e2e_relay_get_device_link_request(uuid,text) to service_role;
