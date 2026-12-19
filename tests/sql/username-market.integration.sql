\set ON_ERROR_STOP on
-- Disposable PostgreSQL integration test. Runs after financial-core,
-- user-owned-currencies and channel-securities fixtures in the same test DB.

create table if not exists public.profiles(
 id uuid primary key references auth.users(id) on delete cascade,
 username text not null check(username=lower(username) and username~'^[a-z0-9_]{3,24}
alter table public.channels add column if not exists username text;
insert into public.channels(id,owner_id,title)
values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000002','Username Registry Test Channel')
on conflict(id) do nothing;

create table if not exists public.rim_bots(
 id uuid primary key default gen_random_uuid(),owner_id uuid references auth.users(id),
 bot_user_id uuid references auth.users(id),username text not null,display_name text not null,
 description text not null,token_hash text not null,is_active boolean not null default true,
 commands jsonb not null default '[]'::jsonb,created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),avatar_path text,short_description text not null default ''
);
create table if not exists public.rim_rin_bot_registry(
 id boolean primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists public.rim_system_bot_registry(
 bot_key text primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,avatar_path text,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);

-- Deterministic, unique fixture identities. One deliberately collides with a bot
-- handle so the migration must quarantine it instead of treating it as available.
update public.profiles set username='market_conflict_001'
 where id='00000000-0000-4000-8000-000000000001';
update public.profiles set username='market_seller_001'
 where id='00000000-0000-4000-8000-000000000002';
update public.profiles set username='market_buyer_001'
 where id='00000000-0000-4000-8000-000000000003';
insert into public.rim_bots(id,owner_id,bot_user_id,username,display_name,description,token_hash,is_active,commands,short_description)
values('00000000-0000-4000-8000-000000000099',
 '00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000002',
 'market_conflict_001','Username fixture bot','Disposable namespace collision fixture',
 'username-market-fixture-token-hash',true,'[]'::jsonb,'fixture')
on conflict(id) do nothing;
insert into public.app_user_roles(user_id,role)
values('00000000-0000-4000-8000-000000000001','superadmin')
on conflict do nothing;

\i supabase/archive/unapplied/20261220160000_rim_username_market_v1.sql

set role authenticated;
do $username_market$
declare
 u1 constant uuid:='00000000-0000-4000-8000-000000000001';
 u2 constant uuid:='00000000-0000-4000-8000-000000000002';
 u3 constant uuid:='00000000-0000-4000-8000-000000000003';
 v_seller_handle text; v_listing uuid; v_second_listing uuid; v_platform_listing uuid;
 v_result jsonb; v_replay jsonb; v_seller_before bigint; v_seller_after bigint;
 v_buyer_before bigint; v_buyer_after bigint; v_owner_before bigint; v_owner_after bigint;
 v_channel_id uuid; v_conflicts integer;
begin
 select count(*) into v_conflicts from rim_private.username_registry_conflicts where handle='market_conflict_001';
 if v_conflicts<>1 then raise exception 'cross-namespace duplicate was not quarantined'; end if;
 if exists(select 1 from rim_private.username_registry where handle='market_conflict_001') then
  raise exception 'conflicted handle was inserted into tradable registry';
 end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_conflict_001',1000,'USR2');
  raise exception 'admin listed a conflicted handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_seller_001',1000,'USR2');
  raise exception 'admin listed an occupied profile handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('admin',1000,'USR2');
  raise exception 'admin listed a reserved platform handle';
 exception when unique_violation then null; end;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select username into v_seller_handle from public.profiles where id=u2;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_before;
 v_result:=public.rim_username_market_create_listing(v_seller_handle,'market_seller_alt_001',1000,'USR2');
 v_listing:=(v_result->>'listing_id')::uuid;
 if (select username from public.profiles where id=u2)<>'market_seller_alt_001' then
  raise exception 'seller replacement username was not applied atomically';
 end if;
 if not exists(select 1 from rim_private.username_registry where handle=v_seller_handle and status='listed' and entity_id=v_listing) then
  raise exception 'listed handle was not reserved by its listing';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_before;
 v_result:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if v_result->>'status'<>'sold' or v_result->>'handle'<>v_seller_handle then
  raise exception 'user-to-user username purchase failed: %',v_result;
 end if;
 if (select username from public.profiles where id=u3)<>v_seller_handle then
  raise exception 'buyer did not receive purchased username';
 end if;
 v_replay:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if (v_replay->>'replayed')::boolean is distinct from true then
  raise exception 'username purchase idempotency replay failed: %',v_replay;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-1000 then raise exception 'buyer was charged more than once or wrong amount'; end if;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_after;
 if v_seller_after<>v_seller_before+1000 then raise exception 'seller did not receive exact sale proceeds'; end if;
 v_result:=public.rim_username_market_create_listing('market_seller_alt_001','market_seller_alt_002',500,'USR2');
 v_second_listing:=(v_result->>'listing_id')::uuid;
 v_result:=public.rim_username_market_cancel_listing(v_second_listing);
 if v_result->>'status'<>'cancelled' or not exists(
  select 1 from rim_private.username_registry where handle='market_seller_alt_001' and status='unclaimed'
 ) then raise exception 'listing cancellation did not release the handle'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_before;
 v_result:=public.rim_username_market_admin_list_unclaimed('market_platform_001',1500,'USR2');
 v_platform_listing:=(v_result->>'listing_id')::uuid;
 if not exists(select 1 from rim_private.username_registry where handle='market_platform_001' and status='listed') then
  raise exception 'platform inventory listing did not reserve the unclaimed handle';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 v_result:=public.rim_username_market_buy(v_platform_listing,'username-platform-buy-0001');
 if v_result->>'status'<>'sold' or (select username from public.profiles where id=u3)<>'market_platform_001' then
  raise exception 'platform username purchase failed: %',v_result;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-2500 then raise exception 'platform purchase debit incorrect'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_after;
 if v_owner_after<>v_owner_before+1500 then raise exception 'platform owner did not receive listing proceeds'; end if;

 -- Channel names share the global namespace with profile handles.
 select id into v_channel_id from public.channels where id='00000000-0000-4000-8000-000000000101';
 if v_channel_id is not null then
  update public.channels set username='market_channel_001' where id=v_channel_id;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  begin
   update public.profiles set username='market_channel_001' where id=u3;
   raise exception 'cross-namespace profile/channel collision was accepted';
  exception when unique_violation then null; end;
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_nonadmin_001',1000,'USR2');
  raise exception 'non-admin created platform inventory';
 exception when insufficient_privilege then null; end;
end
$username_market$;
reset role;

do $username_market_audit$
declare v_bad integer;
begin
 select count(*) into v_bad from rim_private.username_market_listings
  where status='sold' and (buyer_user_id is null or financial_transaction_id is null or sold_at is null);
 if v_bad<>0 then raise exception 'sold username listing missing settlement metadata'; end if;
 if exists(select 1 from rim_private.username_registry r
  join rim_private.username_market_listings l on l.id=r.entity_id
  where r.status='listed' and r.entity_type='listing' and l.status<>'active') then
  raise exception 'orphaned username listing registry entry';
 end if;
 if has_table_privilege('authenticated','rim_private.username_registry','select')
  or has_table_privilege('authenticated','rim_private.username_market_listings','select') then
  raise exception 'authenticated role can read private username market tables directly';
 end if;
end
$username_market_audit$;
),
 display_name text not null default '',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower_uidx on public.profiles(lower(username));
