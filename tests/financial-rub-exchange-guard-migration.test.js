import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/archive/unapplied/20261213120000_rim_rub_not_exchange_tradable.sql', import.meta.url), 'utf8');
const integration = await readFile(new URL('./sql/financial-core-ledger.integration.sql', import.meta.url), 'utf8');

test('RUB is excluded from new exchange markets, orders and trades at the database boundary', () => {
  assert.match(migration, /exchange_markets_reject_rub/);
  assert.match(migration, /exchange_orders_reject_rub/);
  assert.match(migration, /exchange_trades_reject_rub/);
  assert.match(migration, /rub_is_not_exchange_tradable/);
  assert.match(migration, /before insert\s+on rim_private\.exchange_trades/i);
});

test('legacy RUB-RIM market pairs are retired and currency trading is disabled', () => {
  assert.match(migration, /set status = 'retired'/);
  assert.match(migration, /set allow_trading = false/);
  assert.match(migration, /name = 'Российский рубль'/);
  assert.match(migration, /symbol = '₽'/);
  assert.match(migration, /'RUB-RIM'/);
  assert.match(migration, /'RUB'/);
});


test('staged RUB guard is exercised by isolated PostgreSQL 17 integration', () => {
  assert.ok(integration.includes('\\\\i supabase/archive/unapplied/20261213120000_rim_rub_not_exchange_tradable.sql'));
  assert.match(integration, /rub_is_not_exchange_tradable/);
  assert.match(integration, /RUB exchange trade was accepted/);
});
