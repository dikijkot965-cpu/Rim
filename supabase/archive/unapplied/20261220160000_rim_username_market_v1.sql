-- Global username registry and internal-currency marketplace.
-- Handles are unique across profiles, channels and bot registries. Existing cross-table
-- collisions are quarantined and are never exposed as available inventory.
begin;

do $preflight$
begin
 if to_regclass('public.profiles') is null or to_regclass('public.channels') is null
  or to_regclass('public.rim_bots') is null or to_regclass('public.rim_rin_bot_registry') is null
  or to_regclass('public.rim_system_bot_registry') is null
  or to_regclass('public.app_user_roles') is null
  or to_regprocedure('public.rim_finance_transfer(uuid,text,bigint,text)') is null
  or to_regprocedure('public.rim_finance_open_my_wallet(text)') is null then
  raise exception 'username_market_prerequisite_missing';
 end if;
 if to_regclass('rim_private.username_registry') is not null
  or to_regclass('rim_private.username_market_listings') is not null then
  raise exception 'username_market_already_installed';
 end if;
end;$preflight$;

create table rim_private.username_registry_conflicts(
 handle text primary key,
 sources jsonb not null,
 detected_at timestamptz not null default now()
);
create table rim_private.username_reserved_handles(
 handle text primary key check(handle=lower(handle) and handle~'^[a-z0-9_]{3,24}$'),
 reason text not null,
 created_at timestamptz not null default now()
);
create table rim_private.username_registry(
 handle text primary key check(handle=lower(handle) and handle~'^[a-z0-9_]{3,24}$'),
 entity_type text not null check(entity_type in ('user','channel','bot','platform','listing')),
 entity_id uuid,
 owner_user_id uuid references auth.users(id) on delete restrict,
 status text not null check(status in ('claimed','unclaimed','listed')),
 source_table text not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check((status='claimed' and entity_type in ('user','channel') and entity_id is not null)
    or (status='claimed' and entity_type='bot')
    or (status='unclaimed' and entity_type='platform' and entity_id is null and owner_user_id is null)
    or (status='listed' and entity_type='listing' and entity_id is not null and owner_user_id is not null))
);
create index username_registry_owner_idx on rim_private.username_registry(owner_user_id) where owner_user_id is not null;
create index username_registry_status_idx on rim_private.username_registry(status,handle);

create table rim_private.username_market_listings(
 id uuid primary key default gen_random_uuid(),
 handle text not null references rim_private.username_registry(handle) on update cascade on delete restrict,
 seller_user_id uuid not null references auth.users(id) on delete restrict,
 buyer_user_id uuid references auth.users(id) on delete restrict,
 seller_replacement_handle text,
 price_minor_units bigint not null check(price_minor_units>0),
 currency_code text not null references rim_private.financial_currencies(currency_code) on update cascade on delete restrict,
 is_platform_listing boolean not null default false,
 status text not null default 'active' check(status in ('active','sold','cancelled','expired')),
 purchase_idempotency_key text,
 financial_transaction_id uuid references rim_private.financial_transactions(id) on delete restrict,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '30 days'),
 sold_at timestamptz,
 cancelled_at timestamptz,
 check(expires_at>created_at),
 check((is_platform_listing and seller_replacement_handle is null) or (not is_platform_listing and seller_replacement_handle is not null)),
 check((status='sold' and buyer_user_id is not null and sold_at is not null and financial_transaction_id is not null)
    or (status<>'sold' and buyer_user_id is null and sold_at is null and financial_transaction_id is null))
);
create unique index username_market_active_handle_uidx on rim_private.username_market_listings(handle) where status='active';
create unique index username_market_purchase_key_uidx on rim_private.username_market_listings(buyer_user_id,purchase_idempotency_key)
 where purchase_idempotency_key is not null;
create index username_market_browse_idx on rim_private.username_market_listings(currency_code,price_minor_units,created_at desc)
 where status='active';

alter table rim_private.username_registry_conflicts enable row level security;
alter table rim_private.username_reserved_handles enable row level security;
alter table rim_private.username_registry enable row level security;
alter table rim_private.username_market_listings enable row level security;
revoke all on rim_private.username_registry_conflicts,rim_private.username_reserved_handles,
 rim_private.username_registry,rim_private.username_market_listings from public,anon,authenticated;

