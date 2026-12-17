import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/archive/unapplied/20261217150000_rim_channel_securities_market_v1.sql',import.meta.url),'utf8');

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
