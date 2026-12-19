-- Channel bond coupon accrual, cash settlement and maturity redemption.
-- RIM's internal virtual currencies only; no external payment rails.
begin;
do $preflight$
begin
 if to_regclass('rim_private.channel_securities') is null or to_regclass('rim_private.security_markets') is null
 or to_regclass('rim_private.security_accounts') is null or to_regclass('rim_private.security_entries') is null
 or to_regclass('rim_private.security_transactions') is null or to_regclass('rim_private.security_orders') is null
 or to_regclass('rim_private.security_trades') is null or to_regclass('rim_private.security_holds') is null
 or to_regclass('rim_private.financial_accounts') is null or to_regclass('rim_private.financial_entries') is null
 or to_regclass('rim_private.financial_transactions') is null or to_regclass('rim_private.financial_holds') is null
 then raise exception 'bond_lifecycle_prerequisite_missing'; end if;
 if exists(select 1 from rim_private.channel_securities where instrument_type='bond') then
  raise exception 'bond_lifecycle_requires_no_existing_bonds_backfill_schedule_before_rollout';
 end if;
end;$preflight$;

create table rim_private.channel_bond_coupons(
 id uuid primary key default gen_random_uuid(),
 instrument_id uuid not null references rim_private.channel_securities(id) on delete restrict,
 coupon_number integer not null check(coupon_number>0),
 period_start timestamptz not null,
 record_at timestamptz not null,
 due_at timestamptz not null,
 period_days numeric(12,6) not null check(period_days>0 and period_days<=366),
 coupon_per_unit_minor_units bigint not null check(coupon_per_unit_minor_units>=0),
 status text not null default 'scheduled' check(status in ('scheduled','awaiting_funding','paid')),
 recorded_at timestamptz,
 financial_transaction_id uuid unique references rim_private.financial_transactions(id) on delete restrict,
 paid_at timestamptz,
 last_attempt_at timestamptz,
 attempt_count integer not null default 0 check(attempt_count>=0),
 created_at timestamptz not null default now(),
 unique(instrument_id,coupon_number),
 check(due_at>period_start and record_at<due_at),
 check((status='scheduled' and recorded_at is null and paid_at is null)
    or (status='awaiting_funding' and recorded_at is not null and paid_at is null)
    or (status='paid' and recorded_at is not null and paid_at is not null))
);
create index channel_bond_coupons_due_idx on rim_private.channel_bond_coupons(due_at,id) where status<>'paid';

create table rim_private.channel_bond_coupon_entitlements(
 coupon_id uuid not null references rim_private.channel_bond_coupons(id) on delete restrict,
 holder_user_id uuid not null references auth.users(id) on delete restrict,
 quantity_units bigint not null check(quantity_units>0),
 amount_minor_units bigint not null check(amount_minor_units>=0),
 primary key(coupon_id,holder_user_id)
);

create table rim_private.channel_bond_redemptions(
 instrument_id uuid primary key references rim_private.channel_securities(id) on delete restrict,
 record_at timestamptz not null,
 due_at timestamptz not null,
 par_value_minor_units bigint not null check(par_value_minor_units>0),
 status text not null default 'scheduled' check(status in ('scheduled','awaiting_funding','paid')),
 recorded_at timestamptz,
 financial_transaction_id uuid unique references rim_private.financial_transactions(id) on delete restrict,
 security_transaction_id uuid unique references rim_private.security_transactions(id) on delete restrict,
 paid_at timestamptz,
 last_attempt_at timestamptz,
 attempt_count integer not null default 0 check(attempt_count>=0),
 created_at timestamptz not null default now(),
 check(due_at=record_at),
 check((status='scheduled' and recorded_at is null and paid_at is null)
    or (status='awaiting_funding' and recorded_at is not null and paid_at is null)
    or (status='paid' and recorded_at is not null and paid_at is not null))
);
create index channel_bond_redemptions_due_idx on rim_private.channel_bond_redemptions(due_at,instrument_id) where status<>'paid';

create table rim_private.channel_bond_redemption_entitlements(
 instrument_id uuid not null references rim_private.channel_bond_redemptions(instrument_id) on delete restrict,
 holder_user_id uuid not null references auth.users(id) on delete restrict,
 quantity_units bigint not null check(quantity_units>0),
 amount_minor_units bigint not null check(amount_minor_units>=0),
 is_issuer_inventory boolean not null default false,
 primary key(instrument_id,holder_user_id)
);

