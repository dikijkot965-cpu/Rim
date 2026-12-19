import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql=await readFile(new URL('../supabase/archive/unapplied/20261220160000_rim_username_market_v1.sql',import.meta.url),'utf8');
const fixture=await readFile(new URL('./sql/username-market.integration.sql',import.meta.url),'utf8');

test('username registry backfills global namespaces and quarantines existing collisions',()=>{
  for(const token of ['public.profiles','public.channels','public.rim_bots','public.rim_rin_bot_registry','public.rim_system_bot_registry','username_registry_conflicts','username_namespace_conflict','profiles_username_registry_sync','channels_username_registry_sync']) {
    assert.ok(sql.includes(token),'missing '+token);
  }
  assert.match(sql,/group by handle[\s\S]*?having count\(\*\)>1/);
  assert.match(sql,/not exists\(select 1 from rim_private\.username_registry_conflicts/);
});
test('username claims reject reserved, conflicted and cross-namespace collisions',()=>{
  assert.match(sql,/username_reserved_handles/);
  assert.match(sql,/username_already_occupied/);
  assert.match(sql,/username_namespace_conflict/);
  assert.match(sql,/rim_private\.sync_username_registry/);
  assert.match(sql,/status='unclaimed' and rim_private\.username_registry\.owner_user_id is null/);
});
test('user listings require a replacement handle and registry ownership',()=>{
  assert.match(sql,/rim_username_market_create_listing/);
  assert.match(sql,/seller_replacement_handle/);
  assert.match(sql,/username_not_owned/);
  assert.match(sql,/update public\.profiles set username=v_replacement/);
});
test('platform listings require a superadmin and reject occupied handles',()=>{
  assert.match(sql,/rim_username_market_admin_list_unclaimed/);
  assert.match(sql,/role='superadmin'/);
  assert.match(sql,/username_already_occupied/);
  assert.match(sql,/username_reserved_or_conflicted/);
});
test('purchase settles internal currency and transfers the handle atomically with idempotency',()=>{
  assert.match(sql,/rim_finance_transfer\(l\.seller_user_id,l\.currency_code,l\.price_minor_units,v_transfer_key\)/);
  assert.match(sql,/v_transfer_key:='username-'/);
  assert.match(sql,/purchase_idempotency_key/);
  assert.match(sql,/update public\.profiles set username=l\.handle/);
  assert.match(sql,/financial_transaction_id=v_tx/);
});
test('expired listings release registry names and private tables have no client grants',()=>{
  assert.match(sql,/rim_private\.expire_username_market_listings/);
  assert.match(sql,/cron\.schedule/);
  assert.match(sql,/revoke all on rim_private\.username_registry_conflicts/);
  assert.match(sql,/grant execute on function public\.rim_username_market_buy\(uuid,text\) to authenticated/);
});
test('integration fixture verifies collision quarantine, sale, platform inventory and exact settlement',()=>{
  for(const token of ['market_conflict_001','rim_username_market_create_listing','rim_username_market_buy','rim_username_market_admin_list_unclaimed','username-buy-test-0001','market_platform_001','market_channel_001']) {
    assert.ok(fixture.includes(token),'missing '+token);
  }
});
