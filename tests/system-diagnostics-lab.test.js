import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('system diagnostics accepts the standard Bearer authorization header', () => {
  const fn = read('supabase/functions/rim-auto-lab/index.ts');
  assert.match(fn, /replace\(\/\^Bearer\\s\+\/i,\s*""\)/);
  assert.doesNotMatch(fn, /replace\(\/\^Bearer\\\\s\+\/i/);
});

test('system diagnostics fails closed when the durable run record cannot be saved', () => {
  const fn = read('supabase/functions/rim-auto-lab/index.ts');
  assert.match(fn, /saved\.error\s*\|\|\s*!saved\.data\?\.id/);
  assert.match(fn, /diagnostic_persist_failed/);
  assert.match(fn, /persisted:\s*true/);
  assert.match(fn, /body\.action === "list"/);
  assert.match(fn, /order\("created_at", \{ ascending: false \}\)\.limit\(20\)/);
});

test('admin panel exposes an owner-guarded diagnostics action with persisted run confirmation', () => {
  const admin = read('src/composition/admin-surface.js');
  assert.match(admin, /data-rim-admin-action="run-system-diagnostics"/);
  assert.match(admin, /imperialSession\.isImperator\(\)/);
  assert.match(admin, /functions\.invoke\('rim-auto-lab'/);
  assert.match(admin, /result\?\.persisted/);
  assert.match(admin, /rimSystemDiagnostics/);
  assert.match(admin, /row\.append\(label, detail\)/);
  assert.match(admin, /rimLoadSystemDiagnosticsHistory/);
  assert.match(admin, /functions\.invoke\('rim-auto-lab', \{ body: \{ action: 'list' \} \}\)/);
  assert.match(admin, /rimSystemDiagnosticsHistory/);
});
