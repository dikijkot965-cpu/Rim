import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/archive/unapplied/20261217150000_rim_channel_securities_market_v1.sql',import.meta.url),'utf8');
const bondSql=await readFile(new URL('../supabase/archive/unapplied/20261220150000_rim_channel_securities_bond_lifecycle_v1.sql',import.meta.url),'utf8');
const integration=await readFile(new URL('./sql/channel-securities-market.integration.sql',import.meta.url),'utf8');

test('migration has an explicit fail-closed prerequisite gate',()=>{
  assert.match(sql,/rim_channel_securities_prerequisite_missing/);
  assert.match(sql,/to_regclass\('rim_private\.financial_entries'\)/);
  assert.match(sql,/to_regclass\('public\.channels'\)/);
});
test('securities positions use a separate append-only balanced journal',()=>{
  assert.match(sql,/create table rim_private\.security_transactions/i);
  assert.match(sql,/create table rim_private\.security_entries/i);
  assert.match(sql,/security_entries_are_append_only/);
  assert.match(sql,/security_transaction_not_balanced/);
  assert.match(sql,/security_position_cannot_be_negative/);
});
test('cash and securities settlement are coupled inside one server transaction',()=>{
  assert.match(sql,/create or replace function public\.rim_security_place_limit_order/i);
  assert.match(sql,/create or replace function public\.rim_security_my_channels/i);
  assert.match(sql,/currency_fraction_digits smallint/i);
  assert.match(sql,/coupon_rate_bps integer/i);
  assert.match(sql,/maturity_at timestamptz/i);
  assert.match(sql,/rim_private\.financial_transactions/);
  assert.match(sql,/rim_private\.financial_entries/);
  assert.match(sql,/rim_private\.security_entries/);
  assert.match(sql,/rim_private\.security_trades/);
  assert.match(sql,/resting order.{0,8}price/i);
});
test('private tables are not directly granted to app roles',()=>{
  assert.match(sql,/revoke all on all tables in schema rim_private from public,anon,authenticated/i);
  assert.match(sql,/grant execute on function public\.rim_security_place_limit_order/i);
  assert.match(sql,/revoke all on function public\.rim_security_place_limit_order[\s\S]*?from public,anon/i);
  assert.match(sql,/alter table rim_private\.security_entries enable row level security/i);
});
test('quote events expose public-safe fields and support Realtime',()=>{
  assert.match(sql,/create table public\.rim_security_quote_ticks/i);
  assert.match(sql,/grant select on public\.rim_security_quote_ticks to authenticated/i);
  assert.match(sql,/alter publication supabase_realtime add table public\.rim_security_quote_ticks/i);
  assert.doesNotMatch(sql,/buyer_user_id.*rim_security_quote_ticks/i);
});

test('bond lifecycle schedules ACT/365 coupons and a fixed maturity redemption',()=>{
  assert.match(bondSql,/period_days numeric\(12,6\)/);
  assert.match(bondSql,/coupon_rate_bps::numeric\*v_days::numeric\/\(10000\*365\)/);
  assert.match(bondSql,/channel_bond_redemptions/);
  assert.match(bondSql,/bond_terms_are_immutable_after_issuance/);
  assert.match(bondSql,/rim_bond_lifecycle_requires_no_existing_bonds_backfill_schedule_before_rollout/);
});
test('coupon entitlements snapshot external holders; maturity redemption retires all outstanding units',()=>{
  assert.match(bondSql,/a\.owner_id<>i\.issuer_user_id/);
  assert.match(bondSql,/is_issuer_inventory/);
  assert.match(bondSql,/Burn all outstanding user-held units at maturity/);
  assert.match(bondSql,/security-redemption-units/);
  assert.match(bondSql,/security_instrument_not_tradable/);
});
test('bond cashflows settle through the internal Ledger with retries and cron',()=>{
  assert.match(bondSql,/financial_transactions\(actor_user_id,idempotency_key,request_hash,transaction_type/);
  assert.match(bondSql,/bond-coupon-/);
  assert.match(bondSql,/bond-redemption-/);
  assert.match(bondSql,/status='awaiting_funding'/);
  assert.match(bondSql,/pg_extension where extname='pg_cron'/);
  assert.match(bondSql,/rim-channel-bond-coupons/);
  assert.match(bondSql,/rim-channel-bond-redemptions/);
});
test('bond obligation RPCs are authenticated and user cashflows are scoped to auth.uid',()=>{
  assert.match(bondSql,/role in \('admin','superadmin'\)/);
  assert.match(bondSql,/where e\.holder_user_id=auth\.uid\(\)/);
  assert.match(bondSql,/grant execute on function public\.rim_security_my_bond_cashflows\(integer\) to authenticated/);
  assert.match(bondSql,/revoke all on rim_private\.channel_bond_coupons[\s\S]*?from public,anon,authenticated/);
});
test('PostgreSQL fixture covers coupon payout, principal redemption, maturity closure and idempotency',()=>{
  for(const token of ['20261220150000_rim_channel_securities_bond_lifecycle_v1.sql','security-bond-buy-01','rim_security_admin_process_bond_obligations','coupon_total<>4930','redemption_total<>20000','order_status<>'+'expired','instrument_status<>'+'matured'])assert.ok(integration.includes(token),'missing '+token);
});