insert into rim_private.username_reserved_handles(handle,reason) values
 ('admin','platform route'),('administrator','platform route'),('api','platform endpoint'),
 ('billing','financial support'),('bot','system namespace'),('bots','system namespace'),
 ('help','support route'),('imperator','platform role'),('moderation','safety route'),
 ('official','platform identity'),('owner','platform role'),('root','system namespace'),
 ('rim','platform identity'),('security','security route'),('support','support route'),
 ('system','system namespace'),('null','reserved literal'),('undefined','reserved literal');

-- Backfill every existing namespace. Duplicate names are quarantined rather than
-- arbitrarily assigning ownership or silently stealing an existing identity.
with handles as (
 select lower(username) handle,'user'::text entity_type,id entity_id,id owner_user_id,'profiles'::text source_table from public.profiles
 union all
 select lower(username),'channel',id,owner_id,'channels' from public.channels where username is not null
 union all
 select lower(username),'bot',bot_user_id,owner_id,'rim_bots' from public.rim_bots
 union all
 select lower(username),'bot',coalesce(bot_user_id,owner_id),owner_id,'rim_rin_bot_registry' from public.rim_rin_bot_registry
 union all
 select lower(username),'bot',coalesce(bot_user_id,owner_id),owner_id,'rim_system_bot_registry' from public.rim_system_bot_registry
), grouped as (
 select handle,count(*) copies,
  jsonb_agg(jsonb_build_object('source',source_table,'entity_type',entity_type,'entity_id',entity_id,'owner_user_id',owner_user_id)) sources
 from handles group by handle
)
insert into rim_private.username_registry_conflicts(handle,sources)
select handle,sources from grouped where copies>1;

with handles as (
 select lower(username) handle,'user'::text entity_type,id entity_id,id owner_user_id,'profiles'::text source_table from public.profiles
 union all
 select lower(username),'channel',id,owner_id,'channels' from public.channels where username is not null
 union all
 select lower(username),'bot',bot_user_id,owner_id,'rim_bots' from public.rim_bots
 union all
 select lower(username),'bot',coalesce(bot_user_id,owner_id),owner_id,'rim_rin_bot_registry' from public.rim_rin_bot_registry
 union all
 select lower(username),'bot',coalesce(bot_user_id,owner_id),owner_id,'rim_system_bot_registry' from public.rim_system_bot_registry
), grouped as (
 select handle,count(*) copies,min(entity_type) entity_type,min(entity_id::text)::uuid entity_id,
  min(owner_user_id::text)::uuid owner_user_id,min(source_table) source_table
 from handles group by handle
)
insert into rim_private.username_registry(handle,entity_type,entity_id,owner_user_id,status,source_table)
select g.handle,g.entity_type,g.entity_id,g.owner_user_id,'claimed',g.source_table
from grouped g
where g.copies=1
 and not exists(select 1 from rim_private.username_registry_conflicts c where c.handle=g.handle);

create or replace function rim_private.sync_username_registry()
returns trigger language plpgsql security definer
set search_path=pg_catalog,rim_private,public
as $sync_username_registry$
declare
 v_old_handle text; v_new_handle text;
 v_old_entity_type text; v_new_entity_type text;
 v_old_entity_id uuid; v_new_entity_id uuid;
 v_old_owner_id uuid; v_new_owner_id uuid;
 v_claimed_handle text;
