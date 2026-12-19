import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/archive/unapplied/20261220120000_rim_market_escrow_v1.sql',import.meta.url),'utf8');
const integration=await readFile(new URL('./sql/marketplace.integration.sql',import.meta.url),'utf8');
const surface=await readFile(new URL('../src/composition/financial-surface.js',import.meta.url),'utf8');
test('escrow extension stays staged and requires an empty v1 order table',()=>{
 assert.match(migration,/rim_market_escrow_requires_empty_v1_orders_reconcile_existing_orders_first/);
 assert.match(migration,/payment_hold_id uuid references rim_private\.financial_holds/);
 assert.match(migration,/status in \('escrowed','shipped','disputed','completed','refunded','cancelled'\)/);
});
test('checkout creates a non-expiring Ledger hold and never transfers to seller immediately',()=>{
 const a=migration.indexOf('function public.rim_market_place_order'),b=migration.indexOf('$$;',a)+3,fn=migration.slice(a,b);
 assert.match(fn,/rim_finance_create_hold/);assert.match(fn,/'infinity'::timestamptz/);assert.match(fn,/status/);
 assert.doesNotMatch(fn,/rim_finance_transfer/);
});
test('settlement is buyer-attributed, idempotent and double-entry balanced',()=>{
 assert.match(migration,/o\.buyer_user_id,'market-settle-'/);
 assert.match(migration,/buyer_account,o\.currency_code,'debit',o\.total_minor_units/);
 assert.match(migration,/seller_account,o\.currency_code,'credit',o\.total_minor_units/);
 assert.match(migration,/market_escrow_available_balance_changed/);
 assert.match(migration,/revoke all on function rim_private\.settle_marketplace_escrow\(uuid\) from public,anon,authenticated/);
});
test('dispute workflow requires buyer ownership, seller response and admin role',()=>{
 for(const n of ['rim_market_open_dispute','rim_market_respond_to_dispute','rim_market_admin_list_disputes','rim_market_admin_resolve_dispute'])assert.ok(migration.includes('function public.'+n));
 assert.match(migration,/role in \('admin','superadmin'\)/);assert.match(migration,/marketplace_dispute_events_are_append_only/);
 assert.match(migration,/refund_buyer/);assert.match(migration,/release_to_seller/);assert.match(migration,/seller_release_requires_shipment/);
});
test('dispute data remains private and RPC permissions are explicit',()=>{
 assert.match(migration,/alter table rim_private\.marketplace_disputes enable row level security/);
 assert.match(migration,/revoke all on rim_private\.marketplace_disputes,rim_private\.marketplace_dispute_events from public,anon,authenticated/);
 assert.match(migration,/grant execute on function public\.rim_market_admin_resolve_dispute\(uuid,text,text\) to authenticated/);
});
test('PostgreSQL fixture covers cancellation, refund and seller payout',()=>{
 for(const token of ['20261220120000_rim_market_escrow_v1.sql','market-order-cancel-0001','market-order-dispute-0001','market-order-dispute-0002','buyer balance must remain unchanged','admin dispute settlement debited administrator wallet'])assert.ok(integration.includes(token),'missing '+token);
});
test('market UI exposes buyer, seller and administrator dispute controls',()=>{
 for(const token of ['data-market-cancel','data-market-dispute-form','data-market-dispute-response','data-market-dispute-resolve','data-market-admin-disputes','сумма зарезервирована до подтверждения получения'])assert.ok(surface.includes(token),'missing '+token);
});
