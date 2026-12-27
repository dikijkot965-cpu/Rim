-- RIM Market escrow and dispute lifecycle v1. Production migration; closed-loop RIM currency only.
-- Depends on the catalogue migration immediately before this file and the installed Financial Ledger.
do $preflight$
begin
 if to_regclass('rim_private.marketplace_orders') is null or to_regclass('rim_private.marketplace_products') is null
 or to_regclass('rim_private.financial_holds') is null or to_regclass('rim_private.financial_transactions') is null
 or to_regclass('rim_private.financial_entries') is null
 or to_regprocedure('public.rim_finance_create_hold(text,bigint,text,timestamptz)') is null then
  raise exception 'rim_market_escrow_prerequisite_missing';
 end if;
 if exists(select 1 from rim_private.marketplace_orders) then
  raise exception 'rim_market_escrow_requires_empty_v1_orders_reconcile_existing_orders_first';
 end if;
end;$preflight$;

alter table rim_private.marketplace_orders add column payment_hold_id uuid references rim_private.financial_holds(id) on delete restrict;
alter table rim_private.marketplace_orders alter column payment_transaction_id drop not null;
alter table rim_private.marketplace_orders alter column payment_hold_id set not null;
alter table rim_private.marketplace_orders drop constraint if exists marketplace_orders_status_check;
alter table rim_private.marketplace_orders drop constraint if exists marketplace_order_state_timestamps;
alter table rim_private.marketplace_orders add constraint marketplace_orders_status_check
 check(status in ('escrowed','shipped','disputed','completed','refunded','cancelled'));
alter table rim_private.marketplace_orders add constraint marketplace_order_state_timestamps check(
 (status='escrowed' and shipped_at is null and completed_at is null)
 or (status='shipped' and shipped_at is not null and completed_at is null)
 or (status='disputed' and completed_at is null)
 or (status='completed' and shipped_at is not null and completed_at is not null)
 or (status='refunded' and completed_at is null)
 or (status='cancelled' and shipped_at is null and completed_at is null));
alter table rim_private.marketplace_orders add constraint marketplace_order_payment_state check(
 (status='completed' and payment_transaction_id is not null) or (status<>'completed' and payment_transaction_id is null));

create table rim_private.marketplace_disputes(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references rim_private.marketplace_orders(id) on delete restrict,
 buyer_user_id uuid not null references auth.users(id) on delete restrict,
 seller_user_id uuid not null references auth.users(id) on delete restrict,
 reason_code text not null check(reason_code in ('not_received','damaged','not_as_described','wrong_item','seller_unresponsive','other')),
 details text not null check(char_length(btrim(details)) between 10 and 3000),
 status text not null default 'open' check(status in ('open','resolved_buyer','resolved_seller')),
 seller_response text check(seller_response is null or char_length(seller_response)<=3000),
 seller_responded_at timestamptz,
 resolution_note text check(resolution_note is null or char_length(resolution_note)<=1000),
 resolved_by uuid references auth.users(id) on delete restrict,
 resolved_at timestamptz,
 created_at timestamptz not null default now(),
 constraint marketplace_dispute_resolution_state check(
  (status='open' and resolved_by is null and resolved_at is null and resolution_note is null)
  or (status in ('resolved_buyer','resolved_seller') and resolved_by is not null and resolved_at is not null and resolution_note is not null)));
create index marketplace_disputes_open_idx on rim_private.marketplace_disputes(created_at,id) where status='open';

