import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('security audit Edge Function is authenticated, superadmin-only and persists read-only snapshots', () => {
  const fn = read('supabase/functions/rim-security-lab/index.ts');
  assert.match(fn, /db\.auth\.getUser\(jwt\)/);
  assert.ok(fn.includes('.eq("role","superadmin")'));
  assert.match(fn, /body\.action==="list"/);
  assert.match(fn, /db\.rpc\("rim_security_lab_snapshot"\)/);
  assert.match(fn, /rim_security_audit_runs/);
  assert.match(fn, /persisted:true/);
  assert.match(fn, /security_audit_rate_limited/);
  assert.match(fn, /Array\.isArray\(parsed\)/);
  assert.ok(fn.includes('const corsHeaders='));
  assert.ok(fn.includes('Access-Control-Allow-Origin'));
  assert.ok(fn.includes('...corsHeaders'));
  assert.ok(fn.includes('if(configuredOwner&&auth.user.id===configuredOwner)'));
  assert.match(fn, /no exploit payloads or data mutations/);
});

test('security audit migration exposes snapshot RPC only to service_role and keeps history owner-only', () => {
  const migration = read('supabase/migrations/20261219191823_rim_security_audit_lab_and_e2e_lab_events.sql');
  assert.match(migration, /create table public\.rim_security_audit_runs/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /rim_security_audit_runs_read_superadmin/);
  assert.match(migration, /create or replace function public\.rim_security_lab_snapshot/);
  assert.match(migration, /security definer set search_path=pg_catalog/i);
  assert.match(migration, /revoke all on function public\.rim_security_lab_snapshot\(\) from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\.rim_security_lab_snapshot\(\) to service_role/i);
  assert.match(migration, /lab_test_started/);
  assert.match(migration, /lab_test_received/);
});

test('imperial admin panel exposes separate security audit run and history actions', () => {
  const admin = read('src/composition/admin-surface.js');
  assert.match(admin, /data-rim-admin-action="run-security-audit"/);
  assert.match(admin, /data-rim-admin-action="load-security-audit"/);
  assert.match(admin, /rimRunSecurityAudit/);
  assert.match(admin, /rimLoadSecurityAuditHistory/);
  assert.match(admin, /functions\.invoke\('rim-security-lab'/);
  assert.match(admin, /imperialSession\.isImperator\(\)/);
});


test('security audit history exposes persisted check details', () => {
  const admin = read('src/composition/admin-surface.js');
  assert.ok(admin.includes('const checks = Array.isArray(run.checks) ? run.checks : [];'));
  assert.ok(admin.includes("doc.createElement('details')"));
  assert.ok(admin.includes("doc.createElement('summary')"));
  assert.ok(admin.includes('check.detail'));
});
