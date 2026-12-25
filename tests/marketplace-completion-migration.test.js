import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/archive/unapplied/20261226120000_rim_market_completion_v1.sql',import.meta.url),'utf8');
const integration=await readFile(new URL('./sql/marketplace.integration.sql',import.meta.url),'utf8');
test('completion RPC migration remains staged and never grants direct table access',()=>{
 assert.match(migration,/rim_market_seller_list_products/);
 assert.match(migration,/rim_market_seller_update_stock/);
 assert.match(migration,/rim_market_seller_dashboard/);
 assert.match(migration,/rim_market_product_reviews/);
 assert.match(migration,/revoke all on function public\.rim_market_product_reviews/);
 assert.match(migration,/grant execute on function public\.rim_market_product_reviews\(uuid,integer,integer\) to authenticated/);
 assert.equal(migration.toLowerCase().split('commit;').length-1,1);
 assert.equal(migration.trimEnd().toLowerCase().endsWith('commit;'),true);
});
test('seller inventory mutation is owner-scoped and bounded',()=>{
 assert.match(migration,/where s\.user_id=actor_id and s\.status='active'/);
 assert.match(migration,/p_stock_quantity not between 0 and 1000000/);
 assert.match(migration,/p\.seller_id=v_seller_id and p\.status in \('draft','active','rejected'\)/);
 assert.doesNotMatch(migration,/p\.seller_id=seller_id/);
});
test('dashboard aggregates only the authenticated seller own records',()=>{
 assert.match(migration,/where seller_user_id=actor_id/);
 assert.match(migration,/status='completed'/);
 assert.match(migration,/settled_by_currency/);
 assert.match(migration,/sum\(total_minor_units\)::text as gross_minor_units/);
});
test('review feed is authenticated, active-product scoped and paginated',()=>{
 assert.match(migration,/p\.status='active'/);
 assert.match(migration,/p_limit not between 1 and 50/);
 assert.match(migration,/p_offset not between 0 and 5000/);
 assert.match(migration,/reviewer_label/);
});
test('PostgreSQL fixture applies completion migration and checks inventory, reviews and seller metrics',()=>{
 for(const token of ['20261226120000_rim_market_completion_v1.sql','rim_market_seller_update_stock','rim_market_product_reviews','rim_market_seller_dashboard','buyer was allowed to update seller inventory']) assert.ok(integration.includes(token),'missing '+token);
});

test('order history exposes whether a completed order already has a verified review',()=>{
 assert.match(migration,/drop function public\.rim_market_my_orders\(integer\)/);
 assert.match(migration,/left join rim_private\.marketplace_reviews r on r\.order_id=o\.id/);
 assert.match(migration,/dispute_reason_code text,review_id uuid/);
 assert.match(integration,/o\.review_id is not null/);
});

test('replacement order-history RPC has a valid dollar-quoted SQL body',()=>{
 assert.match(migration,/language sql stable security definer set search_path=pg_catalog,auth,rim_private as \$\$/);
 assert.match(migration,/order by o\.created_at desc,o\.id desc limit least\(greatest\(coalesce\(p_limit,50\),1\),100\)\s+\$\$;/);
});

test('review RPC uses a minimal trusted search path',()=>{
 assert.doesNotMatch(migration,/set search_path=pg_catalog,auth,public,rim_private/);
 assert.match(migration,/left join public\.profiles profile/);
});

test('all staged completion RPC bodies use balanced dollar delimiters',()=>{
 assert.doesNotMatch(migration,/\bas \$(?!\$)/);
 assert.match(migration,/rim_market_product_reviews\([\s\S]*?set search_path=pg_catalog,auth,rim_private\s+as \$\$/);
});

const shipmentMigration=await readFile(new URL('../supabase/archive/unapplied/20261226180000_rim_market_shipment_tracking_v1.sql',import.meta.url),'utf8');
test('shipment migration persists bounded tracking metadata and keeps the legacy bypass closed',()=>{
 assert.match(shipmentMigration,/add column if not exists shipping_carrier/);
 assert.match(shipmentMigration,/marketplace_order_tracking_pair/);
 assert.match(shipmentMigration,/marketplace_order_tracking_url_https/);
 assert.ok(shipmentMigration.includes("url_value !~ '^https://[^/@[:space:]]+"),'database RPC must reject credential-bearing tracking URLs');
 assert.match(shipmentMigration,/rim_market_seller_ship_order_with_tracking/);
 assert.match(shipmentMigration,/order_row\.seller_user_id<>actor_id/);
 assert.match(shipmentMigration,/order_row\.status='shipped'/);
 assert.match(shipmentMigration,/revoke all on function public\.rim_market_seller_ship_order\(uuid\) from public,anon,authenticated/);
 assert.match(shipmentMigration,/grant execute on function public\.rim_market_seller_ship_order_with_tracking\(uuid,text,text,text\) to authenticated/);
 assert.match(shipmentMigration,/shipping_carrier text,tracking_number text,tracking_url text/);
 assert.equal(shipmentMigration.toLowerCase().split('commit;').length-1,1);
 assert.equal(shipmentMigration.trimEnd().toLowerCase().endsWith('commit;'),true);
 assert.equal(shipmentMigration.toLowerCase().split('commit;')[1].trim(),'');
});
test('shipment PostgreSQL fixture rejects insecure URLs and verifies idempotent tracking persistence',()=>{
 for(const token of ['20261226180000_rim_market_shipment_tracking_v1.sql','http://track.example.test/001','shipment retry was not idempotent','shipment tracking details missing from order history','authenticated\',\'public.rim_market_seller_ship_order(uuid)\',\'execute']) assert.ok(integration.includes(token),'missing '+token);
});