begin
 if tg_table_name='profiles' then
  v_old_entity_type:='user'; v_new_entity_type:='user';
  if tg_op<>'INSERT' then v_old_handle:=lower(old.username); v_old_entity_id:=old.id; v_old_owner_id:=old.id; end if;
  if tg_op<>'DELETE' then v_new_handle:=lower(new.username); v_new_entity_id:=new.id; v_new_owner_id:=new.id; end if;
 elsif tg_table_name='channels' then
  v_old_entity_type:='channel'; v_new_entity_type:='channel';
  if tg_op<>'INSERT' then v_old_handle:=lower(old.username); v_old_entity_id:=old.id; v_old_owner_id:=old.owner_id; end if;
  if tg_op<>'DELETE' then v_new_handle:=lower(new.username); v_new_entity_id:=new.id; v_new_owner_id:=new.owner_id; end if;
 elsif tg_table_name='rim_bots' then
  v_old_entity_type:='bot'; v_new_entity_type:='bot';
  if tg_op<>'INSERT' then v_old_handle:=lower(old.username); v_old_entity_id:=old.bot_user_id; v_old_owner_id:=old.owner_id; end if;
  if tg_op<>'DELETE' then v_new_handle:=lower(new.username); v_new_entity_id:=new.bot_user_id; v_new_owner_id:=new.owner_id; end if;
 elsif tg_table_name in ('rim_rin_bot_registry','rim_system_bot_registry') then
  v_old_entity_type:='bot'; v_new_entity_type:='bot';
  if tg_op<>'INSERT' then v_old_handle:=lower(old.username); v_old_entity_id:=coalesce(old.bot_user_id,old.owner_id); v_old_owner_id:=old.owner_id; end if;
  if tg_op<>'DELETE' then v_new_handle:=lower(new.username); v_new_entity_id:=coalesce(new.bot_user_id,new.owner_id); v_new_owner_id:=new.owner_id; end if;
 else
  raise exception 'username_registry_unsupported_source';
 end if;

 if tg_op='UPDATE' and v_old_handle is not distinct from v_new_handle
   and v_old_entity_id is not distinct from v_new_entity_id
   and v_old_owner_id is not distinct from v_new_owner_id then
  return new;
 end if;

 if tg_op in ('UPDATE','DELETE') and v_old_handle is not null and v_old_handle is distinct from v_new_handle then
  update rim_private.username_registry
   set status='unclaimed',entity_type='platform',entity_id=null,owner_user_id=null,source_table='released',updated_at=clock_timestamp()
   where handle=v_old_handle and entity_type=v_old_entity_type
    and entity_id is not distinct from v_old_entity_id and status='claimed';
 elsif tg_op='UPDATE' and v_old_handle is not null and v_old_handle=v_new_handle
   and (v_old_owner_id is distinct from v_new_owner_id or v_old_entity_id is distinct from v_new_entity_id) then
  update rim_private.username_registry set owner_user_id=v_new_owner_id,entity_id=v_new_entity_id,updated_at=clock_timestamp()
   where handle=v_old_handle and entity_type=v_old_entity_type and entity_id is not distinct from v_old_entity_id and status='claimed';
 end if;

 if tg_op in ('INSERT','UPDATE') and v_new_handle is not null
   and (v_new_handle is distinct from v_old_handle or v_new_entity_id is distinct from v_old_entity_id or v_new_owner_id is distinct from v_old_owner_id) then
  if v_new_handle !~ '^[a-z0-9_]{3,24}$' then raise exception 'invalid_username_format' using errcode='22023'; end if;
  if exists(select 1 from rim_private.username_registry_conflicts where handle=v_new_handle) then
   raise exception 'username_namespace_conflict' using errcode='23505';
  end if;
  if v_new_entity_type<>'bot' and exists(select 1 from rim_private.username_reserved_handles where handle=v_new_handle) then
   raise exception 'username_reserved' using errcode='23505';
  end if;
  insert into rim_private.username_registry(handle,entity_type,entity_id,owner_user_id,status,source_table)
   values(v_new_handle,v_new_entity_type,v_new_entity_id,v_new_owner_id,'claimed',tg_table_name)
  on conflict(handle) do update set entity_type=excluded.entity_type,entity_id=excluded.entity_id,
   owner_user_id=excluded.owner_user_id,status='claimed',source_table=excluded.source_table,updated_at=clock_timestamp()
   where (rim_private.username_registry.status='unclaimed' and rim_private.username_registry.owner_user_id is null)
    or (rim_private.username_registry.status='claimed' and rim_private.username_registry.entity_type=excluded.entity_type
      and rim_private.username_registry.entity_id is not distinct from excluded.entity_id)
  returning handle into v_claimed_handle;
  if v_claimed_handle is null then raise exception 'username_already_occupied' using errcode='23505'; end if;
 end if;

 if tg_op='DELETE' then return old; end if;
 return new;