alter table rim_private.channel_bond_coupons enable row level security;
alter table rim_private.channel_bond_coupon_entitlements enable row level security;
alter table rim_private.channel_bond_redemptions enable row level security;
alter table rim_private.channel_bond_redemption_entitlements enable row level security;
revoke all on rim_private.channel_bond_coupons,rim_private.channel_bond_coupon_entitlements,
 rim_private.channel_bond_redemptions,rim_private.channel_bond_redemption_entitlements
 from public,anon,authenticated;

create or replace function rim_private.schedule_channel_bond_cashflows()
returns trigger language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare v_start timestamptz; v_due timestamptz; v_days numeric; v_no integer:=1; v_coupon numeric;
begin
 if new.instrument_type<>'bond' then return new; end if;
 v_start:=new.created_at;
 loop
  v_due:=least(v_start+make_interval(days=>new.coupon_period_days),new.maturity_at);
  exit when v_due<=v_start;
  v_days:=extract(epoch from (v_due-v_start))/86400::numeric;
  v_coupon:=floor(new.par_value_minor_units::numeric*new.coupon_rate_bps::numeric*v_days::numeric/(10000*365));
  if v_coupon>9223372036854775807 then raise exception 'bond_coupon_per_unit_overflow' using errcode='22003'; end if;
  insert into rim_private.channel_bond_coupons(instrument_id,coupon_number,period_start,record_at,due_at,period_days,coupon_per_unit_minor_units)
   values(new.id,v_no,v_start,greatest(v_start,v_due-interval '1 day'),v_due,v_days,v_coupon::bigint);
  exit when v_due>=new.maturity_at;
  v_start:=v_due; v_no:=v_no+1;
 end loop;
 insert into rim_private.channel_bond_redemptions(instrument_id,record_at,due_at,par_value_minor_units)
 values(new.id,new.maturity_at,new.maturity_at,new.par_value_minor_units);
 return new;
end;$$;
create trigger channel_security_bond_cashflow_schedule
 after insert on rim_private.channel_securities
 for each row when(new.instrument_type='bond')
 execute function rim_private.schedule_channel_bond_cashflows();

create or replace function rim_private.guard_channel_bond_terms_immutable()
returns trigger language plpgsql set search_path=pg_catalog,rim_private as $bond_terms$
begin
 if old.instrument_type='bond' and (
   new.instrument_type is distinct from old.instrument_type
   or new.issuer_user_id is distinct from old.issuer_user_id
   or new.currency_code is distinct from old.currency_code
   or new.total_units is distinct from old.total_units
   or new.par_value_minor_units is distinct from old.par_value_minor_units
   or new.coupon_rate_bps is distinct from old.coupon_rate_bps
   or new.coupon_period_days is distinct from old.coupon_period_days
   or new.maturity_at is distinct from old.maturity_at
 ) then raise exception 'bond_terms_are_immutable_after_issuance' using errcode='55000'; end if;
 return new;
end;$bond_terms$;
create trigger channel_bond_terms_immutable before update on rim_private.channel_securities
for each row execute function rim_private.guard_channel_bond_terms_immutable();

create or replace function rim_private.guard_channel_security_trade_before_maturity()
returns trigger language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare v_instrument rim_private.channel_securities%rowtype; v_market rim_private.security_markets%rowtype;
begin
 select * into v_market from rim_private.security_markets where id=new.market_id for update;
 select * into v_instrument from rim_private.channel_securities where id=v_market.instrument_id for update;
 if v_instrument.status<>'active' or v_market.status<>'active'
   or (v_instrument.instrument_type='bond' and v_instrument.maturity_at<=clock_timestamp()) then
  raise exception 'security_instrument_not_tradable' using errcode='55000';
 end if;
 return new;
end;$$;
create trigger security_trade_maturity_guard
 before insert on rim_private.security_trades
 for each row execute function rim_private.guard_channel_security_trade_before_maturity();

