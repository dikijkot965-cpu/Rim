import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261209184720_rim_currency_catalog_and_rubrim.sql', import.meta.url), 'utf8');

test('currency catalogue is authenticated, read-only and exposes only active currency definitions', () => {
  assert.match(migration, /create or replace function public\.rim_finance_list_currencies\(\)/i);
  assert.match(migration, /where c\.status = 'active'/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = pg_catalog, auth, rim_private/i);
  assert.match(migration, /revoke all on function public\.rim_finance_list_currencies\(\) from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.rim_finance_list_currencies\(\) to authenticated/i);
});

test('RUB-RIM is seeded as a closed-loop unit without initial monetary issuance', () => {
  assert.match(migration, /RUB-RIM/);
  assert.match(migration, /Рубль RIM/);
  assert.match(migration, /₽R/);
  assert.match(migration, /rim_finance_create_currency\('RUB-RIM'::text,'Рубль RIM'::text,'₽R'::text,2::smallint,null::bigint\)/);
  assert.match(migration, /issuer_user_id|app_user_roles/);
  assert.doesNotMatch(migration, /rim_finance_issue_to_user/);
  assert.match(migration, /not a claim on or redemption promise for external RUB/i);
});