end;$sync_username_registry$;

create trigger profiles_username_registry_sync after insert or update or delete on public.profiles
 for each row execute function rim_private.sync_username_registry();
create trigger channels_username_registry_sync after insert or update or delete on public.channels
 for each row execute function rim_private.sync_username_registry();
create trigger rim_bots_username_registry_sync after insert or update or delete on public.rim_bots
 for each row execute function rim_private.sync_username_registry();
create trigger rim_rin_bot_username_registry_sync after insert or update or delete on public.rim_rin_bot_registry
 for each row execute function rim_private.sync_username_registry();
create trigger rim_system_bot_username_registry_sync after insert or update or delete on public.rim_system_bot_registry
 for each row execute function rim_private.sync_username_registry();
revoke all on function rim_private.sync_username_registry() from public,anon,authenticated;

create or replace function rim_private.expire_username_market_listings(p_limit integer default 100)
returns integer language plpgsql security definer
set search_path=pg_catalog,rim_private
as $expire_username_market$
declare l record; v_count integer:=0;
begin
 for l in select id,handle,seller_user_id,seller_replacement_handle,is_platform_listing
  from rim_private.username_market_listings
  where status='active' and expires_at<=clock_timestamp()
  order by expires_at,id limit least(greatest(coalesce(p_limit,100),1),500) for update skip locked
 loop
  if not l.is_platform_listing then
   -- Restore the seller's original handle only while the profile still uses
   -- the replacement selected for this listing. This also handles chained
   -- listings safely: an older expiry must not overwrite a newer username.
   perform 1 from public.profiles where id=l.seller_user_id
    and lower(username)=lower(l.seller_replacement_handle) for update;
   if found then
    update rim_private.username_registry set status='claimed',entity_type='user',
     entity_id=l.seller_user_id,owner_user_id=l.seller_user_id,source_table='profiles',
     updated_at=clock_timestamp()
     where handle=l.handle and status='listed' and entity_id=l.id;
    update rim_private.username_registry set status='unclaimed',entity_type='platform',
     entity_id=null,owner_user_id=null,source_table='expired_replacement',updated_at=clock_timestamp()
     where handle=lower(l.seller_replacement_handle) and status='claimed'
      and entity_type='user' and entity_id=l.seller_user_id;
    update public.profiles set username=l.handle where id=l.seller_user_id;
   else
    update rim_private.username_registry set status='unclaimed',entity_type='platform',
     entity_id=null,owner_user_id=null,source_table='expired_listing',updated_at=clock_timestamp()
     where handle=l.handle and status='listed' and entity_id=l.id;
   end if;
  else
   update rim_private.username_registry set status='unclaimed',entity_type='platform',
    entity_id=null,owner_user_id=null,source_table='expired_listing',updated_at=clock_timestamp()
    where handle=l.handle and status='listed' and entity_id=l.id;
  end if;
  update rim_private.username_market_listings set status='expired',cancelled_at=clock_timestamp() where id=l.id;
  v_count:=v_count+1;
 end loop;
 return v_count;
end;$expire_username_market$;
revoke all on function rim_private.expire_username_market_listings(integer) from public,anon,authenticated;

create or replace function public.rim_username_market_listings(p_query text default null,p_currency_code text default null,p_limit integer default 50)
returns table(listing_id uuid,handle text,seller_username text,seller_display_name text,price_minor_units bigint,
 currency_code text,is_platform_listing boolean,created_at timestamptz,expires_at timestamptz)
language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $username_market_listings$
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'invalid_listing_limit' using errcode='22023'; end if;
 perform rim_private.expire_username_market_listings(100);
 return query
 select l.id,l.handle,p.username,p.display_name,l.price_minor_units,l.currency_code,l.is_platform_listing,l.created_at,l.expires_at
 from rim_private.username_market_listings l
 join public.profiles p on p.id=l.seller_user_id
 join rim_private.username_registry r on r.handle=l.handle and r.status='listed' and r.entity_type='listing' and r.entity_id=l.id
 where l.status='active' and l.expires_at>clock_timestamp()
  and (p_query is null or l.handle like '%'||lower(trim(p_query))||'%')
  and (p_currency_code is null or l.currency_code=upper(trim(p_currency_code)))
 order by l.price_minor_units,l.created_at desc
 limit p_limit;