create or replace function rim_private.close_matured_security_market(p_instrument_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare v_instrument rim_private.channel_securities%rowtype; v_market uuid; v_order rim_private.security_orders%rowtype;
begin
 select id into v_market from rim_private.security_markets where instrument_id=p_instrument_id;
 if v_market is null then return false; end if;
 perform 1 from rim_private.security_markets where id=v_market for update;
 select * into v_instrument from rim_private.channel_securities where id=p_instrument_id for update;
 if not found or v_instrument.instrument_type<>'bond' or v_instrument.maturity_at>clock_timestamp() then return false; end if;
 update rim_private.channel_securities set status='matured',updated_at=clock_timestamp()
  where id=p_instrument_id and status in ('active','paused');
 update rim_private.security_markets set status='paused',updated_at=clock_timestamp()
  where id=v_market and status='active';
 for v_order in select * from rim_private.security_orders
  where market_id=v_market and status in ('open','partial') for update
 loop
  update rim_private.security_orders set status='expired',updated_at=clock_timestamp() where id=v_order.id;
  if v_order.cash_hold_id is not null then
   update rim_private.financial_holds set status='released',updated_at=clock_timestamp()
    where id=v_order.cash_hold_id and status='active';
  end if;
  if v_order.security_hold_id is not null then
   update rim_private.security_holds set status='released',updated_at=clock_timestamp()
    where id=v_order.security_hold_id and status='active';
  end if;
 end loop;
 return true;
end;$$;

create or replace function rim_private.snapshot_bond_coupon_entitlements(p_coupon_id uuid)
returns void language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare c rim_private.channel_bond_coupons%rowtype; i rim_private.channel_securities%rowtype;
 r record; v_amount numeric;
begin
 select * into c from rim_private.channel_bond_coupons where id=p_coupon_id for update;
 if not found or c.recorded_at is not null then return; end if;
 select * into i from rim_private.channel_securities where id=c.instrument_id;
 for r in
  select a.owner_id,sum(case when e.side='credit' then e.quantity_units else -e.quantity_units end)::bigint quantity
  from rim_private.security_accounts a
  join rim_private.security_entries e on e.account_id=a.id
  join rim_private.security_transactions t on t.id=e.transaction_id and t.status='posted' and t.posted_at<=c.record_at
  where a.owner_type='user' and a.instrument_id=c.instrument_id and a.owner_id<>i.issuer_user_id
  group by a.owner_id
  having sum(case when e.side='credit' then e.quantity_units else -e.quantity_units end)>0
 loop
  v_amount:=c.coupon_per_unit_minor_units::numeric*r.quantity::numeric;
  if v_amount>9223372036854775807 then raise exception 'bond_coupon_entitlement_overflow' using errcode='22003'; end if;
  insert into rim_private.channel_bond_coupon_entitlements(coupon_id,holder_user_id,quantity_units,amount_minor_units)
   values(c.id,r.owner_id,r.quantity,v_amount::bigint);
 end loop;
 update rim_private.channel_bond_coupons set recorded_at=clock_timestamp(),status='awaiting_funding' where id=c.id;
end;$$;

create or replace function rim_private.snapshot_bond_redemption(p_instrument_id uuid)
returns void language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare rdm rim_private.channel_bond_redemptions%rowtype; i rim_private.channel_securities%rowtype; r record; v_amount numeric;
begin
 select * into rdm from rim_private.channel_bond_redemptions where instrument_id=p_instrument_id for update;
 if not found or rdm.recorded_at is not null then return; end if;
 select * into i from rim_private.channel_securities where id=p_instrument_id;
 for r in
  select a.owner_id,sum(case when e.side='credit' then e.quantity_units else -e.quantity_units end)::bigint quantity
  from rim_private.security_accounts a
  join rim_private.security_entries e on e.account_id=a.id
  join rim_private.security_transactions t on t.id=e.transaction_id and t.status='posted' and t.posted_at<=rdm.record_at
  where a.owner_type='user' and a.instrument_id=p_instrument_id
  group by a.owner_id
  having sum(case when e.side='credit' then e.quantity_units else -e.quantity_units end)>0
 loop
  v_amount:=case when r.owner_id=i.issuer_user_id then 0 else rdm.par_value_minor_units::numeric*r.quantity::numeric end;
  if v_amount>9223372036854775807 then raise exception 'bond_redemption_entitlement_overflow' using errcode='22003'; end if;
  insert into rim_private.channel_bond_redemption_entitlements(instrument_id,holder_user_id,quantity_units,amount_minor_units,is_issuer_inventory)
   values(p_instrument_id,r.owner_id,r.quantity,v_amount::bigint,r.owner_id=i.issuer_user_id);
 end loop;
 update rim_private.channel_bond_redemptions set recorded_at=clock_timestamp(),status='awaiting_funding' where instrument_id=p_instrument_id;
end;$$;

create or replace function rim_private.pay_bond_coupon(p_coupon_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare c rim_private.channel_bond_coupons%rowtype; i rim_private.channel_securities%rowtype;
 issuer_account uuid; tx uuid; old_tx rim_private.financial_transactions%rowtype;
 total numeric; balance numeric; reserved numeric; req_hash text;
begin
 select * into c from rim_private.channel_bond_coupons where id=p_coupon_id for update;
 if not found then return false; end if;
 if c.status='paid' then return true; end if;
 if c.recorded_at is null then perform rim_private.snapshot_bond_coupon_entitlements(c.id); select * into c from rim_private.channel_bond_coupons where id=p_coupon_id for update; end if;
 select * into i from rim_private.channel_securities where id=c.instrument_id;
 select coalesce(sum(amount_minor_units),0) into total from rim_private.channel_bond_coupon_entitlements where coupon_id=c.id;
 if total=0 then update rim_private.channel_bond_coupons set status='paid',paid_at=clock_timestamp() where id=c.id; return true; end if;
 insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
 values('user',i.issuer_user_id,i.currency_code,'liability') on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
 insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
 select 'user',e.holder_user_id,i.currency_code,'liability'
 from rim_private.channel_bond_coupon_entitlements e where e.coupon_id=c.id and e.amount_minor_units>0
 on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
 perform id from rim_private.financial_accounts where owner_type='user'
 and owner_id in (select holder_user_id from rim_private.channel_bond_coupon_entitlements where coupon_id=c.id and amount_minor_units>0 union select i.issuer_user_id)
 and currency_code=i.currency_code and account_type='liability' order by id for update;
 select id into issuer_account from rim_private.financial_accounts
 where owner_type='user' and owner_id=i.issuer_user_id and currency_code=i.currency_code and account_type='liability';
 if (select count(*) from rim_private.financial_accounts where owner_type='user'
  and owner_id in (select holder_user_id from rim_private.channel_bond_coupon_entitlements where coupon_id=c.id and amount_minor_units>0 union select i.issuer_user_id)
  and currency_code=i.currency_code and account_type='liability' and status='active')
 <> (select count(distinct holder_user_id) from rim_private.channel_bond_coupon_entitlements where coupon_id=c.id and amount_minor_units>0)+1
 then update rim_private.channel_bond_coupons set last_attempt_at=clock_timestamp(),attempt_count=attempt_count+1,status='awaiting_funding' where id=c.id; return false; end if;
 if total>9223372036854775807 then raise exception 'bond_coupon_total_overflow' using errcode='22003'; end if;
 select coalesce(sum(case when e.side='credit' then e.amount_minor_units else -e.amount_minor_units end),0)
 into balance from rim_private.financial_entries e where e.account_id=issuer_account;
 select coalesce(sum(h.amount_minor_units),0) into reserved from rim_private.financial_holds h
 where h.account_id=issuer_account and h.status='active' and h.expires_at>clock_timestamp();
 if balance-reserved<total then update rim_private.channel_bond_coupons set last_attempt_at=clock_timestamp(),attempt_count=attempt_count+1,status='awaiting_funding' where id=c.id; return false; end if;
 req_hash:=md5(concat_ws('|','bond-coupon',c.id::text,i.id::text,total::text));
 insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,reference,description)
 values(i.issuer_user_id,'bond-coupon-'||c.id::text,req_hash,'exchange',c.id::text,'Channel bond coupon payment')
 on conflict(actor_user_id,idempotency_key) do nothing returning id into tx;
 if tx is null then
  select * into old_tx from rim_private.financial_transactions where actor_user_id=i.issuer_user_id and idempotency_key='bond-coupon-'||c.id::text;
  if old_tx.request_hash<>req_hash or old_tx.status<>'posted' then raise exception 'bond_coupon_idempotency_conflict' using errcode='55000'; end if;
  tx:=old_tx.id;
 else
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
   values(tx,issuer_account,i.currency_code,'debit',total::bigint);
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
   select tx,a.id,i.currency_code,'credit',e.amount_minor_units
   from rim_private.channel_bond_coupon_entitlements e
   join rim_private.financial_accounts a on a.owner_type='user' and a.owner_id=e.holder_user_id
    and a.currency_code=i.currency_code and a.account_type='liability'
   where e.coupon_id=c.id and e.amount_minor_units>0;
  update rim_private.financial_transactions set status='posted',posted_at=clock_timestamp() where id=tx;
 end if;
 update rim_private.financial_accounts set updated_at=clock_timestamp()
 where id=issuer_account or (owner_type='user' and currency_code=i.currency_code and account_type='liability'
 and owner_id in(select holder_user_id from rim_private.channel_bond_coupon_entitlements where coupon_id=c.id));
 update rim_private.channel_bond_coupons set status='paid',financial_transaction_id=tx,paid_at=clock_timestamp() where id=c.id;
 return true;
end;$$;

create or replace function rim_private.pay_bond_redemption(p_instrument_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare rdm rim_private.channel_bond_redemptions%rowtype; i rim_private.channel_securities%rowtype;
 issuer_account uuid; clearing_account uuid; tx uuid; sec_tx uuid; old_tx rim_private.financial_transactions%rowtype;
 old_sec rim_private.security_transactions%rowtype; total numeric; balance numeric; reserved numeric; total_units numeric; req_hash text;
begin
 select * into rdm from rim_private.channel_bond_redemptions where instrument_id=p_instrument_id for update;
 if not found then return false; end if;
 if rdm.status='paid' then return true; end if;
 if rdm.recorded_at is null then perform rim_private.snapshot_bond_redemption(p_instrument_id); select * into rdm from rim_private.channel_bond_redemptions where instrument_id=p_instrument_id for update; end if;
 select * into i from rim_private.channel_securities where id=p_instrument_id;
 select coalesce(sum(amount_minor_units),0),coalesce(sum(quantity_units),0)
 into total,total_units from rim_private.channel_bond_redemption_entitlements where instrument_id=p_instrument_id;
 if total>9223372036854775807 or total_units>9223372036854775807 then raise exception 'bond_redemption_total_overflow' using errcode='22003'; end if;
 if total>0 then
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  values('user',i.issuer_user_id,i.currency_code,'liability') on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  select 'user',e.holder_user_id,i.currency_code,'liability' from rim_private.channel_bond_redemption_entitlements e
  where e.instrument_id=p_instrument_id and e.amount_minor_units>0
  on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  perform id from rim_private.financial_accounts where owner_type='user'
  and owner_id in (select holder_user_id from rim_private.channel_bond_redemption_entitlements where instrument_id=p_instrument_id and amount_minor_units>0 union select i.issuer_user_id)
  and currency_code=i.currency_code and account_type='liability' order by id for update;
  select id into issuer_account from rim_private.financial_accounts where owner_type='user' and owner_id=i.issuer_user_id
   and currency_code=i.currency_code and account_type='liability';
  if (select count(*) from rim_private.financial_accounts where owner_type='user'
   and owner_id in (select holder_user_id from rim_private.channel_bond_redemption_entitlements where instrument_id=p_instrument_id and amount_minor_units>0 union select i.issuer_user_id)
   and currency_code=i.currency_code and account_type='liability' and status='active')
  <> (select count(distinct holder_user_id) from rim_private.channel_bond_redemption_entitlements where instrument_id=p_instrument_id and amount_minor_units>0)+1
  then update rim_private.channel_bond_redemptions set last_attempt_at=clock_timestamp(),attempt_count=attempt_count+1,status='awaiting_funding' where instrument_id=p_instrument_id; return false; end if;
  select coalesce(sum(case when e.side='credit' then e.amount_minor_units else -e.amount_minor_units end),0)
  into balance from rim_private.financial_entries e where e.account_id=issuer_account;
  select coalesce(sum(h.amount_minor_units),0) into reserved from rim_private.financial_holds h
  where h.account_id=issuer_account and h.status='active' and h.expires_at>clock_timestamp();
  if balance-reserved<total then update rim_private.channel_bond_redemptions set last_attempt_at=clock_timestamp(),attempt_count=attempt_count+1,status='awaiting_funding' where instrument_id=p_instrument_id; return false; end if;
  req_hash:=md5(concat_ws('|','bond-redemption-cash',p_instrument_id::text,total::text));
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,reference,description)
  values(i.issuer_user_id,'bond-redemption-'||p_instrument_id::text,req_hash,'exchange',p_instrument_id::text,'Channel bond principal redemption')
  on conflict(actor_user_id,idempotency_key) do nothing returning id into tx;
  if tx is null then
   select * into old_tx from rim_private.financial_transactions where actor_user_id=i.issuer_user_id and idempotency_key='bond-redemption-'||p_instrument_id::text;
   if old_tx.request_hash<>req_hash or old_tx.status<>'posted' then raise exception 'bond_redemption_idempotency_conflict' using errcode='55000'; end if;
   tx:=old_tx.id;
  else
   insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(tx,issuer_account,i.currency_code,'debit',total::bigint);
   insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    select tx,a.id,i.currency_code,'credit',e.amount_minor_units from rim_private.channel_bond_redemption_entitlements e
    join rim_private.financial_accounts a on a.owner_type='user' and a.owner_id=e.holder_user_id
     and a.currency_code=i.currency_code and a.account_type='liability'
    where e.instrument_id=p_instrument_id and e.amount_minor_units>0;
   update rim_private.financial_transactions set status='posted',posted_at=clock_timestamp() where id=tx;
  end if;
 end if;

 -- Burn all outstanding user-held units at maturity, including issuer inventory.
 select id into clearing_account from rim_private.security_accounts
 where owner_type='clearing' and owner_id='00000000-0000-0000-0000-000000000001'::uuid and instrument_id=p_instrument_id;
 if total_units>0 then
  req_hash:=md5(concat_ws('|','bond-redemption-units',p_instrument_id::text,total_units::text));
  insert into rim_private.security_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,reference,description)
  values(i.issuer_user_id,'bond-redemption-units-'||p_instrument_id::text,req_hash,'adjustment',p_instrument_id::text,'Burn matured channel bond units')
  on conflict(actor_user_id,idempotency_key) do nothing returning id into sec_tx;
  if sec_tx is null then
   select * into old_sec from rim_private.security_transactions where actor_user_id=i.issuer_user_id and idempotency_key='bond-redemption-units-'||p_instrument_id::text;
   if old_sec.request_hash<>req_hash or old_sec.status<>'posted' then raise exception 'bond_redemption_units_idempotency_conflict' using errcode='55000'; end if;
   sec_tx:=old_sec.id;
  else
   insert into rim_private.security_entries(transaction_id,account_id,instrument_id,side,quantity_units)
    select sec_tx,a.id,p_instrument_id,'debit',e.quantity_units
    from rim_private.channel_bond_redemption_entitlements e
    join rim_private.security_accounts a on a.owner_type='user' and a.owner_id=e.holder_user_id and a.instrument_id=p_instrument_id
    where e.instrument_id=p_instrument_id;
   insert into rim_private.security_entries(transaction_id,account_id,instrument_id,side,quantity_units)
    values(sec_tx,clearing_account,p_instrument_id,'credit',total_units::bigint);
   update rim_private.security_transactions set status='posted',posted_at=clock_timestamp() where id=sec_tx;
  end if;
 end if;
 update rim_private.channel_bond_redemptions set status='paid',financial_transaction_id=tx,security_transaction_id=sec_tx,paid_at=clock_timestamp()
 where instrument_id=p_instrument_id;
 return true;
