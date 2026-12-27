\set ON_ERROR_STOP on
-- Runs only after financial-core-ledger.integration.sql and channel-securities-market.integration.sql
-- in a disposable PostgreSQL 17 database. Never run against production.
\i supabase/migrations/20261227062836_rim_market_catalogue_v1.sql
\i supabase/migrations/20261227062842_rim_market_escrow_v1.sql
\i supabase/migrations/20261227062847_rim_market_completion_v1.sql
\i supabase/migrations/20261227062849_rim_market_shipment_tracking_v1.sql
\i supabase/migrations/20261227063022_rim_market_fk_indexes_v1.sql

insert into auth.users(id) values ('00000000-0000-4000-8000-000000000004') on conflict(id) do nothing;

set role authenticated;
do $market$
declare
  v_seller_id uuid; v_product_id uuid; expensive_product_id uuid; restricted_product_id uuid;
  order_result jsonb; replay jsonb; v_order_id uuid; snapshot record;
  seller_balance_before bigint:=0; seller_balance_now bigint:=0; admin_balance_before bigint:=0; admin_balance_now bigint:=0;
  admin_id constant uuid:='00000000-0000-4000-8000-000000000001';
  seller_user constant uuid:='00000000-0000-4000-8000-000000000003';
  buyer_user constant uuid:='00000000-0000-4000-8000-000000000004';