end;$username_market_listings$;

create or replace function public.rim_username_market_my_listings(p_limit integer default 50)
returns table(listing_id uuid,handle text,price_minor_units bigint,currency_code text,is_platform_listing boolean,created_at timestamptz,expires_at timestamptz)
language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $username_market_my_listings$
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'invalid_listing_limit' using errcode='22023'; end if;
 perform rim_private.expire_username_market_listings(100);
 return query
 select l.id,l.handle,l.price_minor_units,l.currency_code,l.is_platform_listing,l.created_at,l.expires_at
 from rim_private.username_market_listings l
 join rim_private.username_registry r on r.handle=l.handle and r.status='listed' and r.entity_type='listing' and r.entity_id=l.id
 where l.seller_user_id=auth.uid() and l.status='active' and l.expires_at>clock_timestamp()
 order by l.created_at desc limit p_limit;
end;$username_market_my_listings$;

create or replace function public.rim_username_market_can_admin()
returns boolean language sql stable security definer
set search_path=pg_catalog,auth,public
as $username_market_can_admin$
 select auth.uid() is not null and exists(
  select 1 from public.app_user_roles where user_id=auth.uid() and role='superadmin'
 );
$username_market_can_admin$;

create or replace function public.rim_username_market_create_listing(
 p_handle text,p_replacement_handle text,p_price_minor_units bigint,p_currency_code text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $username_market_create$
declare v_user uuid:=auth.uid(); v_handle text:=lower(trim(p_handle)); v_replacement text:=lower(trim(p_replacement_handle));
 v_profile public.profiles%rowtype; v_registry rim_private.username_registry%rowtype; v_listing uuid;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if v_handle is null or v_replacement is null or v_handle !~ '^[a-z0-9_]{3,24}$'
  or v_replacement !~ '^[a-z0-9_]{3,24}$' or v_handle=v_replacement
  or p_price_minor_units is null or p_price_minor_units<=0 or p_currency_code is null then
  raise exception 'invalid_username_listing' using errcode='22023';
 end if;
 if exists(select 1 from rim_private.username_reserved_handles where handle in (v_handle,v_replacement))
  or exists(select 1 from rim_private.username_registry_conflicts where handle in (v_handle,v_replacement)) then
  raise exception 'username_not_tradeable' using errcode='23505';
 end if;
 if not exists(select 1 from rim_private.financial_currencies where currency_code=upper(trim(p_currency_code)) and status='active' and allow_transfers) then
  raise exception 'currency_transfer_disabled' using errcode='22023';
 end if;
 perform public.rim_finance_open_my_wallet(upper(trim(p_currency_code)));
 select * into v_profile from public.profiles where id=v_user for update;
 if not found or lower(v_profile.username)<>v_handle then raise exception 'username_not_owned' using errcode='42501'; end if;
 select * into v_registry from rim_private.username_registry where handle=v_handle for update;
 if not found or v_registry.status<>'claimed' or v_registry.entity_type<>'user' or v_registry.entity_id<>v_user or v_registry.owner_user_id<>v_user then
  raise exception 'username_not_owned' using errcode='42501';
 end if;
 if exists(select 1 from rim_private.username_registry where handle=v_replacement and not(status='unclaimed' and owner_user_id is null)) then
  raise exception 'replacement_username_occupied' using errcode='23505';
 end if;
 -- Claim the replacement handle in the same global registry transaction.
 -- The previous implementation changed profiles.username but left this row
 -- marked unclaimed, making the seller unable to list the replacement handle
 -- and allowing the registry to disagree with the actual profile owner.
 insert into rim_private.username_registry(handle,entity_type,entity_id,owner_user_id,status,source_table)
 values(v_replacement,'user',v_user,v_user,'claimed','profiles')
 on conflict(handle) do update set entity_type='user',entity_id=v_user,owner_user_id=v_user,
  status='claimed',source_table='profiles',updated_at=clock_timestamp()
 where rim_private.username_registry.status='unclaimed'
  and rim_private.username_registry.owner_user_id is null;
 if not found then raise exception 'replacement_username_occupied' using errcode='23505'; end if;

 insert into rim_private.username_market_listings(handle,seller_user_id,seller_replacement_handle,price_minor_units,currency_code)
 values(v_handle,v_user,v_replacement,p_price_minor_units,upper(trim(p_currency_code))) returning id into v_listing;
 update rim_private.username_registry set status='listed',entity_type='listing',entity_id=v_listing,
  owner_user_id=v_user,source_table='username_market_listings',updated_at=clock_timestamp() where handle=v_handle;
 update public.profiles set username=v_replacement where id=v_user;
 return jsonb_build_object('listing_id',v_listing,'handle',v_handle,'replacement_handle',v_replacement,'status','active');
end;$username_market_create$;

create or replace function public.rim_username_market_admin_list_unclaimed(
 p_handle text,p_price_minor_units bigint,p_currency_code text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $username_market_admin_list$
declare v_user uuid:=auth.uid(); v_handle text:=lower(trim(p_handle)); v_listing uuid; v_registry rim_private.username_registry%rowtype;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if not exists(select 1 from public.app_user_roles where user_id=v_user and role='superadmin') then
  raise exception 'username_market_admin_required' using errcode='42501';
 end if;
 if v_handle is null or v_handle !~ '^[a-z0-9_]{3,24}$' or p_price_minor_units is null or p_price_minor_units<=0 then
  raise exception 'invalid_platform_username_listing' using errcode='22023';
 end if;
 perform rim_private.expire_username_market_listings(100);
 if exists(select 1 from rim_private.username_reserved_handles where handle=v_handle)
  or exists(select 1 from rim_private.username_registry_conflicts where handle=v_handle) then
  raise exception 'username_reserved_or_conflicted' using errcode='23505';
 end if;
 if exists(select 1 from public.profiles where lower(username)=v_handle)
  or exists(select 1 from public.channels where lower(username)=v_handle)
  or exists(select 1 from public.rim_bots where lower(username)=v_handle)
  or exists(select 1 from public.rim_rin_bot_registry where lower(username)=v_handle)
  or exists(select 1 from public.rim_system_bot_registry where lower(username)=v_handle) then
  raise exception 'username_already_occupied' using errcode='23505';
 end if;
 if not exists(select 1 from rim_private.financial_currencies where currency_code=upper(trim(p_currency_code)) and status='active' and allow_transfers) then
  raise exception 'currency_transfer_disabled' using errcode='22023';
 end if;
 perform public.rim_finance_open_my_wallet(upper(trim(p_currency_code)));
 -- The listing has a foreign key to the global registry, so reserve the
 -- previously unclaimed handle before inserting the listing row. The former
 -- order attempted the listing insert first and failed its FK for new names.
 insert into rim_private.username_registry(handle,entity_type,entity_id,owner_user_id,status,source_table)
 values(v_handle,'platform',null,null,'unclaimed','platform_inventory')
 on conflict(handle) do nothing;
 select * into v_registry from rim_private.username_registry where handle=v_handle for update;
 if not found or not(v_registry.status='unclaimed' and v_registry.owner_user_id is null) then
  raise exception 'username_already_occupied' using errcode='23505';
 end if;
 insert into rim_private.username_market_listings(handle,seller_user_id,price_minor_units,currency_code,is_platform_listing)
 values(v_handle,v_user,p_price_minor_units,upper(trim(p_currency_code)),true) returning id into v_listing;
 update rim_private.username_registry set entity_type='listing',entity_id=v_listing,owner_user_id=v_user,
  status='listed',source_table='username_market_listings',updated_at=clock_timestamp()
 where handle=v_handle and status='unclaimed' and owner_user_id is null;
 if not found then raise exception 'username_already_occupied' using errcode='23505'; end if;
 return jsonb_build_object('listing_id',v_listing,'handle',v_handle,'status','active','is_platform_listing',true);
end;$username_market_admin_list$;

create or replace function public.rim_username_market_buy(p_listing_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $username_market_buy$
declare v_buyer uuid:=auth.uid(); l rim_private.username_market_listings%rowtype;
 v_profile public.profiles%rowtype; v_registry rim_private.username_registry%rowtype; v_buyer_registry rim_private.username_registry%rowtype;
 v_transfer jsonb; v_tx uuid; v_transfer_key text;
begin
 if v_buyer is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_listing_id is null or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
  raise exception 'invalid_username_purchase' using errcode='22023';
 end if;
 perform rim_private.expire_username_market_listings(100);
 select * into l from rim_private.username_market_listings where id=p_listing_id for update;
 if not found then raise exception 'username_listing_not_found' using errcode='P0002'; end if;
 if l.status='sold' and l.buyer_user_id=v_buyer and l.purchase_idempotency_key=p_idempotency_key then
  return jsonb_build_object('listing_id',l.id,'handle',l.handle,'status','sold','transaction_id',l.financial_transaction_id,'replayed',true);
 end if;
 if l.status<>'active' or l.expires_at<=clock_timestamp() then raise exception 'username_listing_unavailable' using errcode='55000'; end if;
 if l.seller_user_id=v_buyer then raise exception 'cannot_buy_own_username' using errcode='22023'; end if;
 select * into v_profile from public.profiles where id=v_buyer for update;
 if not found then raise exception 'buyer_profile_missing' using errcode='P0002'; end if;
 select * into v_buyer_registry from rim_private.username_registry where handle=lower(v_profile.username) for update;
 if not found or v_buyer_registry.status<>'claimed' or v_buyer_registry.entity_type<>'user' or v_buyer_registry.entity_id<>v_buyer or v_buyer_registry.owner_user_id<>v_buyer then
  raise exception 'buyer_username_registry_mismatch' using errcode='55000';
 end if;
 select * into v_registry from rim_private.username_registry where handle=l.handle for update;
 if not found or v_registry.status<>'listed' or v_registry.entity_type<>'listing' or v_registry.entity_id<>l.id
  or v_registry.owner_user_id<>l.seller_user_id then raise exception 'username_listing_registry_mismatch' using errcode='55000'; end if;
 perform public.rim_finance_open_my_wallet(l.currency_code);
 v_transfer_key:='username-'||substr(md5(p_idempotency_key||'|'||p_listing_id::text),1,40);
 v_transfer:=public.rim_finance_transfer(l.seller_user_id,l.currency_code,l.price_minor_units,v_transfer_key);
 v_tx:=(v_transfer->>'transaction_id')::uuid;
 -- The buyer's former handle must be released when their profile moves.
 -- Otherwise the global registry keeps two claimed handles for one profile and
 -- prevents legitimate reuse of the old name.
 update rim_private.username_registry set status='unclaimed',entity_type='platform',entity_id=null,
  owner_user_id=null,source_table='released_after_purchase',updated_at=clock_timestamp()
  where handle=lower(v_profile.username) and handle<>l.handle
   and status='claimed' and entity_type='user' and entity_id=v_buyer;
 update rim_private.username_registry set status='claimed',entity_type='user',entity_id=v_buyer,
  owner_user_id=v_buyer,source_table='profiles',updated_at=clock_timestamp() where handle=l.handle;
 update public.profiles set username=l.handle where id=v_buyer;
 update rim_private.username_market_listings set status='sold',buyer_user_id=v_buyer,
  purchase_idempotency_key=p_idempotency_key,financial_transaction_id=v_tx,sold_at=clock_timestamp()
  where id=l.id;
 return jsonb_build_object('listing_id',l.id,'handle',l.handle,'status','sold','transaction_id',v_tx,'replayed',false);
end;$username_market_buy$;

create or replace function public.rim_username_market_cancel_listing(p_listing_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,public,rim_private
as $username_market_cancel$
declare v_user uuid:=auth.uid(); l rim_private.username_market_listings%rowtype;
begin
 if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
 select * into l from rim_private.username_market_listings where id=p_listing_id for update;
 if not found then raise exception 'username_listing_not_found' using errcode='P0002'; end if;
 if l.status='cancelled' then return jsonb_build_object('listing_id',l.id,'status','cancelled','replayed',true); end if;
 if l.status<>'active' then raise exception 'username_listing_not_active' using errcode='55000'; end if;
 if l.seller_user_id<>v_user and not exists(select 1 from public.app_user_roles where user_id=v_user and role='superadmin') then
  raise exception 'username_listing_owner_required' using errcode='42501';
 end if;
 if not l.is_platform_listing then
  -- Cancellation restores the seller's original identity and releases the
  -- temporary replacement handle. Never overwrite a username changed later
  -- by another legitimate operation.
  perform 1 from public.profiles where id=l.seller_user_id
   and lower(username)=lower(l.seller_replacement_handle) for update;
  if not found then raise exception 'username_listing_owner_state_changed' using errcode='55000'; end if;
  update rim_private.username_registry set status='unclaimed',entity_type='platform',entity_id=null,
   owner_user_id=null,source_table='released_after_listing_cancel',updated_at=clock_timestamp()
   where handle=lower(l.seller_replacement_handle) and status='claimed'
    and entity_type='user' and entity_id=l.seller_user_id;
  update rim_private.username_registry set status='claimed',entity_type='user',entity_id=l.seller_user_id,
   owner_user_id=l.seller_user_id,source_table='profiles',updated_at=clock_timestamp()
   where handle=l.handle and status='listed' and entity_id=l.id;
  update public.profiles set username=l.handle where id=l.seller_user_id;
 else
  update rim_private.username_registry set status='unclaimed',entity_type='platform',entity_id=null,owner_user_id=null,
   source_table='cancelled_listing',updated_at=clock_timestamp()
   where handle=l.handle and status='listed' and entity_id=l.id;
 end if;
 update rim_private.username_market_listings set status='cancelled',cancelled_at=clock_timestamp() where id=l.id;
 return jsonb_build_object('listing_id',l.id,'status','cancelled','replayed',false);
end;$username_market_cancel$;

revoke all on function public.rim_username_market_listings(text,text,integer) from public,anon,authenticated;
revoke all on function public.rim_username_market_my_listings(integer) from public,anon,authenticated;
revoke all on function public.rim_username_market_can_admin() from public,anon,authenticated;
revoke all on function public.rim_username_market_create_listing(text,text,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_username_market_admin_list_unclaimed(text,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_username_market_buy(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_username_market_cancel_listing(uuid) from public,anon,authenticated;
grant execute on function public.rim_username_market_listings(text,text,integer) to authenticated;
grant execute on function public.rim_username_market_my_listings(integer) to authenticated;
grant execute on function public.rim_username_market_can_admin() to authenticated;
grant execute on function public.rim_username_market_create_listing(text,text,bigint,text) to authenticated;
grant execute on function public.rim_username_market_admin_list_unclaimed(text,bigint,text) to authenticated;
grant execute on function public.rim_username_market_buy(uuid,text) to authenticated;
grant execute on function public.rim_username_market_cancel_listing(uuid) to authenticated;

do $cron$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  execute 'select cron.unschedule(jobid) from cron.job where jobname=''rim-username-market-expiry''';
  execute 'select cron.schedule(''rim-username-market-expiry'',''*/10 * * * *'',''select rim_private.expire_username_market_listings(200)'')';
 end if;
end;$cron$;

comment on table rim_private.username_registry is 'Global RIM handle registry spanning profiles, channels and bot namespaces. Existing cross-table collisions are quarantined.';
comment on table rim_private.username_registry_conflicts is 'Quarantined duplicate handles found during backfill; unavailable for listing or claiming until explicitly resolved.';
comment on table rim_private.username_market_listings is 'Internal-currency username marketplace. User listings require a replacement handle; platform listings can only use globally unoccupied names.';
comment on function public.rim_username_market_buy(uuid,text) is 'Atomic internal Ledger transfer and profile-handle transfer; no external payment or cash-out.';
commit;