insert into public.profiles(id,username,display_name) values
 ('00000000-0000-4000-8000-000000000001','market_owner_seed','Market owner'),
 ('00000000-0000-4000-8000-000000000002','market_seller_seed','Market seller'),
 ('00000000-0000-4000-8000-000000000003','market_buyer_seed','Market buyer')
on conflict(id) do update set username=excluded.username,display_name=excluded.display_name;

create table if not exists public.channels(
 id uuid primary key,owner_id uuid not null references auth.users(id) on delete restrict,
 title text not null,created_at timestamptz not null default now()
);
alter table public.channels add column if not exists username text;
insert into public.channels(id,owner_id,title)
values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000002','Username Registry Test Channel')
on conflict(id) do nothing;

create table if not exists public.rim_bots(
 id uuid primary key default gen_random_uuid(),owner_id uuid references auth.users(id),
 bot_user_id uuid references auth.users(id),username text not null,display_name text not null,
 description text not null,token_hash text not null,is_active boolean not null default true,
 commands jsonb not null default '[]'::jsonb,created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),avatar_path text,short_description text not null default ''
);
create table if not exists public.rim_rin_bot_registry(
 id boolean primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists public.rim_system_bot_registry(
 bot_key text primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,avatar_path text,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);

-- Deterministic, unique fixture identities. One deliberately collides with a bot
-- handle so the migration must quarantine it instead of treating it as available.
update public.profiles set username='market_conflict_001'
 where id='00000000-0000-4000-8000-000000000001';
update public.profiles set username='market_seller_001'
 where id='00000000-0000-4000-8000-000000000002';
update public.profiles set username='market_buyer_001'
 where id='00000000-0000-4000-8000-000000000003';
insert into public.rim_bots(id,owner_id,bot_user_id,username,display_name,description,token_hash,is_active,commands,short_description)
values('00000000-0000-4000-8000-000000000099',
 '00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000002',
 'market_conflict_001','Username fixture bot','Disposable namespace collision fixture',
 'username-market-fixture-token-hash',true,'[]'::jsonb,'fixture')
on conflict(id) do nothing;
insert into public.app_user_roles(user_id,role)
values('00000000-0000-4000-8000-000000000001','superadmin')
on conflict do nothing;

\i supabase/archive/unapplied/20261220160000_rim_username_market_v1.sql

set role authenticated;
do $username_market$
declare
 u1 constant uuid:='00000000-0000-4000-8000-000000000001';
 u2 constant uuid:='00000000-0000-4000-8000-000000000002';
 u3 constant uuid:='00000000-0000-4000-8000-000000000003';
 v_seller_handle text; v_listing uuid; v_second_listing uuid; v_platform_listing uuid;
 v_result jsonb; v_replay jsonb; v_seller_before bigint; v_seller_after bigint;
 v_buyer_before bigint; v_buyer_after bigint; v_owner_before bigint; v_owner_after bigint;
 v_channel_id uuid; v_conflicts integer;
begin
 select count(*) into v_conflicts from rim_private.username_registry_conflicts where handle='market_conflict_001';
 if v_conflicts<>1 then raise exception 'cross-namespace duplicate was not quarantined'; end if;
 if exists(select 1 from rim_private.username_registry where handle='market_conflict_001') then
  raise exception 'conflicted handle was inserted into tradable registry';
 end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_conflict_001',1000,'USR2');
  raise exception 'admin listed a conflicted handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_seller_001',1000,'USR2');
  raise exception 'admin listed an occupied profile handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('admin',1000,'USR2');
  raise exception 'admin listed a reserved platform handle';
 exception when unique_violation then null; end;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select username into v_seller_handle from public.profiles where id=u2;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_before;
 v_result:=public.rim_username_market_create_listing(v_seller_handle,'market_seller_alt_001',1000,'USR2');
 v_listing:=(v_result->>'listing_id')::uuid;
 if (select username from public.profiles where id=u2)<>'market_seller_alt_001' then
  raise exception 'seller replacement username was not applied atomically';
 end if;
 if not exists(select 1 from rim_private.username_registry where handle=v_seller_handle and status='listed' and entity_id=v_listing) then
  raise exception 'listed handle was not reserved by its listing';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_before;
 v_result:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if v_result->>'status'<>'sold' or v_result->>'handle'<>v_seller_handle then
  raise exception 'user-to-user username purchase failed: %',v_result;
 end if;
 if (select username from public.profiles where id=u3)<>v_seller_handle then
  raise exception 'buyer did not receive purchased username';
 end if;
 v_replay:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if (v_replay->>'replayed')::boolean is distinct from true then
  raise exception 'username purchase idempotency replay failed: %',v_replay;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-1000 then raise exception 'buyer was charged more than once or wrong amount'; end if;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_after;
 if v_seller_after<>v_seller_before+1000 then raise exception 'seller did not receive exact sale proceeds'; end if;
 v_result:=public.rim_username_market_create_listing('market_seller_alt_001','market_seller_alt_002',500,'USR2');
 v_second_listing:=(v_result->>'listing_id')::uuid;
 v_result:=public.rim_username_market_cancel_listing(v_second_listing);
 if v_result->>'status'<>'cancelled' or not exists(
  select 1 from rim_private.username_registry where handle='market_seller_alt_001' and status='unclaimed'
 ) then raise exception 'listing cancellation did not release the handle'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_before;
 v_result:=public.rim_username_market_admin_list_unclaimed('market_platform_001',1500,'USR2');
 v_platform_listing:=(v_result->>'listing_id')::uuid;
 if not exists(select 1 from rim_private.username_registry where handle='market_platform_001' and status='listed') then
  raise exception 'platform inventory listing did not reserve the unclaimed handle';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 v_result:=public.rim_username_market_buy(v_platform_listing,'username-platform-buy-0001');
 if v_result->>'status'<>'sold' or (select username from public.profiles where id=u3)<>'market_platform_001' then
  raise exception 'platform username purchase failed: %',v_result;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-2500 then raise exception 'platform purchase debit incorrect'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_after;
 if v_owner_after<>v_owner_before+1500 then raise exception 'platform owner did not receive listing proceeds'; end if;

 -- Channel names share the global namespace with profile handles.
 select id into v_channel_id from public.channels where id='00000000-0000-4000-8000-000000000101';
 if v_channel_id is not null then
  update public.channels set username='market_channel_001' where id=v_channel_id;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  begin
   update public.profiles set username='market_channel_001' where id=u3;
   raise exception 'cross-namespace profile/channel collision was accepted';
  exception when unique_violation then null; end;
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_nonadmin_001',1000,'USR2');
  raise exception 'non-admin created platform inventory';
 exception when insufficient_privilege then null; end;