create table rim_private.marketplace_dispute_events(
 id bigint generated always as identity primary key,
 dispute_id uuid not null references rim_private.marketplace_disputes(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 event_type text not null check(event_type in ('opened','seller_responded','refunded','released_to_seller')),
 note text not null default '' check(char_length(note)<=3000),
 created_at timestamptz not null default now());
create index marketplace_dispute_events_dispute_idx on rim_private.marketplace_dispute_events(dispute_id,created_at,id);
alter table rim_private.marketplace_disputes enable row level security;
alter table rim_private.marketplace_dispute_events enable row level security;
revoke all on rim_private.marketplace_disputes,rim_private.marketplace_dispute_events from public,anon,authenticated;
grant select,insert,update,delete on rim_private.marketplace_disputes,rim_private.marketplace_dispute_events to service_role;
grant usage,select on sequence rim_private.marketplace_dispute_events_id_seq to service_role;

create or replace function rim_private.guard_marketplace_dispute_event()
returns trigger language plpgsql set search_path=pg_catalog,rim_private as $$
begin raise exception 'marketplace_dispute_events_are_append_only' using errcode='55000'; end;$$;
create trigger marketplace_dispute_events_immutable before update or delete on rim_private.marketplace_dispute_events
for each row execute function rim_private.guard_marketplace_dispute_event();

-- Internal settlement helper: captures the buyer hold and posts a balanced transfer
-- under the buyer's ledger identity, including when an administrator resolves a dispute.
create or replace function rim_private.settle_marketplace_escrow(p_order_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare
 o rim_private.marketplace_orders%rowtype; h rim_private.financial_holds%rowtype;
 buyer_account uuid; seller_account uuid; tx uuid; old_tx rim_private.financial_transactions%rowtype;
 req_hash text; balance numeric; reserved numeric;
begin
 select * into o from rim_private.marketplace_orders where id=p_order_id for update;
 if not found then raise exception 'market_order_not_found' using errcode='P0002'; end if;
 if o.payment_transaction_id is not null then return o.payment_transaction_id; end if;
 if o.status not in ('shipped','disputed') then raise exception 'market_order_not_settleable' using errcode='55000'; end if;
 select * into h from rim_private.financial_holds where id=o.payment_hold_id for update;
 if not found or h.actor_user_id<>o.buyer_user_id or h.amount_minor_units<>o.total_minor_units
 or h.status<>'active' or h.expires_at<=clock_timestamp() then raise exception 'market_escrow_hold_unavailable' using errcode='55000'; end if;
 select id into buyer_account from rim_private.financial_accounts where id=h.account_id
 and owner_type='user' and owner_id=o.buyer_user_id and currency_code=o.currency_code and account_type='liability';
 if buyer_account is null then raise exception 'market_escrow_buyer_account_missing' using errcode='55000'; end if;
 insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
 values('user',o.seller_user_id,o.currency_code,'liability') on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
 select id into seller_account from rim_private.financial_accounts where owner_type='user'
 and owner_id=o.seller_user_id and currency_code=o.currency_code and account_type='liability';
 perform id from rim_private.financial_accounts where id in (buyer_account,seller_account) order by id for update;
 if (select count(*) from rim_private.financial_accounts where id in (buyer_account,seller_account) and status='active')<>2
 then raise exception 'market_escrow_account_not_active' using errcode='55000'; end if;
 update rim_private.financial_holds set status='captured',updated_at=clock_timestamp() where id=h.id and status='active';
 if not found then raise exception 'market_escrow_hold_not_capturable' using errcode='55000'; end if;
 select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
 into balance from rim_private.financial_entries where account_id=buyer_account;
 select coalesce(sum(amount_minor_units),0) into reserved from rim_private.financial_holds
 where account_id=buyer_account and status='active' and expires_at>clock_timestamp();
 if balance-reserved<o.total_minor_units then raise exception 'market_escrow_available_balance_changed' using errcode='23514'; end if;
 req_hash:=md5(concat_ws('|','market-escrow-settlement',o.id::text,o.buyer_user_id::text,o.seller_user_id::text,o.currency_code,o.total_minor_units::text));
 insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,reference,description)
 values(o.buyer_user_id,'market-settle-'||o.id::text,req_hash,'transfer',o.id::text,'RIM Market escrow settlement')
 on conflict(actor_user_id,idempotency_key) do nothing returning id into tx;
 if tx is null then
  select * into old_tx from rim_private.financial_transactions where actor_user_id=o.buyer_user_id and idempotency_key='market-settle-'||o.id::text;
  if old_tx.request_hash<>req_hash then raise exception 'market_settlement_idempotency_mismatch' using errcode='22023'; end if;
  if old_tx.status<>'posted' then raise exception 'market_settlement_not_posted' using errcode='55000'; end if;
  return old_tx.id;
 end if;
 insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
 values(tx,buyer_account,o.currency_code,'debit',o.total_minor_units),(tx,seller_account,o.currency_code,'credit',o.total_minor_units);
 update rim_private.financial_transactions set status='posted',posted_at=clock_timestamp() where id=tx;
 update rim_private.financial_accounts set updated_at=clock_timestamp() where id in (buyer_account,seller_account);
 return tx;
end;$$;
revoke all on function rim_private.settle_marketplace_escrow(uuid) from public,anon,authenticated;
revoke all on function rim_private.guard_marketplace_dispute_event() from public,anon,authenticated;

create or replace function public.rim_market_place_order(p_product_id uuid,p_quantity integer,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare actor_id uuid:=auth.uid(); p rim_private.marketplace_products%rowtype; old_order rim_private.marketplace_orders%rowtype;
 req_hash text; total numeric; hold_id uuid; order_id uuid; seller_id uuid;
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_product_id is null or p_quantity is null or p_quantity not between 1 and 10000
 or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$'
 then raise exception 'invalid_market_order' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor_id::text||':'||p_idempotency_key,0));
 req_hash:=md5(concat_ws('|',p_product_id::text,p_quantity::text));
 select * into old_order from rim_private.marketplace_orders where buyer_user_id=actor_id and idempotency_key=p_idempotency_key;
 if found then
  if old_order.request_hash<>req_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
  return jsonb_build_object('order_id',old_order.id,'status',old_order.status,'payment_hold_id',old_order.payment_hold_id,'replayed',true);
 end if;
 select p0.* into p from rim_private.marketplace_products p0 join rim_private.marketplace_sellers s
 on s.id=p0.seller_id and s.status='active'
 where p0.id=p_product_id and p0.status='active' and p0.age_restriction=0 and not p0.requires_age_verification
 for update of p0,s;
 if not found then raise exception 'product_not_available' using errcode='P0002'; end if;
 select user_id into seller_id from rim_private.marketplace_sellers where id=p.seller_id;
 if seller_id=actor_id then raise exception 'seller_cannot_buy_own_product' using errcode='22023'; end if;
 if p.stock_quantity<p_quantity then raise exception 'insufficient_product_stock' using errcode='23514'; end if;
 total:=p.price_minor_units::numeric*p_quantity::numeric;
 if total>9223372036854775807 then raise exception 'market_order_total_overflow' using errcode='22003'; end if;
 hold_id:=public.rim_finance_create_hold(p.currency_code,total::bigint,'market-hold-'||p_idempotency_key,'infinity'::timestamptz);
 update rim_private.marketplace_products set stock_quantity=stock_quantity-p_quantity,updated_at=now() where id=p.id;
 insert into rim_private.marketplace_orders(buyer_user_id,seller_user_id,product_id,quantity,unit_price_minor_units,total_minor_units,
 currency_code,payment_hold_id,idempotency_key,request_hash,status)
 values(actor_id,seller_id,p.id,p_quantity,p.price_minor_units,total::bigint,p.currency_code,hold_id,p_idempotency_key,req_hash,'escrowed')
 returning id into order_id;
 return jsonb_build_object('order_id',order_id,'status','escrowed','payment_hold_id',hold_id,'replayed',false);
