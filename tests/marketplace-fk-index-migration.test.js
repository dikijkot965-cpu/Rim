import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(
  new URL('../supabase/migrations/20261227063022_rim_market_fk_indexes_v1.sql', import.meta.url),
  'utf8'
);

test('RIM Market production migration indexes all foreign-key support columns', () => {
  const expected = [
    'marketplace_dispute_events_actor_user_idx',
    'marketplace_disputes_buyer_user_idx',
    'marketplace_disputes_resolved_by_idx',
    'marketplace_disputes_seller_user_idx',
    'marketplace_orders_currency_idx',
    'marketplace_orders_payment_hold_idx',
    'marketplace_orders_payment_transaction_idx',
    'marketplace_orders_product_idx',
    'marketplace_products_currency_idx',
    'marketplace_products_reviewed_by_idx',
    'marketplace_reviews_reviewer_user_idx',
    'marketplace_sellers_reviewed_by_idx'
  ];
  for (const name of expected) {
    assert.ok(new RegExp(`create index if not exists\\s+${name}\\b`, 'i').test(migration), `missing index ${name}`);
  }
  assert.equal((migration.match(/create index if not exists/gi) || []).length, expected.length);
});
