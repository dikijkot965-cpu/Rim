import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/staged/financial-core-v1.sql', import.meta.url), 'utf8');

test('staged financial SQL stays private and denies direct API table writes', () => {
  for (const table of ['financial_currencies','financial_accounts','financial_transactions','financial_entries','financial_holds']) {
    assert.match(sql, new RegExp(`create table if not exists rim_private\\.${table}\\b`));
    assert.match(sql, new RegExp(`alter table rim_private\\.${table} enable row level security`));
  }
  assert.match(sql, /revoke all on all tables in schema rim_private from public, anon, authenticated/i);
  assert.match(sql, /grant select,insert,update,delete on all tables in schema rim_private to service_role/i);
});

test('staged financial SQL enforces balanced immutable journals and idempotent operations', () => {
  assert.match(sql, /create constraint trigger financial_entries_balance_deferred[\\s\\S]+?deferrable initially deferred/i);
  assert.match(sql, /function rim_private\\.assert_financial_transaction_balanced\\(\\)[\\s\\S]+?security definer/i);
  assert.match(sql, /function rim_private\\.assert_posted_transaction_has_entries\\(\\)[\\s\\S]+?security definer/i);
  assert.match(sql, /create constraint trigger financial_transactions_posted_balance_deferred[\\s\\S]+?after insert or update[\\s\\S]+?deferrable initially deferred/i);
  assert.match(sql, /financial_entries_are_append_only/);
  assert.match(sql, /financial_transactions_actor_idempotency_unique/);
  assert.match(sql, /idempotency_key_payload_mismatch/);
  assert.match(sql, /for update/i);
  assert.match(sql, /insufficient_available_balance/);
});

test('staged financial SQL rejects inactive accounts and nonexistent issuance recipients', () => {
  assert.match(sql, /financial_account_not_active/);
  assert.match(sql, /if not exists\\(select 1 from auth\\.users where id=p_user_id\\)/i);
  assert.match(sql, /recipient_not_found/);
});

test('staged financial SQL scopes user operations and admin-only issuance', () => {
  assert.match(sql, /auth\\.uid\\(\\)/);
  assert.match(sql, /financial_admin_required/);
  assert.match(sql, /revoke all on function public\\.rim_finance_issue_to_user[\\s\\S]+?from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\\.rim_finance_transfer[\\s\\S]+?to authenticated/i);
  assert.match(sql, /No cash deposits, withdrawals, external settlement/i);
});
