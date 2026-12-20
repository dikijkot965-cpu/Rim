import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261209024610_rim_financial_core_v1.sql', import.meta.url), 'utf8');
const ledger = JSON.parse(await readFile(new URL('../supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json', import.meta.url), 'utf8'));
const rollback = await readFile(new URL('../supabase/rollback/20261209_financial_core_v1_disable.sql', import.meta.url), 'utf8');
const exchange = await readFile(new URL('../supabase/migrations/20261209043314_rim_exchange_v1.sql', import.meta.url), 'utf8');
const mcp = await readFile(new URL('../supabase/migrations/20261209045346_rim_mcp_v1.sql', import.meta.url), 'utf8');

test('production financial migration stays private and denies direct API table writes', () => {
  for (const table of ['financial_currencies','financial_accounts','financial_transactions','financial_entries','financial_holds']) {
    assert.match(sql, new RegExp('create table if not exists rim_private\\.' + table + '\\b'));
    assert.match(sql, new RegExp('alter table rim_private\\.' + table + ' enable row level security'));
  }
  assert.match(sql, /revoke all on all tables in schema rim_private from public, anon, authenticated/i);
  assert.match(sql, /grant select,insert,update,delete on all tables in schema rim_private to service_role/i);
});

test('production financial migration enforces balanced immutable journals and idempotent operations', () => {
  assert.match(sql, /create constraint trigger financial_entries_balance_deferred[\s\S]+?deferrable initially deferred/i);
  assert.match(sql, /create constraint trigger financial_transactions_posted_balance_deferred[\s\S]+?after insert or update[\s\S]+?deferrable initially deferred/i);
  assert.match(sql, /function rim_private\.assert_financial_transaction_balanced\(\)[\s\S]+?security definer/i);
  assert.match(sql, /function rim_private\.assert_posted_transaction_has_entries\(\)[\s\S]+?security definer/i);
  assert.match(sql, /financial_entries_are_append_only/);
  assert.match(sql, /financial_transactions_actor_idempotency_unique/);
  assert.match(sql, /idempotency_key_payload_mismatch/);
  assert.match(sql, /for update/i);
  assert.match(sql, /insufficient_available_balance/);
});

test('production financial migration rejects inactive accounts and nonexistent issuance recipients', () => {
  assert.match(sql, /financial_account_not_active/);
  assert.match(sql, /if not exists\(select 1 from auth\.users where id=p_user_id\)/i);
  assert.match(sql, /recipient_not_found/);
});

test('production financial migration scopes user operations and admin-only issuance', () => {
  assert.match(sql, /auth\.uid\(\)/);
  assert.match(sql, /financial_admin_required/);
  assert.match(sql, /revoke all on function public\.rim_finance_issue_to_user[\s\S]+?from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.rim_finance_transfer[\s\S]+?to authenticated/i);
  assert.match(sql, /No cash deposits, withdrawals, external settlement/i);
});


test('production finance migration is reconciled with the applied Supabase ledger', () => {
  const pending = ledger.pending_local_migrations || [];
  assert.equal(ledger.production_applied_migration_count, ledger.migrations.length);
  assert.equal(ledger.repository_migration_file_count, ledger.migrations.length + pending.length);
  assert.equal(ledger.exact_version_matches, ledger.migrations.length);
  assert.equal(ledger.pending_local_migration_count, pending.length);
  assert.deepEqual((ledger.unregistered_local_versions || []).slice().sort(), pending.map(item => item.version).sort());
  assert.equal(new Set(ledger.migrations.map(item => item.version)).size, ledger.migrations.length);
  assert.equal(ledger.applied_migrations_missing_local_source, 0);
  assert.equal(ledger.db_push_allowed, false);
  assert.ok(ledger.migrations.some(item =>
    item.version === '20261209024610' &&
    item.name === 'rim_financial_core_v1' &&
    item.source_path === 'supabase/migrations/20261209024610_rim_financial_core_v1.sql'
  ));
  assert.doesNotMatch(sql, /STAGED ONLY/i);
  assert.match(exchange, /RIM Exchange v1 — production migration/i);
  assert.match(exchange, /create table if not exists rim_private\.exchange_markets/i);
  assert.ok(ledger.migrations.some(item => item.version === '20261209043314' && item.name === 'rim_exchange_v1' && item.source_path === 'supabase/migrations/20261209043314_rim_exchange_v1.sql'));
  assert.match(mcp, /RIM MCP v1 — production migration/i);
  assert.match(mcp, /create table if not exists public\.rim_mcp_connections/i);
  assert.ok(ledger.migrations.some(item => item.version === '20261209045346' && item.name === 'rim_mcp_v1' && item.source_path === 'supabase/migrations/20261209045346_rim_mcp_v1.sql'));
  assert.doesNotMatch(mcp, /STAGED ONLY/i);
});

test('finance emergency rollback revokes RPC access without deleting ledger data', () => {
  for (const fn of [
    'rim_finance_create_currency','rim_finance_open_my_wallet','rim_finance_my_accounts',
    'rim_finance_my_transactions','rim_finance_transfer','rim_finance_create_hold',
    'rim_finance_release_my_hold','rim_finance_issue_to_user'
  ]) assert.match(rollback, new RegExp('revoke all on function public\\.' + fn));
  assert.doesNotMatch(rollback, /drop schema|drop table|truncate|delete from/i);
});


test('staged financial FK index patch covers live finance warnings and is additive only', async () => {
  const stagedIndexes = await readFile(new URL('../supabase/staged/financial-fk-indexes-v1.sql', import.meta.url), 'utf8');
  const indexStatements = stagedIndexes.match(/create index if not exists [a-z0-9_]+/gi) || [];
  assert.equal(indexStatements.length, 18);
  assert.match(stagedIndexes, /financial_accounts_currency_code_idx/);
  assert.match(stagedIndexes, /financial_cash_requests_currency_code_idx/);
  assert.match(stagedIndexes, /financial_cash_requests_hold_id_idx/);
  assert.match(stagedIndexes, /financial_entries_currency_code_idx/);
  assert.match(stagedIndexes, /exchange_markets_quote_currency_code_idx/);
  assert.doesNotMatch(stagedIndexes, /\b(drop|truncate|delete|update)\s/i);
  assert.match(stagedIndexes, /NOT APPLIED TO PRODUCTION/);
});

test('manual cash requests are server-authorized and settle only through balanced ledger entries', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261213044742_rim_financial_cash_requests_v1.sql', import.meta.url), 'utf8');
  assert.match(migration, /financial_cash_requests/);
  assert.match(migration, /rim_finance_create_cash_request/);
  assert.match(migration, /rim_finance_admin_list_cash_requests/);
  assert.match(migration, /rim_finance_admin_review_cash_request/);
  assert.match(migration, /financial_admin_required/);
  assert.match(migration, /financial_entries/);
  assert.match(migration, /'captured'/);
  assert.match(migration, /rim_finance_claim_cash_request_push\(uuid,uuid\)/);
  assert.match(migration, /grant execute on function public\.rim_finance_claim_cash_request_push\(uuid,uuid\) to service_role/);
  assert.match(migration, /looks_like_card_number/);
  assert.match(migration, /revoke all on function public\.rim_finance_admin_review_cash_request/);
  assert.match(migration, /grant execute on function public\.rim_finance_admin_review_cash_request[\s\S]*to authenticated/);
});
