import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/archive/unapplied/20261222150000_rim_rcb_policy_v1.sql', import.meta.url), 'utf8');

test('the legacy staged RCB source and versioned unapplied migration remain identical', () => {
  const staged = readFileSync(new URL('../supabase/staged/central-bank-policy-v1.sql', import.meta.url), 'utf8');
  assert.equal(staged, sql);
});

test('RCB persistence remains explicitly staged and separate from executable migrations', () => {
  assert.match(sql, /^-- STAGED \/ UNAPPLIED/m);
  assert.match(sql, /NOT deployed/i);
  assert.doesNotMatch(sql, /supabase\/migrations/);
});

test('RCB authority is appointed only by the existing platform superadmin role', () => {
  assert.match(sql, /public\.app_user_roles[\s\S]*r\.role='superadmin'/);
  assert.match(sql, /p_role not in \('chair','policy_member','supervisor'\)/);
  assert.match(sql, /rcb_one_active_chair/);
  assert.match(sql, /rcb_appointment_owner_required/);
  assert.match(sql, /create or replace function public\.rim_rcb_can_manage_officials\(\)/);
  assert.match(sql, /r\.role='superadmin'/);
  assert.match(sql, /create or replace function public\.rim_rcb_can_record_policy\(\)/);
  assert.match(sql, /a\.user_id=auth\.uid\(\) and a\.role='chair' and a\.revoked_at is null/);
  assert.match(sql, /rim_rcb_can_record_policy\(\)[\s\S]*language sql[\s\S]*stable[\s\S]*security definer[\s\S]*set search_path = pg_catalog, auth, rim_private/i);
  assert.match(sql, /rim_rcb_can_manage_officials\(\)[\s\S]*language sql[\s\S]*stable[\s\S]*security definer[\s\S]*set search_path = pg_catalog, auth, rim_private/i);
  assert.doesNotMatch(sql, /p_role\s*=\s*'superadmin'/i);
});

test('RCB policy decisions are append-only, currency-scoped and serialized', () => {
  assert.match(sql, /unique\(currency_code,version\)/);
  assert.match(sql, /unique\(decided_by,idempotency_key\)/);
  assert.match(sql, /financial_currencies[\s\S]*for update/i);
  assert.match(sql, /rcb_reject_mutation/);
  assert.match(sql, /before update or delete on rim_private\.rcb_policy_decisions/i);
  assert.match(sql, /previous_policy_rate_basis_points/);
  assert.match(sql, /rcb_policy_effective_time_not_monotonic/);
  assert.match(sql, /max\(effective_at\)/);
});

test('policy writes require the active RCB chair and a valid interest-rate corridor', () => {
  assert.match(sql, /a\.role='chair' and a\.revoked_at is null/);
  assert.match(sql, /p_deposit_facility_rate_basis_points not between 0 and p_policy_rate_basis_points/);
  assert.match(sql, /p_lending_facility_rate_basis_points not between p_policy_rate_basis_points and 100000/);
  assert.match(sql, /p_reserve_ratio_basis_points not between 0 and 10000/);
  assert.match(sql, /p_effective_at < clock_timestamp\(\)/);
});

test('RCB commands are idempotent and journal every privileged action', () => {
  assert.match(sql, /encode\(sha256\(convert_to/);
  assert.match(sql, /request_hash ~ '\^\[a-f0-9\]\{64\}\$'/);
  assert.match(sql, /idempotency_key_payload_mismatch/);
  assert.match(sql, /policy_decision_recorded/);
  assert.match(sql, /official_appointed/);
  assert.match(sql, /official_revoked/);
  assert.match(sql, /rim_private\.rcb_audit_events/);
});

test('private RCB tables have RLS and no direct client table privileges', () => {
  assert.equal((sql.match(/enable row level security/gi) || []).length, 3);
  assert.match(sql, /revoke all on rim_private\.rcb_official_appointments,rim_private\.rcb_policy_decisions,rim_private\.rcb_audit_events from public,anon,authenticated/i);
  assert.match(sql, /revoke all on function public\.rim_rcb_record_policy_decision[\s\S]*from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.rim_rcb_record_policy_decision[\s\S]*to authenticated/i);
  assert.match(sql, /revoke all on function public\.rim_rcb_can_manage_officials\(\) from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.rim_rcb_can_manage_officials\(\) to authenticated/i);
  assert.match(sql, /revoke all on function public\.rim_rcb_can_record_policy\(\) from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.rim_rcb_can_record_policy\(\) to authenticated/i);
});