begin
  -- The preceding ledger fixture intentionally freezes user 2 to test frozen-account guards.
  -- Use the still-active user 3 as seller and a separate active buyer identity.
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  perform public.rim_finance_issue_to_user(buyer_user,'TST',5000,'market-buyer-issue-001');
  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='TST'),0) into seller_balance_before;
  v_seller_id:=public.rim_market_register_seller('Test Seller','Seller profile for isolated integration tests');
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if (select count(*) from public.rim_market_admin_list_pending_sellers(20) s where s.seller_id=v_seller_id)<>1 then raise exception 'pending seller moderation queue is incomplete'; end if;
  if not public.rim_market_admin_review_seller(v_seller_id,'active') then raise exception 'seller approval failed'; end if;

  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  v_product_id:=public.rim_market_create_product(
    'books','Integration Test Book','A detailed description for the marketplace integration test',
    'RIM Press','TST',1000::bigint,10,'["https://example.test/book.png"]'::jsonb,
    '{"pages":"240"}'::jsonb,0::smallint,false
  );
  expensive_product_id:=public.rim_market_create_product(
    'books','Expensive Integration Book','A detailed description for the expensive marketplace test',
    null,'TST',999999::bigint,5,'["https://example.test/expensive.png"]'::jsonb,'{}'::jsonb,0::smallint,false
  );
  restricted_product_id:=public.rim_market_create_product(
    'books','Restricted Fixture Item','A private age-restricted fixture used only to test catalogue and checkout guards',
    null,'TST',1000::bigint,5,'["https://example.test/restricted.png"]'::jsonb,'{}'::jsonb,18::smallint,true
  );
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if (select count(*) from public.rim_market_admin_list_pending_products(20) p where p.product_id in (v_product_id,expensive_product_id,restricted_product_id))<>3 then raise exception 'pending product moderation queue is incomplete'; end if;
  perform public.rim_market_admin_moderate_product(v_product_id,'active','approved');
  perform public.rim_market_admin_moderate_product(expensive_product_id,'active','approved');
  perform public.rim_market_admin_moderate_product(restricted_product_id,'active','approved');

  perform set_config('request.jwt.claim.sub',buyer_user::text,false);
  if (select count(*) from public.rim_market_list_products('',null,30,0) p where p.product_id=v_product_id) < 1 then
    raise exception 'moderated product missing from catalogue';
  end if;
  if (select count(*) from public.rim_market_list_products('',null,30,0) p where p.product_id=restricted_product_id) <> 0 then
    raise exception 'age-restricted product escaped the public catalogue filter';
  end if;
  begin
    perform public.rim_market_place_order(restricted_product_id,1,'market-order-restricted-001');
    raise exception 'age-restricted product was purchasable';
  exception when no_data_found then null; end;
  order_result:=public.rim_market_place_order(v_product_id,2,'market-order-test-001');
  v_order_id:=(order_result->>'order_id')::uuid;
  if order_result->>'status'<>'escrowed' or (order_result->>'replayed')::boolean then raise exception 'market checkout did not post'; end if;
  replay:=public.rim_market_place_order(v_product_id,2,'market-order-test-001');
  if (replay->>'replayed')::boolean is distinct from true or replay->>'order_id'<>v_order_id::text then
    raise exception 'market checkout idempotency replay failed';
  end if;
  begin
    perform public.rim_market_place_order(v_product_id,3,'market-order-test-001');
    raise exception 'market idempotency key accepted changed quantity';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.rim_market_place_order(expensive_product_id,1,'market-order-test-002');
    raise exception 'market checkout allowed insufficient funds';
  exception when check_violation then null; end;

  select * into snapshot from public.rim_market_list_products('',null,30,0) p where p.product_id=v_product_id;
  if snapshot.stock_quantity<>8 then raise exception 'product stock was not decremented exactly once'; end if;
  select * into snapshot from public.rim_finance_my_accounts() where currency_code='TST';
  if snapshot.balance_minor_units<>5000 then raise exception 'buyer balance must remain unchanged while funds are held: %',snapshot.balance_minor_units; end if;
  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='TST'),0) into seller_balance_now;
  if seller_balance_now<>seller_balance_before then raise exception 'seller received funds before delivery confirmation: % vs baseline %',seller_balance_now,seller_balance_before; end if;

  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  if not public.rim_market_seller_update_stock(v_product_id,10) then raise exception 'seller stock update failed'; end if;
  if (select stock_quantity from public.rim_market_seller_list_products(20) where product_id=v_product_id)<>10 then raise exception 'seller inventory view returned wrong stock'; end if;
  if (public.rim_market_seller_dashboard()->'products'->>'active')::integer<2 then raise exception 'seller dashboard omitted active products'; end if;
  begin
    perform public.rim_market_seller_ship_order_with_tracking(v_order_id,'RIM Delivery','TRACK-TEST-001','http://track.example.test/001');
    raise exception 'shipment accepted a non-HTTPS tracking URL';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.rim_market_seller_ship_order_with_tracking(v_order_id,'RIM Delivery','TRACK-TEST-001','https://attacker@track.example.test/001');
    raise exception 'shipment accepted a credential-bearing tracking URL';
  exception when invalid_parameter_value then null; end;
  if not public.rim_market_seller_ship_order_with_tracking(v_order_id,'RIM Delivery','TRACK-TEST-001','https://track.example.test/001') then raise exception 'seller shipment transition failed'; end if;
  if not public.rim_market_seller_ship_order_with_tracking(v_order_id,'RIM Delivery','TRACK-TEST-001','https://track.example.test/001') then raise exception 'shipment retry was not idempotent'; end if;
  if (select count(*) from public.rim_market_my_orders(50) o where o.order_id=v_order_id and o.shipping_carrier='RIM Delivery' and o.tracking_number='TRACK-TEST-001' and o.tracking_url='https://track.example.test/001')<>1 then raise exception 'shipment tracking details missing from order history'; end if;
  begin
    perform public.rim_market_seller_ship_order_with_tracking(v_order_id,'Different Carrier','TRACK-CHANGED','https://track.example.test/changed');
    raise exception 'seller changed shipment metadata after shipping';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',buyer_user::text,false);
  if not public.rim_market_complete_order(v_order_id) then raise exception 'buyer completion transition failed'; end if;
  if not public.rim_market_complete_order(v_order_id) then raise exception 'buyer completion replay failed'; end if;
  select * into snapshot from public.rim_finance_my_accounts() where currency_code='TST';
  if snapshot.balance_minor_units<>3000 then raise exception 'buyer balance incorrect after escrow settlement'; end if;
  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='TST'),0) into seller_balance_now;
  if seller_balance_now<>seller_balance_before+2000 then raise exception 'seller balance incorrect after escrow settlement: % baseline %',seller_balance_now,seller_balance_before; end if;
  perform set_config('request.jwt.claim.sub',buyer_user::text,false);
  perform public.rim_market_create_review(v_order_id,5::smallint,'Verified purchase review');
  if (select count(*) from public.rim_market_product_reviews(v_product_id,20,0) r where r.rating=5 and r.body='Verified purchase review')<>1 then raise exception 'verified product review missing from public-safe review feed'; end if;
  begin
    perform public.rim_market_create_review(v_order_id,4::smallint,'Duplicate review');
    raise exception 'duplicate review accepted';
  exception when unique_violation then null; end;
  if (select count(*) from public.rim_market_my_orders(50) o where o.order_id=v_order_id and o.status='completed' and o.review_id is not null)<>1 then
    raise exception 'completed order missing from buyer history';
  end if;

  order_result:=public.rim_market_place_order(v_product_id,1,'market-order-cancel-0001');
  v_order_id:=(order_result->>'order_id')::uuid;
  if order_result->>'status'<>'escrowed' then raise exception 'cancel order did not enter escrow'; end if;
  if not public.rim_market_cancel_order(v_order_id) then raise exception 'pre-shipment cancellation failed'; end if;
  select * into snapshot from public.rim_market_list_products('',null,30,0) p where p.product_id=v_product_id;
  if snapshot.stock_quantity<>10 then raise exception 'cancelled order did not restore stock'; end if;
  order_result:=public.rim_market_place_order(v_product_id,1,'market-order-dispute-0001');
  v_order_id:=(order_result->>'order_id')::uuid;
  v_seller_id:=public.rim_market_open_dispute(v_order_id,'not_as_described','The item does not match the listing description.');
  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  perform public.rim_market_respond_to_dispute(v_seller_id,'We reviewed the listing and can provide additional product details.');
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if (select count(*) from public.rim_market_admin_list_disputes(20) d where d.dispute_id=v_seller_id)<>1 then raise exception 'admin dispute queue omitted open dispute'; end if;
  perform public.rim_market_admin_resolve_dispute(v_seller_id,'refund_buyer','The evidence supports a full buyer refund.');
  select o.status into snapshot from public.rim_market_my_orders(50) o where o.order_id=v_order_id;
  if snapshot.status<>'refunded' then raise exception 'buyer refund did not close order'; end if;
  perform set_config('request.jwt.claim.sub',buyer_user::text,false);
  select * into snapshot from public.rim_finance_my_accounts() where currency_code='TST';
  if snapshot.balance_minor_units<>3000 then raise exception 'buyer refund did not release held funds'; end if;
  order_result:=public.rim_market_place_order(v_product_id,1,'market-order-dispute-0002');
  v_order_id:=(order_result->>'order_id')::uuid;
  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  perform public.rim_market_seller_ship_order_with_tracking(v_order_id,'RIM Delivery','TRACK-DISPUTE-001','https://track.example.test/dispute');
  perform set_config('request.jwt.claim.sub',buyer_user::text,false);
  v_seller_id:=public.rim_market_open_dispute(v_order_id,'not_received','The delivery confirmation is disputed by the buyer.');
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='TST'),0) into admin_balance_before;
  perform public.rim_market_admin_resolve_dispute(v_seller_id,'release_to_seller','Shipment evidence supports seller settlement.');
  select o.status into snapshot from public.rim_market_my_orders(50) o where o.order_id=v_order_id;
  if snapshot.status<>'completed' then raise exception 'seller dispute resolution did not settle order'; end if;
  perform set_config('request.jwt.claim.sub',seller_user::text,false);
  select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='TST'),0) into seller_balance_now;
  if seller_balance_now<>seller_balance_before+3000 then raise exception 'admin dispute settlement did not credit seller: % baseline %',seller_balance_now,seller_balance_before; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='TST'),0) into admin_balance_now;
  if admin_balance_now<>admin_balance_before then raise exception 'admin dispute settlement changed administrator wallet: % baseline %',admin_balance_now,admin_balance_before; end if;

  -- The authorization assertion must execute as the buyer, not as the
  -- administrator who just resolved the dispute above.
  perform set_config('request.jwt.claim.sub',buyer_user::text,false);
  begin
    perform public.rim_market_seller_ship_order_with_tracking(v_order_id,'Unauthorized Carrier','TRACK-UNAUTHORIZED','https://track.example.test/unauthorized');
    raise exception 'buyer was allowed to update seller shipment';
  exception when insufficient_privilege then null; end;
  begin
    perform public.rim_market_seller_update_stock(v_product_id,99);
    raise exception 'buyer was allowed to update seller inventory';
  exception when insufficient_privilege then null; end;
  begin
    perform public.rim_market_admin_moderate_product(v_product_id,'active','unauthorized');
    raise exception 'buyer was allowed to moderate products';
  exception when insufficient_privilege then null; end;
