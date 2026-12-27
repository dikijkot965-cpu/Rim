import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration=await readFile(new URL('../supabase/migrations/20261227062000_rim_market_catalogue_v1.sql',import.meta.url),'utf8');
const integration=await readFile(new URL('./sql/marketplace.integration.sql',import.meta.url),'utf8');

test('production marketplace migration uses the existing ledger and keeps checkout internal-ledger only',()=>{
  assert.match(migration,/create table if not exists rim_private\.marketplace_products/);
  assert.match(migration,/public\.rim_finance_transfer\(v_seller_user,v_product\.currency_code,v_total::bigint,'market-order-'\|\|p_idempotency_key\)/);
  assert.match(migration,/pg_advisory_xact_lock/);
  assert.match(migration,/for update of p/);
  assert.match(migration,/revoke all on rim_private\.marketplace_sellers/);
  assert.match(migration,/grant execute on function public\.rim_market_place_order/);
  assert.doesNotMatch(migration,/grant (select|insert|update|delete) on rim_private\.marketplace_(products|orders) to authenticated/i);
});

test('marketplace migration enforces moderation, safe catalogue and verified purchase reviews',()=>{
  assert.match(migration,/status='active' and p\.age_restriction=0 and not p\.requires_age_verification/);
  assert.match(migration,/market_admin_required/);
  assert.match(migration,/completed_purchase_required/);
  assert.match(migration,/marketplace_order_buyer_idempotency/);
  assert.match(migration,/marketplace_order_state_timestamps/);
  assert.match(migration,/rim_market_admin_list_pending_sellers/);
  assert.match(migration,/rim_market_admin_list_pending_products/);
});

test('PostgreSQL integration fixture exercises atomic checkout, idempotency and order lifecycle',()=>{
  for(const token of ['rim_market_place_order','market-order-test-001','rim_market_seller_ship_order','rim_market_complete_order','rim_market_create_review','marketplace private tables are directly exposed'])assert.ok(integration.includes(token),'missing '+token);
});

test('production marketplace migration has one terminal commit and no orphaned SQL tail',()=>{
  assert.equal(migration.toLowerCase().split('commit;').length-1,1);
  assert.equal(migration.trimEnd().toLowerCase().endsWith('commit;'),true);
});
