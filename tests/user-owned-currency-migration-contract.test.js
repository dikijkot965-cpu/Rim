import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/archive/unapplied/20261216110000_rim_user_owned_currencies_v1.sql', import.meta.url), 'utf8');

test('owner currency creation is authenticated, bounded, and creates a distinct issuer asset account', () => {
  const start = migration.indexOf('create or replace function public.rim_finance_create_my_currency');
  const end = migration.indexOf('\n$$;', start);
  const body = migration.slice(start, end);
  assert.ok(start >= 0);
  assert.match(body, /security definer/i);
  assert.match(body, /set search_path = pg_catalog, auth, rim_private/i);
  assert.match(body, /auth\.uid\(\)/);
  assert.match(body, /p_fraction_digits is null or p_fraction_digits not between 0 and 6/i);
  assert.match(body, /currency_issuer_limit_reached/i);
  assert.match(body, /issuer_user_id,max_supply_minor_units/i);
  assert.match(body, /values\('issuer',v_actor,p_currency_code,'asset'\)/i);
  assert.match(body, /'RUB','RUB-RIM'/);
  assert.match(migration, /c\.currency_code='LUN'/);
  // PostgreSQL UPDATE targets use the unqualified column name in SET.
  assert.match(migration, /set allow_trading=true/i);
});

test('owner issuance enforces ownership, cap, exact integer supply, idempotency and balanced immutable entries', () => {
  const start = migration.indexOf('create or replace function public.rim_finance_issue_my_currency');
  const end = migration.indexOf('\n$$;', start);
  const body = migration.slice(start, end);
  assert.ok(start >= 0);
  assert.match(body, /v_issuer is distinct from v_actor/i);
  assert.match(body, /currency_issuer_required/i);
  assert.match(body, /owner_type='issuer' and owner_id=v_actor/i);
  assert.match(body, /currency_supply_cap_exceeded/i);
  assert.match(body, /v_supply::numeric\+p_amount_minor_units::numeric/i);
  assert.match(body, /idempotency_key_payload_mismatch/i);
  assert.match(body, /financial_entries\(transaction_id,account_id,currency_code,side,amount_minor_units\)/i);
  assert.match(body, /total_supply_minor_units=v_new_supply::bigint/i);
});

test('currency owners can list only their own base currency and cannot activate another issuer quote asset', () => {
  const start = migration.indexOf('create or replace function public.rim_exchange_create_market');
  const end = migration.indexOf('\n$$;', start);
  const body = migration.slice(start, end);
  assert.ok(start >= 0);
  assert.match(body, /v_base\.issuer_user_id is distinct from v_actor/i);
  assert.match(body, /exchange_quote_currency_not_tradable/i);
  assert.match(body, /set search_path = pg_catalog, auth, rim_private/i);
  assert.match(body, /if v_admin then/i);
  assert.match(body, /where currency_code=p_base_currency_code/i);
  assert.match(body, /'RUB','RUB-RIM'/);
});

test('owner currency RPCs are authenticated-only and integration runs against disposable PostgreSQL', () => {
  assert.match(migration, /revoke all on function public\.rim_finance_create_my_currency\([^;]+ from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.rim_finance_issue_my_currency\([^;]+ to authenticated/i);
  assert.match(migration, /revoke all on function public\.rim_exchange_create_market\(text,text\) from public,anon,authenticated/i);
  const workflow = readFileSync(new URL('../.github/workflows/financial-ledger-integration.yml', import.meta.url), 'utf8');
  assert.match(workflow, /tests\/sql\/user-owned-currencies\.integration\.sql/);
});
