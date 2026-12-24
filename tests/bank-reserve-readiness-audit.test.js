import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/diagnostics/bank_reserve_readiness_audit.sql', import.meta.url), 'utf8');

test('bank reserve readiness diagnostic remains read-only', () => {
  assert.match(sql, /^\s*-- Read-only readiness diagnostic/m);
  assert.doesNotMatch(sql, /\b(insert\s+into|update\s+\w|delete\s+from|merge\s+into|truncate\b|create\s+(table|index|schema|function)|alter\s+(table|function)|drop\s+(table|index|schema|function)|grant\b|revoke\b|begin\s*;|commit\s*;|call\s+)/i);
  assert.match(sql, /rim_private\.financial_accounts/);
  assert.match(sql, /rim_private\.financial_entries/);
  assert.match(sql, /rim_private\.financial_transactions/);
});

test('bank reserve readiness diagnostic distinguishes ledger balances from staged schema readiness', () => {
  assert.match(sql, /t\.status = 'posted'/);
  assert.match(sql, /owner_type \|\| '\/' \|\| account_type/);
  assert.match(sql, /bank_deposit_contracts/);
  assert.match(sql, /bank_loan_contracts/);
  assert.match(sql, /rcb_official_appointments/);
  assert.match(sql, /rcb_policy_decisions/);
  assert.match(sql, /bank_asset_accounts/);
  assert.match(sql, /bank_reserve_account_classification/);
  assert.match(sql, /information_schema\.columns/);
  assert.match(sql, /not proof of central-bank reserves/);
  assert.match(sql, /to_regclass\(/);
});