end
$username_market$;
reset role;

do $username_market_audit$
declare v_bad integer;
begin
 select count(*) into v_bad from rim_private.username_market_listings
  where status='sold' and (buyer_user_id is null or financial_transaction_id is null or sold_at is null);
 if v_bad<>0 then raise exception 'sold username listing missing settlement metadata'; end if;
 if exists(select 1 from rim_private.username_registry r
  join rim_private.username_market_listings l on l.id=r.entity_id
  where r.status='listed' and r.entity_type='listing' and l.status<>'active') then
  raise exception 'orphaned username listing registry entry';
 end if;
 if has_table_privilege('authenticated','rim_private.username_registry','select')
  or has_table_privilege('authenticated','rim_private.username_market_listings','select') then
  raise exception 'authenticated role can read private username market tables directly';
 end if;
end
$username_market_audit$;
)
);
create table if not exists public.channels(
 id uuid primary key,
 owner_id uuid not null references auth.users(id) on delete restrict,
 title text not null,
 created_at timestamptz not null default now()
);
alter table public.channels add column if not exists username text;
insert into public.channels(id,owner_id,title)
values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000002','Username Registry Test Channel')
on conflict(id) do nothing;

create table if not exists public.rim_bots(
 id uuid primary key default gen_random_uuid(),owner_id uuid references auth.users(id),
 bot_user_id uuid references auth.users(id),username text not null,display_name text not null,
 description text not null,token_hash text not null,is_active boolean not null default true,
 commands jsonb not null default '[]'::jsonb,created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),avatar_path text,short_description text not null default ''
);
create table if not exists public.rim_rin_bot_registry(
 id boolean primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists public.rim_system_bot_registry(
 bot_key text primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,avatar_path text,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);

-- Deterministic, unique fixture identities. One deliberately collides with a bot
-- handle so the migration must quarantine it instead of treating it as available.
update public.profiles set username='market_conflict_001'
 where id='00000000-0000-4000-8000-000000000001';
update public.profiles set username='market_seller_001'
 where id='00000000-0000-4000-8000-000000000002';
update public.profiles set username='market_buyer_001'
 where id='00000000-0000-4000-8000-000000000003';
insert into public.rim_bots(id,owner_id,bot_user_id,username,display_name,description,token_hash,is_active,commands,short_description)
values('00000000-0000-4000-8000-000000000099',
 '00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000002',
 'market_conflict_001','Username fixture bot','Disposable namespace collision fixture',
 'username-market-fixture-token-hash',true,'[]'::jsonb,'fixture')
on conflict(id) do nothing;
insert into public.app_user_roles(user_id,role)
values('00000000-0000-4000-8000-000000000001','superadmin')
on conflict do nothing;

\i supabase/archive/unapplied/20261220160000_rim_username_market_v1.sql

set role authenticated;
do $username_market$
declare
 u1 constant uuid:='00000000-0000-4000-8000-000000000001';
 u2 constant uuid:='00000000-0000-4000-8000-000000000002';
 u3 constant uuid:='00000000-0000-4000-8000-000000000003';
 v_seller_handle text; v_listing uuid; v_second_listing uuid; v_platform_listing uuid;
 v_result jsonb; v_replay jsonb; v_seller_before bigint; v_seller_after bigint;
 v_buyer_before bigint; v_buyer_after bigint; v_owner_before bigint; v_owner_after bigint;
 v_channel_id uuid; v_conflicts integer;
begin
 select count(*) into v_conflicts from rim_private.username_registry_conflicts where handle='market_conflict_001';
 if v_conflicts<>1 then raise exception 'cross-namespace duplicate was not quarantined'; end if;
 if exists(select 1 from rim_private.username_registry where handle='market_conflict_001') then
  raise exception 'conflicted handle was inserted into tradable registry';
 end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_conflict_001',1000,'USR2');
  raise exception 'admin listed a conflicted handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_seller_001',1000,'USR2');
  raise exception 'admin listed an occupied profile handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('admin',1000,'USR2');
  raise exception 'admin listed a reserved platform handle';
 exception when unique_violation then null; end;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select username into v_seller_handle from public.profiles where id=u2;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_before;
 v_result:=public.rim_username_market_create_listing(v_seller_handle,'market_seller_alt_001',1000,'USR2');
 v_listing:=(v_result->>'listing_id')::uuid;
 if (select username from public.profiles where id=u2)<>'market_seller_alt_001' then
  raise exception 'seller replacement username was not applied atomically';
 end if;
 if not exists(select 1 from rim_private.username_registry where handle=v_seller_handle and status='listed' and entity_id=v_listing) then
  raise exception 'listed handle was not reserved by its listing';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_before;
 v_result:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if v_result->>'status'<>'sold' or v_result->>'handle'<>v_seller_handle then
  raise exception 'user-to-user username purchase failed: %',v_result;
 end if;
 if (select username from public.profiles where id=u3)<>v_seller_handle then
  raise exception 'buyer did not receive purchased username';
 end if;
 v_replay:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if (v_replay->>'replayed')::boolean is distinct from true then
  raise exception 'username purchase idempotency replay failed: %',v_replay;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-1000 then raise exception 'buyer was charged more than once or wrong amount'; end if;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_after;
 if v_seller_after<>v_seller_before+1000 then raise exception 'seller did not receive exact sale proceeds'; end if;
 v_result:=public.rim_username_market_create_listing('market_seller_alt_001','market_seller_alt_002',500,'USR2');
 v_second_listing:=(v_result->>'listing_id')::uuid;
 v_result:=public.rim_username_market_cancel_listing(v_second_listing);
 if v_result->>'status'<>'cancelled' or not exists(
  select 1 from rim_private.username_registry where handle='market_seller_alt_001' and status='unclaimed'
 ) then raise exception 'listing cancellation did not release the handle'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_before;
 v_result:=public.rim_username_market_admin_list_unclaimed('market_platform_001',1500,'USR2');
 v_platform_listing:=(v_result->>'listing_id')::uuid;
 if not exists(select 1 from rim_private.username_registry where handle='market_platform_001' and status='listed') then
  raise exception 'platform inventory listing did not reserve the unclaimed handle';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 v_result:=public.rim_username_market_buy(v_platform_listing,'username-platform-buy-0001');
 if v_result->>'status'<>'sold' or (select username from public.profiles where id=u3)<>'market_platform_001' then
  raise exception 'platform username purchase failed: %',v_result;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-2500 then raise exception 'platform purchase debit incorrect'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_after;
 if v_owner_after<>v_owner_before+1500 then raise exception 'platform owner did not receive listing proceeds'; end if;

 -- Channel names share the global namespace with profile handles.
 select id into v_channel_id from public.channels where id='00000000-0000-4000-8000-000000000101';
 if v_channel_id is not null then
  update public.channels set username='market_channel_001' where id=v_channel_id;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  begin
   update public.profiles set username='market_channel_001' where id=u3;
   raise exception 'cross-namespace profile/channel collision was accepted';
  exception when unique_violation then null; end;
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_nonadmin_001',1000,'USR2');
  raise exception 'non-admin created platform inventory';
 exception when insufficient_privilege then null; end;
