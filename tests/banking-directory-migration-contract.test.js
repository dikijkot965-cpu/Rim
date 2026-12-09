import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261209063034_rim_banking_directory_v1.sql', import.meta.url), 'utf8');

test('bank directory migration is the production-applied v1 and does not create money rails', () => {
  assert.match(migration.slice(0, 500), /production PostgreSQL 17/i);
  assert.match(migration, /Deposit contracts, loan origination\/repayment and bank settlement are intentionally not enabled/i);
  assert.doesNotMatch(migration, /rim_finance_transfer\s*\(/i);
});

test('all bank tables are private, RLS-enabled and inaccessible to API roles directly', () => {
  for (const table of ['banks','bank_members','bank_deposit_products','bank_loan_products','bank_audit_events']) {
    assert.match(migration, new RegExp('alter table rim_private\.' + table + ' enable row level security','i'));
  }
  assert.match(migration, /revoke all on rim_private\.banks[\s\S]*from public,anon,authenticated/i);
  assert.match(migration, /bank_audit_events_append_only/i);
});

test('bank RPCs pin search_path and enforce user or platform authorization', () => {
  const functions = [...migration.matchAll(/create or replace function public\.(rim_bank_[a-z_]+)/g)].map(x => x[1]);
  assert.equal(functions.length, 12);
  for (const name of functions) {
    const start = migration.indexOf('create or replace function public.' + name);
    const end = migration.indexOf('\n$$;', start);
    const body = migration.slice(start, end);
    assert.match(body, /security definer/i, name);
    assert.match(body, /set search_path = pg_catalog/i, name);
  }
  assert.match(migration, /bank_platform_admin_required/i);
  assert.match(migration, /bank_owner_required/i);
  assert.match(migration, /bank_credit_management_required/i);
});

test('public bank RPCs are revoked from PUBLIC and anon before authenticated grants', () => {
  assert.match(migration, /revoke all on function public\.rim_bank_create\(text,text,text\) from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.rim_bank_create\(text,text,text\) to authenticated/i);
  assert.match(migration, /revoke all on function public\.rim_bank_audit\(uuid,integer\) from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.rim_bank_audit\(uuid,integer\) to authenticated/i);
});

test('bank owner role is immutable and loan rates are non-null at the database boundary', () => {
  assert.ok(migration.includes("where rim_private.bank_members.role <> 'owner'"));
  assert.match(migration, /annual_rate_basis_points integer not null/i);
});

test('platform bank review RPC is admin-only and does not widen public bank discovery', () => {
  const adminMigration = readFileSync(new URL('../supabase/migrations/20261209184013_rim_bank_admin_directory.sql', import.meta.url), 'utf8');
  assert.match(adminMigration, /v_actor uuid := auth\.uid\(\)/);
  assert.match(adminMigration, /if v_actor is null/);
  assert.match(adminMigration, /r\.role in \('admin','superadmin'\)/);
  assert.match(adminMigration, /security definer/i);
  assert.match(adminMigration, /set search_path = pg_catalog, public, auth, rim_private/i);
  assert.match(adminMigration, /revoke all on function public\.rim_bank_admin_list\(\) from public,anon,authenticated/i);
  assert.match(adminMigration, /grant execute on function public\.rim_bank_admin_list\(\) to authenticated/i);
  assert.match(migration, /from rim_private\.banks b where b\.status='active'/i);
});