end;$$;

create or replace function rim_private.process_due_bond_coupons(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path=pg_catalog,rim_private as $$
declare c record; processed integer:=0; paid integer:=0; waiting integer:=0;
begin
 for c in select id from rim_private.channel_bond_coupons where due_at<=clock_timestamp() and status<>'paid'
  order by due_at,id limit least(greatest(coalesce(p_limit,50),1),200) for update skip locked
 loop
  processed:=processed+1;
  if rim_private.pay_bond_coupon(c.id) then paid:=paid+1; else waiting:=waiting+1; end if;
 end loop;
 return jsonb_build_object('processed',processed,'paid',paid,'awaiting_funding',waiting);
end;$$;

create or replace function rim_private.process_due_bond_redemptions(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path=pg_catalog,rim_private as $$
declare r record; processed integer:=0; paid integer:=0; waiting integer:=0;
begin
 for r in select instrument_id from rim_private.channel_bond_redemptions where due_at<=clock_timestamp() and status<>'paid'
  order by due_at,instrument_id limit least(greatest(coalesce(p_limit,50),1),200) for update skip locked
 loop
  processed:=processed+1;
  if exists(select 1 from rim_private.channel_bond_coupons where instrument_id=r.instrument_id and due_at<=clock_timestamp() and status<>'paid') then
   waiting:=waiting+1; continue;
  end if;
  perform rim_private.close_matured_security_market(r.instrument_id);
  if rim_private.pay_bond_redemption(r.instrument_id) then paid:=paid+1; else waiting:=waiting+1; end if;
 end loop;
 return jsonb_build_object('processed',processed,'paid',paid,'awaiting_funding',waiting);
end;$$;

revoke all on function rim_private.schedule_channel_bond_cashflows() from public,anon,authenticated;
revoke all on function rim_private.guard_channel_security_trade_before_maturity() from public,anon,authenticated;
revoke all on function rim_private.guard_channel_bond_terms_immutable() from public,anon,authenticated;
revoke all on function rim_private.close_matured_security_market(uuid) from public,anon,authenticated;
revoke all on function rim_private.snapshot_bond_coupon_entitlements(uuid) from public,anon,authenticated;
revoke all on function rim_private.snapshot_bond_redemption(uuid) from public,anon,authenticated;
revoke all on function rim_private.pay_bond_coupon(uuid) from public,anon,authenticated;
revoke all on function rim_private.pay_bond_redemption(uuid) from public,anon,authenticated;
revoke all on function rim_private.process_due_bond_coupons(integer) from public,anon,authenticated;
revoke all on function rim_private.process_due_bond_redemptions(integer) from public,anon,authenticated;

create or replace function public.rim_security_admin_process_bond_obligations(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public,rim_private as $$
declare coupons jsonb; redemptions jsonb;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if not exists(select 1 from public.app_user_roles where user_id=auth.uid() and role in ('admin','superadmin'))
 then raise exception 'security_admin_required' using errcode='42501'; end if;
 coupons:=rim_private.process_due_bond_coupons(p_limit);
 redemptions:=rim_private.process_due_bond_redemptions(p_limit);
 return jsonb_build_object('coupons',coupons,'redemptions',redemptions);
end;$$;

create or replace function public.rim_security_admin_list_bond_obligations(p_limit integer default 100)
returns table(obligation_type text,obligation_id uuid,instrument_id uuid,symbol text,issuer_user_id uuid,
 currency_code text,due_at timestamptz,status text,total_amount_minor_units bigint,attempt_count integer)
language plpgsql stable security definer set search_path=pg_catalog,auth,public,rim_private as $$
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if not exists(select 1 from public.app_user_roles where user_id=auth.uid() and role in ('admin','superadmin'))
 then raise exception 'security_admin_required' using errcode='42501'; end if;
 return query
 select q.obligation_type,q.obligation_id,q.instrument_id,q.symbol,q.issuer_user_id,q.currency_code,q.due_at,q.status,q.total_amount_minor_units,q.attempt_count
 from (
  select 'coupon'::text obligation_type,c.id obligation_id,c.instrument_id,i.symbol,i.issuer_user_id,i.currency_code,c.due_at,c.status,
   coalesce(sum(e.amount_minor_units),0)::bigint total_amount_minor_units,c.attempt_count
  from rim_private.channel_bond_coupons c join rim_private.channel_securities i on i.id=c.instrument_id
  left join rim_private.channel_bond_coupon_entitlements e on e.coupon_id=c.id
  where c.status<>'paid' group by c.id,i.id
  union all
  select 'redemption'::text,r.instrument_id obligation_id,r.instrument_id,i.symbol,i.issuer_user_id,i.currency_code,r.due_at,r.status,
   coalesce(sum(e.amount_minor_units),0)::bigint total_amount_minor_units,r.attempt_count
  from rim_private.channel_bond_redemptions r join rim_private.channel_securities i on i.id=r.instrument_id
  left join rim_private.channel_bond_redemption_entitlements e on e.instrument_id=r.instrument_id
  where r.status<>'paid' group by r.instrument_id,i.id
 ) q order by q.due_at,q.obligation_type limit least(greatest(coalesce(p_limit,100),1),200);
end;$$;

create or replace function public.rim_security_my_bond_cashflows(p_limit integer default 50)
returns table(cashflow_id uuid,instrument_id uuid,symbol text,instrument_name text,cashflow_type text,
 due_at timestamptz,status text,quantity_units bigint,amount_minor_units bigint,currency_code text,financial_transaction_id uuid)
language plpgsql stable security definer set search_path=pg_catalog,auth,rim_private as $$
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'invalid_cashflow_limit' using errcode='22023'; end if;
 return query select q.cashflow_id,q.instrument_id,q.symbol,q.instrument_name,q.cashflow_type,q.due_at,q.status,q.quantity_units,q.amount_minor_units,q.currency_code,q.financial_transaction_id
 from (
  select c.id cashflow_id,c.instrument_id,i.symbol,i.name instrument_name,'coupon'::text cashflow_type,c.due_at,c.status,e.quantity_units,e.amount_minor_units,i.currency_code,c.financial_transaction_id
  from rim_private.channel_bond_coupons c join rim_private.channel_securities i on i.id=c.instrument_id
  join rim_private.channel_bond_coupon_entitlements e on e.coupon_id=c.id where e.holder_user_id=auth.uid()
  union all
  select r.instrument_id cashflow_id,r.instrument_id,i.symbol,i.name instrument_name,'redemption'::text cashflow_type,r.due_at,r.status,e.quantity_units,e.amount_minor_units,i.currency_code,r.financial_transaction_id
  from rim_private.channel_bond_redemptions r join rim_private.channel_securities i on i.id=r.instrument_id
  join rim_private.channel_bond_redemption_entitlements e on e.instrument_id=r.instrument_id
  where e.holder_user_id=auth.uid() and e.amount_minor_units>0
 ) q order by q.due_at desc,q.cashflow_type limit p_limit;
end;$$;

revoke all on function public.rim_security_admin_process_bond_obligations(integer) from public,anon,authenticated;
revoke all on function public.rim_security_admin_list_bond_obligations(integer) from public,anon,authenticated;
revoke all on function public.rim_security_my_bond_cashflows(integer) from public,anon,authenticated;
grant execute on function public.rim_security_admin_process_bond_obligations(integer) to authenticated;
grant execute on function public.rim_security_admin_list_bond_obligations(integer) to authenticated;
grant execute on function public.rim_security_my_bond_cashflows(integer) to authenticated;

-- Supabase pg_cron is optional in local CI; when installed, process due cashflows automatically.
do $cron$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  execute 'select cron.unschedule(jobid) from cron.job where jobname in (''rim-channel-bond-coupons'',''rim-channel-bond-redemptions'')';
  execute 'select cron.schedule(''rim-channel-bond-coupons'',''* * * * *'',''select rim_private.process_due_bond_coupons(50)'')';
  execute 'select cron.schedule(''rim-channel-bond-redemptions'',''* * * * *'',''select rim_private.process_due_bond_redemptions(50)'')';
 end if;
end;$cron$;

comment on table rim_private.channel_bond_coupons is 'ACT/365 fixed coupon schedule; entitlement snapshot is immutable once recorded; underfunded payments retry until issuer funds the internal RIM wallet.';
comment on table rim_private.channel_bond_redemptions is 'Bond principal redemption at maturity; underfunded obligations remain awaiting_funding and retry.';
comment on table rim_private.channel_bond_coupon_entitlements is 'Record-date coupon entitlement snapshots; issuer-held treasury inventory is excluded.';
comment on table rim_private.channel_bond_redemption_entitlements is 'Maturity record-date holdings; issuer inventory is retired without a self-payment.';
comment on table rim_private.security_entries is 'Append-only security-unit journal; matured bond units are debited from user accounts and returned to clearing on redemption.';
comment on table rim_private.channel_securities is 'Closed-loop virtual channel securities. Bond coupons and principal are settled through the internal financial Ledger at due dates.';

commit;