end
$username_market$;
reset role;

do $username_market_audit$
declare v_bad integer;
begin
 select count(*) into v_bad from rim_private.username_market_listings
  where status='sold' and (buyer_user_id is null or financial_transaction_id is null or sold_at is null);
 if v_bad<>0 then raise exception 'sold username listing missing settlement metadata'; end if;
 if exists(select 1 from rim_private.username_registry r
  join rim_private.username_market_listings l on l.id=r.entity_id
  where r.status='listed' and r.entity_type='listing' and l.status<>'active') then
  raise exception 'orphaned username listing registry entry';
 end if;
 if has_table_privilege('authenticated','rim_private.username_registry','select')
  or has_table_privilege('authenticated','rim_private.username_market_listings','select') then
  raise exception 'authenticated role can read private username market tables directly';
 end if;
end
$username_market_audit$;
),
 display_name text not null default '',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower_uidx on public.profiles(lower(username));
insert into public.profiles(id,username,display_name) values
 ('00000000-0000-4000-8000-000000000001','market_owner_seed','Market owner'),
 ('00000000-0000-4000-8000-000000000002','market_seller_seed','Market seller'),
 ('00000000-0000-4000-8000-000000000003','market_buyer_seed','Market buyer')
on conflict(id) do update set username=excluded.username,display_name=excluded.display_name;

