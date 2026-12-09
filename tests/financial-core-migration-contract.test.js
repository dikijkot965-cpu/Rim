import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261209024610_rim_financial_core_v1.sql', import.meta.url), 'utf8');

function functionBody(name) {
  const marker = `create or replace function public.${name}(`;
  const start = migration.indexOf(marker);
  assert.notEqual(start, -1, `missing staged RPC: ${name}`);
  const end = migration.indexOf('\n$$;', start);
  assert.notEqual(end, -1, `unterminated staged RPC: ${name}`);
  return migration.slice(start, end + 4);
}

test('financial core is deployed and remains closed-loop virtual currency', () => {
  assert.match(migration.slice(0, 500), /PROMOTED TO PRODUCTION/i);
  assert.match(migration.slice(0, 500), /Canonical executable source: supabase\/migrations\/20261209024610_rim_financial_core_v1\.sql/i);
  assert.match(migration.slice(0, 500), /Closed-loop virtual units only/i);
  assert.match(migration.slice(0, 500), /No cash deposits, withdrawals, external settlement/i);
});

test('all private financial tables enable RLS and deny direct API-role table access', () => {
  const tables = ['financial_currencies', 'financial_accounts', 'financial_transactions', 'financial_entries', 'financial_holds'];
  for (const table of tables) {
    assert.match(migration, new RegExp(`alter table rim_private\\.${table} enable row level security`, 'i'));
  }
  assert.match(migration, /revoke all on all tables in schema rim_private from public, anon, authenticated/i);
  assert.match(migration, /revoke all on all sequences in schema rim_private from public, anon, authenticated/i);
  assert.match(migration, /grant select,insert,update,delete on all tables in schema rim_private to service_role/i);
  assert.match(migration, /grant usage,select on all sequences in schema rim_private to service_role/i);
  assert.match(migration, /revoke all on schema rim_private from public, anon, authenticated/i);
});

test('ledger enforces append-only entries and deferred per-currency double-entry balance', () => {
  assert.match(migration, /financial_entries_append_only\s+before insert or update or delete/i);
  assert.match(migration, /financial_entry_requires_pending_transaction/i);
  assert.match(migration, /financial_entry_currency_mismatch/i);
  assert.match(migration, /financial_entries_balance_deferred\s+after insert on rim_private\.financial_entries\s+deferrable initially deferred/i);
  assert.match(migration, /financial_transactions_posted_balance_deferred\s+after insert or update on rim_private\.financial_transactions\s+deferrable initially deferred/i);
  assert.match(migration, /financial_transaction_not_balanced/i);
  assert.match(migration, /posted_financial_transactions_are_immutable/i);
  assert.match(migration, /financial_transactions_actor_idempotency_unique unique\(actor_user_id,idempotency_key\)/i);
});

test('wallet and account reads are scoped to the authenticated user', () => {
  const open = functionBody('rim_finance_open_my_wallet');
  const read = functionBody('rim_finance_my_accounts');
  assert.match(open, /security definer/i);
  assert.match(open, /auth\.uid\(\)/i);
  assert.match(read, /security definer/i);
  assert.match(read, /auth\.uid\(\)/i);
  assert.match(read, /a\.owner_type='user' and a\.owner_id=auth\.uid\(\)/i);
  assert.match(read, /available_minor_units/i);
  assert.match(read, /reserved_minor_units/i);
});

test('transaction history is bounded and scoped to the current account owner', () => {
  const history = functionBody('rim_finance_my_transactions');
  assert.match(history, /security definer/i);
  assert.match(history, /auth\.uid\(\)/i);
  assert.match(history, /a\.owner_type='user' and a\.owner_id=auth\.uid\(\)/i);
  assert.match(history, /limit least\(greatest\(coalesce\(p_limit,50\),1\),100\)/i);
  assert.match(history, /financial_entries/i);
});

test('transfers lock both accounts, enforce available balance and use idempotency', () => {
  const transfer = functionBody('rim_finance_transfer');
  assert.match(transfer, /security definer/i);
  assert.match(transfer, /set search_path = pg_catalog, auth, rim_private/i);
  assert.match(transfer, /allow_transfers/i);
  assert.match(transfer, /for update/i);
  assert.match(transfer, /insufficient_available_balance/i);
  assert.match(transfer, /idempotency_key_payload_mismatch/i);
  assert.match(transfer, /financial_entries/i);
  assert.match(transfer, /status='posted'/i);
});

test('holds serialize against account spending and reserve only unexpired active amounts', () => {
  const create = functionBody('rim_finance_create_hold');
  const release = functionBody('rim_finance_release_my_hold');
  assert.match(create, /for update/i);
  assert.match(create, /status='active' and expires_at>now\(\)/i);
  assert.match(create, /v_balance-v_reserved<p_amount_minor_units/i);
  assert.match(migration, /financial_holds_actor_idempotency_unique/i);
  assert.match(release, /actor_user_id=v_actor and status='active'/i);
});

test('currency creation and issuance require an administrator and enforce supply caps', () => {
  const create = functionBody('rim_finance_create_currency');
  const issue = functionBody('rim_finance_issue_to_user');
  assert.match(create, /app_user_roles/i);
  assert.match(create, /role in \('admin','superadmin'\)/i);
  assert.match(issue, /app_user_roles/i);
  assert.match(issue, /role in \('admin','superadmin'\)/i);
  assert.match(issue, /from rim_private\.financial_currencies[\s\S]*for update/i);
  assert.match(issue, /currency_supply_cap_exceeded/i);
  assert.match(issue, /total_supply_minor_units=total_supply_minor_units\+p_amount_minor_units/i);
});

test('every public finance RPC is revoked from PUBLIC and anon before authenticated grants', () => {
  const functions = [
    ['rim_finance_create_currency', 'text,text,text,smallint,bigint'],
    ['rim_finance_open_my_wallet', 'text'],
    ['rim_finance_my_accounts', ''],
    ['rim_finance_my_transactions', 'integer'],
    ['rim_finance_transfer', 'uuid,text,bigint,text'],
    ['rim_finance_create_hold', 'text,bigint,text,timestamptz'],
    ['rim_finance_release_my_hold', 'uuid'],
    ['rim_finance_issue_to_user', 'uuid,text,bigint,text']
  ];
  for (const [name, signature] of functions) {
    const revoke = `revoke all on function public.${name}(${signature}) from public,anon,authenticated`;
    const grant = `grant execute on function public.${name}(${signature}) to authenticated`;
    assert.ok(migration.toLowerCase().includes(revoke), `missing explicit revoke for ${name}`);
    assert.ok(migration.toLowerCase().includes(grant), `missing authenticated grant for ${name}`);
  }
});