end;$$;

create or replace function public.rim_market_seller_ship_order(p_order_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
 update rim_private.marketplace_orders set status='shipped',shipped_at=clock_timestamp()
 where id=p_order_id and seller_user_id=auth.uid() and status='escrowed';
 if not found then raise exception 'order_not_shippable' using errcode='42501'; end if; return true;
end;$$;

create or replace function public.rim_market_complete_order(p_order_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare actor_id uuid:=auth.uid(); o rim_private.marketplace_orders%rowtype; tx uuid;
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 select * into o from rim_private.marketplace_orders where id=p_order_id for update;
 if not found or o.buyer_user_id<>actor_id then raise exception 'market_order_not_found' using errcode='42501'; end if;
 if o.status='completed' then return true; end if;
 if o.status<>'shipped' then raise exception 'order_not_completable' using errcode='42501'; end if;
 tx:=rim_private.settle_marketplace_escrow(o.id);
 update rim_private.marketplace_orders set status='completed',completed_at=clock_timestamp(),payment_transaction_id=tx where id=o.id;
 return true;
end;$$;

create or replace function public.rim_market_cancel_order(p_order_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare actor_id uuid:=auth.uid(); o rim_private.marketplace_orders%rowtype;
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 select * into o from rim_private.marketplace_orders where id=p_order_id for update;
 if not found or o.buyer_user_id<>actor_id then raise exception 'market_order_not_found' using errcode='42501'; end if;
 if o.status='cancelled' then return true; end if;
 if o.status<>'escrowed' then raise exception 'market_order_not_cancellable' using errcode='55000'; end if;
 update rim_private.financial_holds set status='released',updated_at=clock_timestamp()
 where id=o.payment_hold_id and actor_user_id=actor_id and status='active';
 if not found then raise exception 'market_escrow_hold_not_releasable' using errcode='55000'; end if;
 update rim_private.marketplace_products set stock_quantity=least(stock_quantity+o.quantity,1000000),updated_at=clock_timestamp() where id=o.product_id;
 update rim_private.marketplace_orders set status='cancelled' where id=o.id; return true;
end;$$;

create or replace function public.rim_market_open_dispute(p_order_id uuid,p_reason_code text,p_details text)
returns uuid language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare actor_id uuid:=auth.uid(); o rim_private.marketplace_orders%rowtype; dispute_id uuid;
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_reason_code not in ('not_received','damaged','not_as_described','wrong_item','seller_unresponsive','other')
 or p_details is null or char_length(btrim(p_details)) not between 10 and 3000 then raise exception 'invalid_market_dispute' using errcode='22023'; end if;
 select * into o from rim_private.marketplace_orders where id=p_order_id for update;
 if not found or o.buyer_user_id<>actor_id then raise exception 'market_order_not_found' using errcode='42501'; end if;
 if o.status not in ('escrowed','shipped') then raise exception 'market_order_not_disputable' using errcode='55000'; end if;
 insert into rim_private.marketplace_disputes(order_id,buyer_user_id,seller_user_id,reason_code,details)
 values(o.id,o.buyer_user_id,o.seller_user_id,p_reason_code,btrim(p_details)) returning id into dispute_id;
 update rim_private.marketplace_orders set status='disputed' where id=o.id;
 insert into rim_private.marketplace_dispute_events(dispute_id,actor_user_id,event_type,note)
 values(dispute_id,actor_id,'opened',btrim(p_details)); return dispute_id;
end;$$;

create or replace function public.rim_market_respond_to_dispute(p_dispute_id uuid,p_response text)
returns boolean language plpgsql security definer set search_path=pg_catalog,auth,rim_private as $$
declare actor_id uuid:=auth.uid(); d rim_private.marketplace_disputes%rowtype;
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if p_response is null or char_length(btrim(p_response)) not between 5 and 3000 then raise exception 'invalid_market_dispute_response' using errcode='22023'; end if;
 select * into d from rim_private.marketplace_disputes where id=p_dispute_id for update;
 if not found or d.seller_user_id<>actor_id or d.status<>'open' then raise exception 'market_dispute_not_respondable' using errcode='42501'; end if;
 update rim_private.marketplace_disputes set seller_response=btrim(p_response),seller_responded_at=clock_timestamp() where id=d.id;
 insert into rim_private.marketplace_dispute_events(dispute_id,actor_user_id,event_type,note)
 values(d.id,actor_id,'seller_responded',btrim(p_response)); return true;
end;$$;

create or replace function public.rim_market_admin_list_disputes(p_limit integer default 50)
returns table(dispute_id uuid,order_id uuid,product_name text,buyer_user_id uuid,seller_user_id uuid,total_minor_units bigint,
currency_code text,order_status text,shipped_at timestamptz,reason_code text,details text,seller_response text,created_at timestamptz)
language plpgsql stable security definer set search_path=pg_catalog,auth,public,rim_private as $$
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if not exists(select 1 from public.app_user_roles where user_id=auth.uid() and role in ('admin','superadmin')) then raise exception 'market_admin_required' using errcode='42501'; end if;
 return query select d.id,o.id,p.name,d.buyer_user_id,d.seller_user_id,o.total_minor_units,o.currency_code,o.status,o.shipped_at,
 d.reason_code,d.details,d.seller_response,d.created_at from rim_private.marketplace_disputes d
 join rim_private.marketplace_orders o on o.id=d.order_id join rim_private.marketplace_products p on p.id=o.product_id
 where d.status='open' order by d.created_at,d.id limit least(greatest(coalesce(p_limit,50),1),100);
end;$$;

create or replace function public.rim_market_admin_resolve_dispute(p_dispute_id uuid,p_decision text,p_note text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public,rim_private as $$
declare actor_id uuid:=auth.uid(); d rim_private.marketplace_disputes%rowtype; o rim_private.marketplace_orders%rowtype; tx uuid;
begin
 if actor_id is null then raise exception 'authentication_required' using errcode='28000'; end if;
 if not exists(select 1 from public.app_user_roles where user_id=actor_id and role in ('admin','superadmin')) then raise exception 'market_admin_required' using errcode='42501'; end if;
 if p_decision not in ('refund_buyer','release_to_seller') or p_note is null or char_length(btrim(p_note)) not between 5 and 1000 then raise exception 'invalid_market_dispute_resolution' using errcode='22023'; end if;
 select * into d from rim_private.marketplace_disputes where id=p_dispute_id for update;
 if not found then raise exception 'market_dispute_not_found' using errcode='P0002'; end if;
 if d.status<>'open' then return jsonb_build_object('dispute_id',d.id,'status',d.status,'replayed',true); end if;
 select * into o from rim_private.marketplace_orders where id=d.order_id for update;
 if p_decision='release_to_seller' then
  if o.shipped_at is null then raise exception 'seller_release_requires_shipment' using errcode='55000'; end if;
  tx:=rim_private.settle_marketplace_escrow(o.id);
  update rim_private.marketplace_orders set status='completed',completed_at=clock_timestamp(),payment_transaction_id=tx where id=o.id;
  update rim_private.marketplace_disputes set status='resolved_seller',resolution_note=btrim(p_note),resolved_by=actor_id,resolved_at=clock_timestamp() where id=d.id;
  insert into rim_private.marketplace_dispute_events(dispute_id,actor_user_id,event_type,note) values(d.id,actor_id,'released_to_seller',btrim(p_note));
  return jsonb_build_object('dispute_id',d.id,'status','resolved_seller','payment_transaction_id',tx,'replayed',false);
 end if;
 update rim_private.financial_holds set status='released',updated_at=clock_timestamp()
 where id=o.payment_hold_id and actor_user_id=o.buyer_user_id and status='active';
 if not found then raise exception 'market_escrow_hold_not_refundable' using errcode='55000'; end if;
 if o.shipped_at is null then update rim_private.marketplace_products set stock_quantity=least(stock_quantity+o.quantity,1000000),updated_at=clock_timestamp() where id=o.product_id; end if;
 update rim_private.marketplace_orders set status='refunded' where id=o.id;
 update rim_private.marketplace_disputes set status='resolved_buyer',resolution_note=btrim(p_note),resolved_by=actor_id,resolved_at=clock_timestamp() where id=d.id;
 insert into rim_private.marketplace_dispute_events(dispute_id,actor_user_id,event_type,note) values(d.id,actor_id,'refunded',btrim(p_note));
 return jsonb_build_object('dispute_id',d.id,'status','resolved_buyer','replayed',false);
end;$$;

drop function public.rim_market_my_orders(integer);
create function public.rim_market_my_orders(p_limit integer default 50)
returns table(order_id uuid,product_id uuid,product_name text,quantity integer,total_minor_units bigint,currency_code text,status text,
created_at timestamptz,shipped_at timestamptz,completed_at timestamptz,buyer_user_id uuid,seller_user_id uuid,
dispute_id uuid,dispute_status text,dispute_reason_code text)
language sql stable security definer set search_path=pg_catalog,auth,rim_private as $$
 select o.id,o.product_id,p.name,o.quantity,o.total_minor_units,o.currency_code,o.status,o.created_at,o.shipped_at,o.completed_at,
 o.buyer_user_id,o.seller_user_id,d.id,d.status,d.reason_code from rim_private.marketplace_orders o
 join rim_private.marketplace_products p on p.id=o.product_id left join rim_private.marketplace_disputes d on d.order_id=o.id
 where o.buyer_user_id=auth.uid() or o.seller_user_id=auth.uid()
 order by o.created_at desc,o.id desc limit least(greatest(coalesce(p_limit,50),1),100)
$$;

revoke all on function public.rim_market_place_order(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.rim_market_seller_ship_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_complete_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_cancel_order(uuid) from public,anon,authenticated;
revoke all on function public.rim_market_open_dispute(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rim_market_respond_to_dispute(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_market_admin_list_disputes(integer) from public,anon,authenticated;
revoke all on function public.rim_market_admin_resolve_dispute(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rim_market_my_orders(integer) from public,anon,authenticated;
grant execute on function public.rim_market_place_order(uuid,integer,text) to authenticated;
grant execute on function public.rim_market_seller_ship_order(uuid) to authenticated;
grant execute on function public.rim_market_complete_order(uuid) to authenticated;
grant execute on function public.rim_market_cancel_order(uuid) to authenticated;
grant execute on function public.rim_market_open_dispute(uuid,text,text) to authenticated;
grant execute on function public.rim_market_respond_to_dispute(uuid,text) to authenticated;
grant execute on function public.rim_market_admin_list_disputes(integer) to authenticated;
grant execute on function public.rim_market_admin_resolve_dispute(uuid,text,text) to authenticated;
grant execute on function public.rim_market_my_orders(integer) to authenticated;
commit;
