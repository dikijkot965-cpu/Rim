import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('trusted E2E device-link SQL allocates secondary slots under an account lock', () => {
  const sql = read('supabase/migrations/20261122124324_rim_iteration_167_e2e_device_link_foundation.sql');
  assert.match(sql, /active_registered_device_required/);
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended\(p_user_id::text,0\)\)/);
  assert.match(sql, /generate_series\(2,5\)/);
  assert.match(sql, /state='approved'/);
  assert.match(sql, /link_token_hash=p_link_token_hash/);
  assert.match(sql, /device_slot_already_used/);
  assert.match(sql, /state='redeemed'/);
  assert.match(sql, /alter table public\.rim_e2e_device_link_requests enable row level security/);
  assert.match(sql, /revoke all on public\.rim_e2e_device_link_requests from anon,authenticated/);
  assert.match(sql, /grant execute on function public\.rim_e2e_relay_register_linked_device[\s\S]*to service_role/);
});

test('trusted E2E device-link Edge Function verifies primary approval and restricts secondary slots', () => {
  const edge = read('supabase/functions/rim-e2e-device-link/index.ts');
  assert.match(edge, /rim_e2e_relay_begin_device_link/);
  assert.match(edge, /rim_e2e_relay_get_device_link_request/);
  assert.match(edge, /crypto\.subtle\.verify/);
  assert.match(edge, /DEVICE-LINK-APPROVAL-V1/);
  assert.match(edge, /rim_e2e_relay_approve_device_link/);
  assert.match(edge, /deviceId<2\|\|deviceId>5/);
  assert.match(edge, /rim_e2e_relay_register_linked_device/);
  assert.match(edge, /linkToken/);
});

test('Signal relay enforces the selected device mailbox and requester slot', () => {
  const relay = read('src/security/e2e/supabase-signal-relay.js');
  assert.match(relay, /device < 1 \|\|normalized < 1 \\|\\| normalized > 5/);
  assert.match(relay, /target_device_id=eq\.\$\{device\}/);
  assert.match(relay, /requesterDeviceId: this\._lastDeviceId/);
  assert.match(relay, /setCurrentDevice\(userId, deviceId\)/);
});