end
$market$;
reset role;

do $market_acl$
begin
  if has_table_privilege('authenticated','rim_private.marketplace_products','select')
     or has_table_privilege('authenticated','rim_private.marketplace_orders','insert')
     or has_table_privilege('authenticated','rim_private.marketplace_disputes','select')
     or has_table_privilege('authenticated','rim_private.marketplace_dispute_events','insert')
     or has_table_privilege('anon','rim_private.marketplace_sellers','select') then
    raise exception 'marketplace private tables are directly exposed';
  end if;
  if not has_function_privilege('authenticated','public.rim_market_seller_list_products(integer)','execute')
     or has_function_privilege('anon','public.rim_market_seller_list_products(integer)','execute')
     or not has_function_privilege('authenticated','public.rim_market_product_reviews(uuid,integer,integer)','execute')
     or has_function_privilege('anon','public.rim_market_product_reviews(uuid,integer,integer)','execute')
     or not has_function_privilege('authenticated','public.rim_market_place_order(uuid,integer,text)','execute')
     or has_function_privilege('anon','public.rim_market_place_order(uuid,integer,text)','execute')
     or not has_function_privilege('authenticated','public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text)','execute')
     or has_function_privilege('anon','public.rim_market_seller_ship_order_with_tracking(uuid,text,text,text)','execute')
     or has_function_privilege('authenticated','public.rim_market_seller_ship_order(uuid)','execute')
     or not has_function_privilege('authenticated','public.rim_market_open_dispute(uuid,text,text)','execute')
     or has_function_privilege('anon','public.rim_market_admin_resolve_dispute(uuid,text,text)','execute') then
    raise exception 'marketplace order RPC grants are incorrect';
  end if;
end
$market_acl$;

select 'RIM Market PostgreSQL 17 integration passed' as result;