create table if not exists public.channels(
 id uuid primary key,owner_id uuid not null references auth.users(id) on delete restrict,
 title text not null,created_at timestamptz not null default now()
);
alter table public.channels add column if not exists username text;
insert into public.channels(id,owner_id,title)
values('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000002','Username Registry Test Channel')
on conflict(id) do nothing;

create table if not exists public.rim_bots(
 id uuid primary key default gen_random_uuid(),owner_id uuid references auth.users(id),
 bot_user_id uuid references auth.users(id),username text not null,display_name text not null,
 description text not null,token_hash text not null,is_active boolean not null default true,
 commands jsonb not null default '[]'::jsonb,created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),avatar_path text,short_description text not null default ''
);
create table if not exists public.rim_rin_bot_registry(
 id boolean primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists public.rim_system_bot_registry(
 bot_key text primary key,bot_user_id uuid references auth.users(id),owner_id uuid references auth.users(id),
 username text not null,display_name text not null,avatar_path text,is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);

-- Deterministic, unique fixture identities. One deliberately collides with a bot
-- handle so the migration must quarantine it instead of treating it as available.
update public.profiles set username='market_conflict_001'
 where id='00000000-0000-4000-8000-000000000001';
update public.profiles set username='market_seller_001'
 where id='00000000-0000-4000-8000-000000000002';
update public.profiles set username='market_buyer_001'
 where id='00000000-0000-4000-8000-000000000003';
insert into public.rim_bots(id,owner_id,bot_user_id,username,display_name,description,token_hash,is_active,commands,short_description)
values('00000000-0000-4000-8000-000000000099',
 '00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000002',
 'market_conflict_001','Username fixture bot','Disposable namespace collision fixture',
 'username-market-fixture-token-hash',true,'[]'::jsonb,'fixture')
on conflict(id) do nothing;
insert into public.app_user_roles(user_id,role)
values('00000000-0000-4000-8000-000000000001','superadmin')
on conflict do nothing;

\i supabase/archive/unapplied/20261220160000_rim_username_market_v1.sql

set role authenticated;
do $username_market$
declare
 u1 constant uuid:='00000000-0000-4000-8000-000000000001';
 u2 constant uuid:='00000000-0000-4000-8000-000000000002';
 u3 constant uuid:='00000000-0000-4000-8000-000000000003';
 v_seller_handle text; v_listing uuid; v_second_listing uuid; v_platform_listing uuid;
 v_result jsonb; v_replay jsonb; v_seller_before bigint; v_seller_after bigint;
 v_buyer_before bigint; v_buyer_after bigint; v_owner_before bigint; v_owner_after bigint;
 v_channel_id uuid; v_conflicts integer;
begin
 select count(*) into v_conflicts from rim_private.username_registry_conflicts where handle='market_conflict_001';
 if v_conflicts<>1 then raise exception 'cross-namespace duplicate was not quarantined'; end if;
 if exists(select 1 from rim_private.username_registry where handle='market_conflict_001') then
  raise exception 'conflicted handle was inserted into tradable registry';
 end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_conflict_001',1000,'USR2');
  raise exception 'admin listed a conflicted handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_seller_001',1000,'USR2');
  raise exception 'admin listed an occupied profile handle';
 exception when unique_violation then null; end;
 begin
  perform public.rim_username_market_admin_list_unclaimed('admin',1000,'USR2');
  raise exception 'admin listed a reserved platform handle';
 exception when unique_violation then null; end;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select username into v_seller_handle from public.profiles where id=u2;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_before;
 v_result:=public.rim_username_market_create_listing(v_seller_handle,'market_seller_alt_001',1000,'USR2');
 v_listing:=(v_result->>'listing_id')::uuid;
 if (select username from public.profiles where id=u2)<>'market_seller_alt_001' then
  raise exception 'seller replacement username was not applied atomically';
 end if;
 if not exists(select 1 from rim_private.username_registry where handle=v_seller_handle and status='listed' and entity_id=v_listing) then
  raise exception 'listed handle was not reserved by its listing';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_before;
 v_result:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if v_result->>'status'<>'sold' or v_result->>'handle'<>v_seller_handle then
  raise exception 'user-to-user username purchase failed: %',v_result;
 end if;
 if (select username from public.profiles where id=u3)<>v_seller_handle then
  raise exception 'buyer did not receive purchased username';
 end if;
 v_replay:=public.rim_username_market_buy(v_listing,'username-buy-test-0001');
 if (v_replay->>'replayed')::boolean is distinct from true then
  raise exception 'username purchase idempotency replay failed: %',v_replay;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-1000 then raise exception 'buyer was charged more than once or wrong amount'; end if;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_seller_after;
 if v_seller_after<>v_seller_before+1000 then raise exception 'seller did not receive exact sale proceeds'; end if;
 v_result:=public.rim_username_market_create_listing('market_seller_alt_001','market_seller_alt_002',500,'USR2');
 v_second_listing:=(v_result->>'listing_id')::uuid;
 v_result:=public.rim_username_market_cancel_listing(v_second_listing);
 if v_result->>'status'<>'cancelled' or not exists(
  select 1 from rim_private.username_registry where handle='market_seller_alt_001' and status='unclaimed'
 ) then raise exception 'listing cancellation did not release the handle'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_before;
 v_result:=public.rim_username_market_admin_list_unclaimed('market_platform_001',1500,'USR2');
 v_platform_listing:=(v_result->>'listing_id')::uuid;
 if not exists(select 1 from rim_private.username_registry where handle='market_platform_001' and status='listed') then
  raise exception 'platform inventory listing did not reserve the unclaimed handle';
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 v_result:=public.rim_username_market_buy(v_platform_listing,'username-platform-buy-0001');
 if v_result->>'status'<>'sold' or (select username from public.profiles where id=u3)<>'market_platform_001' then
  raise exception 'platform username purchase failed: %',v_result;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_buyer_after;
 if v_buyer_after<>v_buyer_before-2500 then raise exception 'platform purchase debit incorrect'; end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0)
  into v_owner_after;
 if v_owner_after<>v_owner_before+1500 then raise exception 'platform owner did not receive listing proceeds'; end if;

 -- Channel names share the global namespace with profile handles.
 select id into v_channel_id from public.channels where id='00000000-0000-4000-8000-000000000101';
 if v_channel_id is not null then
  update public.channels set username='market_channel_001' where id=v_channel_id;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  begin
   update public.profiles set username='market_channel_001' where id=u3;
   raise exception 'cross-namespace profile/channel collision was accepted';
  exception when unique_violation then null; end;
 end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 begin
  perform public.rim_username_market_admin_list_unclaimed('market_nonadmin_001',1000,'USR2');
  raise exception 'non-admin created platform inventory';
 exception when insufficient_privilege then null; end;
end
$username_market$;
reset role;

do $username_market_audit$
declare v_bad integer;
begin
 select count(*) into v_bad from rim_private.username_market_listings
  where status='sold' and (buyer_user_id is null or financial_transaction_id is null or sold_at is null);
 if v_bad<>0 then raise exception 'sold username listing missing settlement metadata'; end if;
 if exists(select 1 from rim_private.username_registry r
  join rim_private.username_market_listings l on l.id=r.entity_id
  where r.status='listed' and r.entity_type='listing' and l.status<>'active') then
  raise exception 'orphaned username listing registry entry';
 end if;
 if has_table_privilege('authenticated','rim_private.username_registry','select')
  or has_table_privilege('authenticated','rim_private.username_market_listings','select') then
  raise exception 'authenticated role can read private username market tables directly';
 end if;
end
$username_market_audit$;
